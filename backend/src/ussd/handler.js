const {
  STATES,
  getSession,
  updateSession,
  clearSession,
} = require("./sessionManager");
const { Incident, IncidentEvent } = require("../models");
const { findNearestHospital } = require("../services/hospitalRecommendation");
const { routeToAgency, getSettings } = require("../modules/agencies/coverage");
const { haversineKm } = require("../utils/geo");
const { computeTriageScore: scoreIncident } = require("../modules/incidents/triage");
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
  const clientRequestId = data?.client_request_id || (sessionId ? `ussd-${sessionId}` : crypto.randomUUID());
  if (clientRequestId) {
    const existingClientIncident = await Incident.findOne({ $or: [
      { client_request_id: clientRequestId },
      { duplicate_request_ids: clientRequestId },
    ] });

    if (existingClientIncident) {
      const isMergedReport = (existingClientIncident.duplicate_request_ids || []).includes(clientRequestId);
      const duplicateToken = isMergedReport ? crypto.randomBytes(32).toString("hex") : existingClientIncident.access_token;
      if (isMergedReport) await Incident.updateOne({ _id: existingClientIncident._id }, { $addToSet: { access_token_hashes: crypto.createHash("sha256").update(duplicateToken).digest("hex") } });
      console.log(
        `[IDEMPOTENCY] Re-returning incident for client request ${clientRequestId}`,
      );
      return {
        incidentId: existingClientIncident._id,
        incident: existingClientIncident,
        nearestFacility: "Processing...",
        incident_access_token: duplicateToken,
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
  if (data.lat !== null && data.lng !== null && Number.isFinite(Number(data.lat)) && Number.isFinite(Number(data.lng))) {
    lat = data.lat;
    lng = data.lng;
  } else {
    const areaCoordinates = {
      Bole: { lat: 8.9894, lng: 38.7884 },
      Piassa: { lat: 9.0356, lng: 38.7512 },
      Arada: { lat: 9.03, lng: 38.75 },
    }[data.locationName];
    lat = areaCoordinates?.lat ?? null;
    lng = areaCoordinates?.lng ?? null;
  }

  if (clientRequestId) {
    const settings = await getSettings();
    const duplicateWindowMs = Number(settings.timers?.duplicateWindowSeconds || 300) * 1000;
    const duplicateRadiusKm = Number(settings.radii?.duplicateMeters || 200) / 1000;
    const since = new Date(Date.now() - duplicateWindowMs);
    const latRange = duplicateRadiusKm / 111.32;
    const lngRange = duplicateRadiusKm / (111.32 * Math.max(0.1, Math.cos((Number(lat) * Math.PI) / 180)));
    const nearby = lat == null || lng == null ? [] : await Incident.find({
      type: data.type,
      is_canary: { $ne: true },
      status: { $in: ["Pending", "Acknowledged", "Dispatched", "En route", "On scene"] },
      created_at: { $gte: since },
      lat: { $gte: Number(lat) - latRange, $lte: Number(lat) + latRange },
      lng: { $gte: Number(lng) - lngRange, $lte: Number(lng) + lngRange },
    }).sort({ created_at: -1 }).limit(20);
    const duplicate = nearby.find((item) => haversineKm(Number(lat), Number(lng), item.lat, item.lng) <= duplicateRadiusKm);
    if (duplicate) {
      const duplicateToken = crypto.randomBytes(32).toString("hex");
      const abusePolicy = data.abuse_policy || {};
      await Incident.findByIdAndUpdate(duplicate._id, {
        $addToSet: {
          duplicate_request_ids: clientRequestId,
          access_token_hashes: crypto.createHash("sha256").update(duplicateToken).digest("hex"),
          abuse_flags: { $each: abusePolicy.flags || [] },
          ...(abusePolicy.phoneHash ? { reporter_phone_hashes: abusePolicy.phoneHash } : {}),
        },
        $inc: { duplicate_count: 1 },
        $set: { updated_at: new Date(), ...(abusePolicy.counts ? { abuse_counts: abusePolicy.counts } : {}), ...(abusePolicy.requiresVerification ? { requires_verification: true } : {}), ...(abusePolicy.needsReview ? { abuse_needs_review: true } : {}) },
      });
      const score = scoreIncident({ type: duplicate.type, description: duplicate.description, answers: duplicate.triage_answers, duplicateCount: Number(duplicate.duplicate_count || 0) + 1 });
      const updated = await Incident.findByIdAndUpdate(duplicate._id, { $set: { triage_score: score } }, { new: true });
      await IncidentEvent.create({ incident_id: duplicate._id, type: "incident.duplicate_merged", actor_role: "citizen", data: { request_id: clientRequestId, within_meters: duplicateRadiusKm * 1000 } });
      return { incidentId: updated._id, incident: updated, nearestFacility: "Processing...", incident_access_token: duplicateToken, created: false, duplicate: true };
    }
  }

  let hospitalId = null;
  let facilityId = null;
  let hospitalName = "Emergency Center";
  let agency = null;

  try {
    agency = await routeToAgency(data.type, lat, lng);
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
  const reporterDigits = String(phone || "").replace(/\D/g, "").slice(-8);
  const reporterHistoryCount = reporterDigits.length >= 6
    ? await Incident.countDocuments({ reporter_phone: { $regex: reporterDigits }, is_canary: { $ne: true } })
    : 0;

  let incident;
  try {
    incident = await Incident.create({
    type: data.type,
    lat,
    lng,
    status: "Pending",
    reporter_phone: formattedPhone,
    reporter_phone_hash: data.abuse_policy?.phoneHash || null,
    reporter_phone_hashes: data.abuse_policy?.phoneHash ? [data.abuse_policy.phoneHash] : [],
    description: data.description || undefined,
    session_id: sessionId,
    hospital_id: hospitalId,
    facility_id: facilityId,
    agency_id: agency?._id || null,
    location_source: data.location_source || (data.locationName ? "ussd_area" : source || "unconfirmed"),
    location_landmark: String(data.location_landmark || data.locationName || "").slice(0, 240),
    location_accuracy: Number.isFinite(Number(data.location_accuracy)) ? Number(data.location_accuracy) : null,
    offline_created: Boolean(data.offline_created),
    client_created_at: data.client_created_at
      ? new Date(data.client_created_at)
      : undefined,
    client_request_id: clientRequestId,
    access_token: accessToken,
    triage_score: computeTriageScore(data.type, data.description, data.triage_answers || {}, 0, reporterHistoryCount),
    triage_answers: data.triage_answers || {},
    duplicate_request_ids: [],
    duplicate_count: 0,
    cancel_window_ends_at: new Date(Date.now() + Number((await getSettings()).timers?.citizenCancelWindowSeconds || 5) * 1000),
    abuse_flags: data.abuse_policy?.flags || [],
    abuse_counts: data.abuse_policy?.counts || {},
    requires_verification: Boolean(data.abuse_policy?.requiresVerification),
    abuse_needs_review: Boolean(data.abuse_policy?.needsReview),
    identity_device_id: data.abuse_policy?.deviceHash || null,
    });
  } catch (error) {
    if (error?.code === 11000 && clientRequestId) {
      const existing = await Incident.findOne({ $or: [{ client_request_id: clientRequestId }, { duplicate_request_ids: clientRequestId }] });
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
function computeTriageScore(type, description, answers = {}, duplicateCount = 0, reporterHistoryCount = 0) {
  return scoreIncident({ type, description, answers, duplicateCount, reporterHistoryCount });
}

module.exports = { ussdHandler, triggerEmergency, computeTriageScore };
