const {
  STATES,
  getSession,
  updateSession,
  clearSession,
} = require("./sessionManager");
const { Incident, IncidentEvent } = require("../models");
const { findNearestHospital } = require("../services/hospitalRecommendation");
const { routeToAgency } = require("../modules/agencies/coverage");
const crypto = require("crypto");

const ussdHandler = async (req, res) => {
  const { sessionId, phoneNumber } = req.body;
const text = typeof req.body.text === "string" ? req.body.text : "";

  if (!sessionId || !phoneNumber) {
    return res
      .status(400)
      .send("END QuickReach could not process this request. Please try again.");
  }
  const textArray = text.split("*");
  const lastInput = textArray[textArray.length - 1];

  let session = await getSession(sessionId);
  let response = "";

  try {
    if (text === "" && session.state === STATES.START) {
      const recentIncidents = await Incident.find({
        reporter_phone: phoneNumber,
        status: "Pending",
      })
        .sort({ created_at: -1 })
        .limit(1);

      if (recentIncidents.length > 0) {
        response = `CON QuickReach: You have an active alert pending.
1. Escalated Help
2. New Emergency
0. Cancel`;
        await updateSession(sessionId, STATES.START, {
          fastPath: true,
          incidentId: recentIncidents[0]._id,
        });
        return res.send(response);
      }
    }

    switch (session.state) {
      case STATES.START:
        if (text === "") {
          response = `CON Welcome to QuickReach Emergency
1. Medical (Ambulance)
2. Fire & Rescue
3. Police`;
          await updateSession(sessionId, STATES.PICK_TYPE);
        } else {
          if (lastInput === "1") {
            response = `END We are prioritizing your request. A dispatcher will call you shortly.`;
            await clearSession(sessionId);
          } else {
            // User chose "2" (New Emergency) or "0" (Cancel) from the fast-path.
            // Clear fastPath flag and go directly to the main menu response
            // instead of recursing — recursion re-enters the fast-path check
            // if the incident is still Pending, causing infinite recursion.
            await updateSession(sessionId, STATES.PICK_TYPE, { fastPath: false });
            response = `CON Welcome to QuickReach Emergency
1. Medical (Ambulance)
2. Fire & Rescue
3. Police`;
          }
        }
        break;

      case STATES.PICK_TYPE:
        {
          const types = { 1: "Medical", 2: "Fire", 3: "Police" };
          const selectedType = types[lastInput];

          if (!selectedType) {
            response = `CON Invalid Choice.
1. Medical
2. Fire
3. Police`;
          } else {
            await updateSession(sessionId, STATES.PICK_LOCATION, {
              type: selectedType,
            });
            response = `CON Emergency: ${selectedType}
Choose Location:
1. Current (Detect)
2. Bole
3. Piassa
4. Arada`;
          }
          break;
        }

      case STATES.PICK_LOCATION:
        {
          const locations = { 1: "Detected", 2: "Bole", 3: "Piassa", 4: "Arada" };
          const selectedLocation = locations[lastInput];

          if (!selectedLocation) {
            response = `CON Invalid Location.
1. Current
2. Bole
3. Piassa
4. Arada`;
          } else {
            const intake = await triggerEmergency(
              { ...session.data, locationName: selectedLocation },
              phoneNumber,
              sessionId,
              "ussd",
            );
            await updateSession(sessionId, STATES.CONFIRM, {
              locationName: selectedLocation,
              incidentId: String(intake.incidentId),
              nearestFacility: intake.nearestFacility,
            });
            response = `CON Confirm ${session.data.type} request at ${selectedLocation}?
1. Yes, Send Help
2. No, Cancel`;
          }
          break;
        }

      case STATES.CONFIRM:
        if (lastInput === "1") {
          response = `END Help is coming from ${session.data.nearestFacility || "the nearest team"}. Reference: #QR-${String(session.data.incidentId || "").slice(0, 5)}`;
          await clearSession(sessionId);
        } else {
          if (session.data.incidentId) {
            await Incident.findByIdAndUpdate(session.data.incidentId, { $set: { status: "Cancelled", cancel_reason: "USSD reporter cancelled before final confirmation", updated_at: new Date() } });
            await IncidentEvent.create({ incident_id: session.data.incidentId, type: "incident.cancelled", actor_role: "citizen", data: { source: "ussd", reason: "reporter_cancelled" } });
          }
          response = `END Request cancelled. Stay safe.`;
          await clearSession(sessionId);
        }
        break;

      default:
        response = "END Session error. Please try again.";
        await clearSession(sessionId);
    }
  } catch (error) {
    console.error("USSD Error:", error);
    response = "END QuickReach is currently overloaded. Please dial 991/992.";
    try {
      await clearSession(sessionId);
    } catch (cleanupError) {
      console.error("USSD session cleanup also failed:", cleanupError.message);
    }
  }

  res.send(response);
};

async function triggerEmergency(data, phone, sessionId = null, source = null) {
  if (data?.client_request_id) {
    const existingClientIncident = await Incident.findOne({
      client_request_id: data.client_request_id,
    });

    if (existingClientIncident) {
      console.log(
        `[IDEMPOTENCY] Re-returning incident for client request ${data.client_request_id}`,
      );
      return {
        incidentId: existingClientIncident._id,
        incident: existingClientIncident,
        nearestFacility: "Processing...",
        incident_access_token: existingClientIncident.access_token,
        created: false,
      };
    }
  }

  if (sessionId) {
    const existing = await Incident.findOne({ session_id: sessionId });

    if (existing) {
      console.log(
        `[IDEMPOTENCY] Re-returning incident for session ${sessionId}`,
      );
      return {
        incidentId: existing._id,
        incident: existing,
        nearestFacility: "Processing...",
        incident_access_token: existing.access_token,
        created: false,
      };
    }
  }

  let lat, lng;
  if (data.lat && data.lng) {
    lat = data.lat;
    lng = data.lng;
  } else {
    const coords = {
      Bole: { lat: 8.9894, lng: 38.7884 },
      Piassa: { lat: 9.0356, lng: 38.7512 },
      Arada: { lat: 9.03, lng: 38.75 },
      Detected: { lat: 9.0197, lng: 38.7469 },
    };
    const location = coords[data.locationName] || coords["Detected"];
    lat = location.lat;
    lng = location.lng;
  }

  let hospitalId = null;
  let facilityId = null;
  let hospitalName = "Emergency Center";
  let agency = null;

  try {
    agency = await routeToAgency(data.type, Number(lat), Number(lng));
  } catch (err) {
    console.error("[ROUTING] Agency lookup failed:", err.message);
  }

  try {
    const nearest = await findNearestHospital(lat, lng);

    if (nearest) {
      hospitalId = nearest.hospital._id;
      facilityId = nearest.hospital._id;
      hospitalName = nearest.hospital.name;
    }
  } catch {
    console.log("[HOSPITAL] No hospitals found, using default");
  }

  // Tag the reporter phone with its channel of origin so dispatchers can
  // tell USSD, native mobile app, and web panic-button reports apart.
  // The explicit source wins; we keep the old phone-prefix fallback so older
  // callers still classify correctly.
  const normalizedSource = String(source || "")
    .trim()
    .toLowerCase();
  let originPrefix = "WEB";

  if (normalizedSource === "ussd" || phone.startsWith("USSD")) {
    originPrefix = "USSD";
  } else if (normalizedSource === "mobile" || phone.startsWith("FLUTTER-")) {
    originPrefix = "MOBILE";
  } else if (normalizedSource === "web" || normalizedSource === "") {
    originPrefix = "WEB";
  }

  const trimmedPhone = String(phone || "").trim();
  const alreadyPrefixed = /^(USSD|WEB|MOBILE)[\s-]/i.test(trimmedPhone);
  const formattedPhone = alreadyPrefixed
    ? trimmedPhone
    : originPrefix
      ? `${originPrefix} ${trimmedPhone}`
      : trimmedPhone;

  const accessToken = crypto.randomBytes(32).toString("hex");

  let incident;
  try {
    incident = await Incident.create({
    type: data.type,
    lat,
    lng,
    status: "Pending",
    reporter_phone: formattedPhone,
    description: data.description || undefined,
    session_id: sessionId,
    hospital_id: hospitalId,
    facility_id: facilityId,
    agency_id: agency?._id || null,
    location_source: data.location_source || source || "unknown",
    location_accuracy: Number.isFinite(Number(data.location_accuracy)) ? Number(data.location_accuracy) : null,
    offline_created: Boolean(data.offline_created),
    client_created_at: data.client_created_at
      ? new Date(data.client_created_at)
      : undefined,
    client_request_id: data.client_request_id || undefined,
    access_token: accessToken,
    triage_score: computeTriageScore(data.type, data.description),
    });
  } catch (error) {
    if (error?.code === 11000 && data?.client_request_id) {
      const existing = await Incident.findOne({ client_request_id: data.client_request_id });
      if (existing) return { incidentId: existing._id, incident: existing, nearestFacility: "Processing...", incident_access_token: existing.access_token, created: false };
    }
    throw error;
  }

  await IncidentEvent.create({
    incident_id: incident._id,
    type: "incident.created",
    actor_role: "citizen",
    data: { category: data.type, agency_id: agency?._id || null },
  });

  const { isRedisAvailable } = require("../lib/redis");
  if (isRedisAvailable()) {
    try {
      const { scheduleEscalations } = require("../queues/escalationQueue");
      await scheduleEscalations(incident);
    } catch (err) {
      console.warn("[ESCALATION] Delayed jobs unavailable; Mongo sweeper will recover:", err.message);
    }
  }

  return {
    incidentId: incident._id,
    incident,
    nearestFacility: hospitalName,
    incident_access_token: accessToken,
    created: true,
  };
}

// Keyword-based triage scorer. Returns 1–5 (5 = most critical).
function computeTriageScore(type, description) {
  const text = `${type || ""} ${description || ""}`.toLowerCase();
  const critical = ["unconscious", "not breathing", "cardiac", "heart attack", "stroke", "severe bleeding", "choking"];
  const high = ["bleeding", "fire", "trapped", "fracture", "broken", "chest pain", "difficulty breathing"];
  const medium = ["accident", "injury", "fall", "burn", "police", "security"];
  if (critical.some((k) => text.includes(k))) return 5;
  if (high.some((k) => text.includes(k))) return 4;
  if (medium.some((k) => text.includes(k))) return 3;
  if (type === "Medical") return 3;
  if (type === "Fire") return 4;
  return 2;
}

module.exports = { ussdHandler, triggerEmergency, computeTriageScore };
