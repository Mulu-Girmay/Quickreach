const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");
const { Incident, Message, IncidentEvent, Agency, AuditLog, Volunteer } = require("../../models");
const { triggerEmergency } = require("../../ussd/handler");
const { authMiddleware } = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { requireIncidentAccess } = require("../../middleware/incidentAccess");
const {
  buildIncidentRecommendation,
} = require("../../services/hospitalRecommendation");
const { buildIncidentTimeline } = require("../../services/incidentTimeline");
const { emitPushToEmergencyTeam } = require("../../services/pushFanout");
const { emitIncidentEvent, emitToTeamAndIncident, emitToIncident, emitToTeam, emitToVolunteer } = require("../../sockets/io");
const { normalizeIncidentMessageRole, normalizeRole } = require("../../utils/normalize");
const { maskPhone } = require("../../utils/mask");
const { incidentCreationLimiter } = require("../../middleware/ratelimit");
const { haversineKm } = require("../../utils/geo");
const { enqueueIncidentIntake } = require("../../queues/incidentIntakeQueue");
const { cancelEscalations } = require("../../queues/escalationQueue");
const { sendIncidentSms } = require("../../queues/incidentSmsQueue");
const { assessIncidentAbuse } = require("../abuse/counters");
const { sendPhoneVerificationCode } = require("../abuse/phoneVerification");
const { isCriticalIncident } = require("./triage");
const { recordFalseAlarmStrike } = require("../abuse/strikes");
const messages = require("../../config/messages");

const router = express.Router();

/**
 * Public Incident Trigger (Web Panic Button)
 */
router.post("/public", incidentCreationLimiter, async (req, res) => {
  const requestId = String(req.body?.client_request_id || crypto.randomUUID());
  let abusePolicy;
  try {
    const {
      type,
      lat,
      lng,
      reporter_phone,
      description,
      source,
      offline_created = false,
      client_created_at,
      location_source,
      location_accuracy,
      triage_answers,
      location_landmark,
    } = req.body;
    if (!type || typeof type !== "string") {
      return res.status(400).json({ error: "Incident type is required" });
    }
    const hasLat = lat !== undefined && lat !== null && lat !== "";
    const hasLng = lng !== undefined && lng !== null && lng !== "";
    if (hasLat !== hasLng || (hasLat && (!Number.isFinite(Number(lat)) || Number(lat) < -90 || Number(lat) > 90 || !Number.isFinite(Number(lng)) || Number(lng) < -180 || Number(lng) > 180))) {
      return res.status(400).json({ error: "Provide both valid coordinates, or leave both empty" });
    }
    if (!reporter_phone || typeof reporter_phone !== "string") {
      return res.status(400).json({ error: "reporter_phone is required" });
    }

    if (mongoose.connection.readyState !== 1) {
      try {
        const queuedId = await enqueueIncidentIntake({ type, lat: hasLat ? Number(lat) : null, lng: hasLng ? Number(lng) : null, reporter_phone, description, location_landmark, source: source || "web", offline_created, client_created_at, location_source: location_source || (hasLat ? "gps" : "unconfirmed"), location_accuracy, triage_answers, device_id: req.headers["x-device-id"] || req.body.device_id, ip: req.ip, client_request_id: requestId });
        return res.status(202).json({ queued: true, client_request_id: queuedId, message: "Your request is safely queued and will be processed when the service reconnects." });
      } catch {
        return res.status(503).json({ error: "Incident service is temporarily unavailable. Please retry shortly.", retryable: true });
      }
    }

    const prior = await Incident.findOne({ $or: [{ client_request_id: requestId }, { duplicate_request_ids: requestId }] });
    if (prior) {
      const priorResult = await triggerEmergency({ client_request_id: requestId }, reporter_phone, null, source || "web");
      const isMergedReport = (prior.duplicate_request_ids || []).includes(requestId);
      const payload = { ...priorResult, client_request_id: requestId };
      if (isMergedReport) payload.incident = { ...payload.incident.toObject(), reporter_phone: maskPhone(payload.incident.reporter_phone) };
      return res.json(payload);
    }

    abusePolicy = await assessIncidentAbuse({
      phone: reporter_phone,
      deviceId: req.headers["x-device-id"] || req.body.device_id,
      ip: req.ip,
      critical: isCriticalIncident({ description, answers: triage_answers }),
    });

    const result = await triggerEmergency(
      {
        type,
        lat: hasLat ? Number(lat) : null,
        lng: hasLng ? Number(lng) : null,
        description,
        location_landmark,
        offline_created,
        client_created_at,
        client_request_id: requestId,
        location_source: location_source || (hasLat ? "gps" : "unconfirmed"),
        location_accuracy,
        triage_answers,
        abuse_policy: abusePolicy,
        device_id: req.headers["x-device-id"] || req.body.device_id,
      },
      reporter_phone,
      null,
      source || "web",
    );

    // Create an initial citizen message so dispatch chat has a first SOS entry.
    const incidentId = result?.incident?._id;
    if (incidentId && result.created !== false) {
      const initialMessage = await Message.create({
        incident_id: incidentId,
        sender: "citizen",
        message:
          description?.trim() ||
          `SOS alert received for ${type || result.incident.type || "Unknown"} emergency.`,
      });
      emitToTeamAndIncident(
        incidentId,
        `message-${incidentId}`,
        initialMessage,
      );
    }

    if (incidentId && (abusePolicy?.flags.length || abusePolicy?.criticalBypass)) {
      await AuditLog.create({
        actor_id: null,
        action: abusePolicy.criticalBypass ? "abuse.critical_bypass" : "abuse.alert_flagged",
        target_type: "Incident",
        target_id: String(incidentId),
        after: { flags: abusePolicy.flags, counts: abusePolicy.counts, critical_bypass: abusePolicy.criticalBypass },
      });
    }
    if (incidentId && abusePolicy?.phoneVerificationRequired) {
      await sendPhoneVerificationCode(reporter_phone, requestId);
    }

    // Team-scoped, split by privilege: dispatchers/admins get the full
    // record, volunteers get it with the phone number masked. Previously
    // this was io.emit("new-incident", ...) — a global broadcast to every
    // connected socket, authenticated or not.
    if (result.created !== false) emitIncidentEvent("new-incident", result.incident, { incidentId });

    if (result.created !== false) await emitPushToEmergencyTeam(
      {
        title: "New Emergency Alert",
        body: `${result.incident.type} incident reported. Open QuickReach to review details.`,
        url: "/dispatcher",
        tag: `incident-${result.incident._id || result.incident.id}`,
        data: {
          incidentId: String(result.incident._id || result.incident.id || ""),
          status: result.incident.status || "Pending",
        },
      },
      {
        incidentLocation: {
          lat: result.incident.lat,
          lng: result.incident.lng,
        },
      },
    );
    const response = { ...result, client_request_id: requestId };
    if (abusePolicy?.flags.length) {
      response.abuse = { flags: abusePolicy.flags, form_limited: abusePolicy.formLimited, requires_verification: abusePolicy.requiresVerification };
      const numberType = type === "Fire" ? "fire" : type === "Police" || type === "Crime or threat" ? "police" : "health";
      response.message = messages.renderMessage(abusePolicy.formLimited ? "abuse.form_limited" : abusePolicy.phoneVerificationRequired ? "abuse.phone_verification_required" : "abuse.flagged", {
        minutes: abusePolicy.formLimitMinutes,
        officialNumber: abusePolicy.officialNumbers?.[numberType] || abusePolicy.officialNumbers?.general || "listed in your local emergency guidance",
      });
    }
    if (result.duplicate && response.incident) {
      response.incident = { ...response.incident.toObject(), reporter_phone: maskPhone(response.incident.reporter_phone) };
    }
    res.json(response);
  } catch (err) {
    const mongoUnavailable = mongoose.connection.readyState !== 1 || ["MongoServerSelectionError", "MongooseServerSelectionError"].includes(err.name) || ["ECONNRESET", "ETIMEDOUT"].includes(err.code);
    if (mongoUnavailable && req.body?.reporter_phone) {
      try {
        const queuedId = await enqueueIncidentIntake({ ...req.body, device_id: req.headers["x-device-id"] || req.body.device_id, ip: req.ip, abuse_policy: abusePolicy, client_request_id: requestId });
        return res.status(202).json({ queued: true, client_request_id: queuedId, message: "Your request is safely queued and will be processed when the service reconnects." });
      } catch {
        return res.status(503).json({ error: "Incident service is temporarily unavailable. Please retry shortly.", retryable: true });
      }
    }
    console.error("Public Incident Error:", err.message, err.details || err);
    res.status(500).json({ error: err.message || "Failed to create incident" });
  }
});

router.get(
  "/",
  authMiddleware,
  requireRoles("volunteer", "dispatcher", "super_admin"),
  async (req, res) => {
    try {
      const role = normalizeRole(req.user?.role);
      let query = { is_canary: { $ne: true } };
      if (role === "dispatcher") {
        query.agency_id = req.user.agency_id || null;
      } else if (role === "volunteer") {
        if (!req.user.email_verified || req.user.approval_status !== "approved" || !req.user.is_online) {
          return res.json({ incidents: [] });
        }
        if (!req.user.agency_id) return res.json({ incidents: [] });
        const matchingTypes = [];
        const approvedSkills = req.user.approved_skills || [];
        if (approvedSkills.includes("health")) matchingTypes.push("Medical", "Accident", "Disaster", "Unsure");
        if (approvedSkills.includes("fire_safety")) matchingTypes.push("Fire");
        if (!matchingTypes.length) return res.json({ incidents: [] });
        query = {
          is_canary: { $ne: true },
          $or: [
          { assigned_volunteer_id: req.user._id },
            { status: { $in: ["Pending", "Acknowledged"] }, type: { $in: matchingTypes }, agency_id: req.user.agency_id, requires_verification: { $ne: true }, responder_declined_ids: { $ne: req.user._id } },
          ],
        };
      }
      let incidents = await Incident.find(query).sort({ triage_score: -1, created_at: 1 }).lean();

      if (role === "volunteer") {
        incidents = incidents.filter((incident) => {
          if (String(incident.assigned_volunteer_id || "") === String(req.user._id)) return true;
          if (incident.lat == null || incident.lng == null) return false;
          if (req.user.lat == null || req.user.lng == null) return false;
          return haversineKm(Number(req.user.lat), Number(req.user.lng), incident.lat, incident.lng) <= Number(incident.volunteer_radius_km || 5);
        });
      }

      const sanitized =
        role === "dispatcher" || role === "super_admin"
          ? incidents
          : incidents.map((incident) => ({
              ...incident,
              reporter_phone: maskPhone(incident.reporter_phone),
            }));

      res.json({ incidents: sanitized });
    } catch (err) {
      console.error("Fetch incidents error:", err);
      res.status(500).json({ error: "Failed to fetch incidents" });
    }
  },
);

router.get("/:id", requireIncidentAccess, async (req, res) => {
  try {
    const incident =
      req.publicIncident || (await Incident.findById(req.params.id));
    if (!incident) {
      return res.status(404).json({ error: "Incident not found" });
    }
    const responseIncident = incident.toObject ? incident.toObject() : incident;
    if (!req.user || normalizeRole(req.user.role) === "citizen") responseIncident.reporter_phone = maskPhone(responseIncident.reporter_phone);
    res.json({ incident: responseIncident });
  } catch (err) {
    console.error("Fetch incident error:", err);
    res.status(500).json({ error: "Failed to fetch incident" });
  }
});

router.get("/:id/events", requireIncidentAccess, async (req, res) => {
  const since = req.query.since ? new Date(req.query.since) : new Date(0);
  if (Number.isNaN(since.getTime())) return res.status(400).json({ error: "since must be a valid date" });
  const events = await IncidentEvent.find({ incident_id: req.params.id, at: { $gt: since } }).sort({ at: 1 }).limit(500).lean();
  return res.json({ events });
});

router.get("/:id/responder", requireIncidentAccess, async (req, res) => {
  if (req.user && normalizeRole(req.user.role) !== "citizen") {
    return res.status(403).json({ error: "Responder tracking is available to the incident reporter" });
  }
  if (!req.headers["x-incident-token"]) return res.status(401).json({ error: "Incident token required" });
  const incident = await Incident.findById(req.params.id).select("status assigned_volunteer_id assigned_volunteer_name responder_lat responder_lng responder_location_updated_at lat lng").lean();
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  if (!incident.assigned_volunteer_id) return res.json({ responder: null, status: incident.status });
  const volunteer = await Volunteer.findById(incident.assigned_volunteer_id).select("lat lng last_active").lean();
  const lat = volunteer?.lat ?? incident.responder_lat;
  const lng = volunteer?.lng ?? incident.responder_lng;
  const distanceKm = incident.lat != null && incident.lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
    ? haversineKm(incident.lat, incident.lng, Number(lat), Number(lng))
    : null;
  return res.json({
    status: incident.status,
    responder: {
      name: incident.assigned_volunteer_name,
      lat: lat ?? null,
      lng: lng ?? null,
      updated_at: incident.responder_location_updated_at || volunteer?.last_active || null,
      distance_km: distanceKm,
      estimated_eta_minutes: distanceKm == null ? null : Math.max(1, Math.ceil(distanceKm * 3)),
    },
  });
});

router.post("/:id/cancel", requireIncidentAccess, async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  const role = normalizeRole(req.user?.role);
  const isDispatcher = role === "dispatcher";
  const isReporter = Boolean(req.headers["x-incident-token"]) || role === "citizen";
  if (!isDispatcher && req.duplicateReporterToken) return res.status(403).json({ error: "Only the original reporter can cancel a merged incident" });
  if (isDispatcher && String(incident.agency_id || "") !== String(req.user.agency_id || "")) return res.status(403).json({ error: "This dispatcher can only manage their agency's incidents" });
  if (!isDispatcher && !isReporter) return res.status(403).json({ error: "Only the reporter or agency dispatcher can cancel this incident" });
  if (["Resolved", "Cancelled", "False alarm"].includes(incident.status)) return res.status(409).json({ error: "This incident is already closed" });
  const reason = String(req.body?.reason || "no_longer_needed");
  if (!isDispatcher && !["no_longer_needed", "false_alarm"].includes(reason)) return res.status(400).json({ error: "reason must be no_longer_needed or false_alarm" });
  const now = new Date();
  if (isDispatcher) {
    if (reason !== "false_alarm" || !String(req.body?.note || "").trim()) return res.status(400).json({ error: "Dispatchers must provide a false alarm reason" });
    incident.status = "False alarm";
    incident.cancel_reason = String(req.body.note).trim();
  } else if (reason === "false_alarm" && now > new Date(incident.cancel_window_ends_at || new Date(incident.created_at).getTime() + 5000)) {
    incident.citizen_cancel_requested_at = now;
    incident.cancel_reason = "Reporter requested false alarm review";
  } else {
    incident.status = "Cancelled";
    incident.cancel_reason = reason === "false_alarm" ? "Reporter cancelled within the 5-second window" : "No longer needed";
  }
  incident.updated_at = now;
  await incident.save();
  await IncidentEvent.create({ incident_id: incident._id, type: isDispatcher ? "incident.false_alarm_confirmed" : incident.citizen_cancel_requested_at ? "incident.false_alarm_requested" : "incident.cancelled", actor_id: req.user?._id || null, actor_role: isDispatcher ? "dispatcher" : "citizen", data: { reason, within_cancel_window: now <= new Date(incident.cancel_window_ends_at || new Date(incident.created_at).getTime() + 5000), note: isDispatcher ? String(req.body.note).trim() : null } });
  if (isDispatcher) {
    await recordFalseAlarmStrike({ reporterPhone: incident.reporter_phone, incident, dispatcher: req.user, reason: incident.cancel_reason });
    await AuditLog.create({ actor_id: req.user._id, action: "incident.false_alarm_confirmed", target_type: "Incident", target_id: String(incident._id), after: { reason: incident.cancel_reason } });
  }
  if (["Cancelled", "False alarm"].includes(incident.status)) await cancelEscalations(incident._id);
  emitIncidentEvent(incident.citizen_cancel_requested_at ? "incident-false-alarm-requested" : "incident-updated", incident, { incidentId: incident._id });
  if (incident.assigned_volunteer_id) emitToVolunteer(incident.assigned_volunteer_id, incident.citizen_cancel_requested_at ? "incident-false-alarm-requested" : "incident-updated", incident);
  return res.json({ incident, review_requested: Boolean(incident.citizen_cancel_requested_at) });
});

router.patch("/:id/triage", authMiddleware, requireRoles("dispatcher"), async (req, res) => {
  const score = Number(req.body?.score);
  const reason = String(req.body?.reason || "").trim();
  if (!Number.isInteger(score) || score < 1 || score > 5 || !reason) return res.status(400).json({ error: "score from 1 to 5 and a reason are required" });
  const incident = await Incident.findById(req.params.id);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  if (String(incident.agency_id || "") !== String(req.user.agency_id || "")) return res.status(403).json({ error: "This dispatcher can only manage their agency's incidents" });
  const before = { triage_score: incident.triage_score, score_override: incident.score_override };
  incident.triage_score = score;
  incident.score_override = { score, reason, actor_id: req.user._id, at: new Date() };
  incident.updated_at = new Date();
  await incident.save();
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.triage_overridden", actor_id: req.user._id, actor_role: "dispatcher", data: { score, reason } });
  await AuditLog.create({ actor_id: req.user._id, action: "incident.triage_overridden", target_type: "Incident", target_id: String(incident._id), before, after: { triage_score: score, score_override: incident.score_override } });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/verify-reporter", authMiddleware, requireRoles("dispatcher"), async (req, res) => {
  const incident = await Incident.findById(req.params.id);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  if (String(incident.agency_id || "") !== String(req.user.agency_id || "")) return res.status(403).json({ error: "This dispatcher can only manage their agency's incidents" });
  if (!incident.requires_verification) return res.status(409).json({ error: "This incident does not need callback verification" });
  const before = { requires_verification: incident.requires_verification, abuse_flags: incident.abuse_flags };
  incident.requires_verification = false;
  incident.abuse_flags = incident.abuse_flags.filter((flag) => !["verify_by_callback", "dispatcher_callback_required", "form_rate_limited", "phone_verification_required"].includes(flag));
  incident.updated_at = new Date();
  await incident.save();
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.reporter_verified", actor_id: req.user._id, actor_role: "dispatcher" });
  await AuditLog.create({ actor_id: req.user._id, action: "abuse.callback_verified", target_type: "Incident", target_id: String(incident._id), before, after: { requires_verification: false, abuse_flags: incident.abuse_flags } });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  emitIncidentEvent("new-incident", incident, { incidentId: incident._id });
  await emitPushToEmergencyTeam({ title: "Reporter callback verified", body: `Responders may now accept this ${incident.type} incident.`, url: "/volunteer", tag: `verified-${incident._id}`, data: { incidentId: String(incident._id) } }, { incidentLocation: { lat: incident.lat, lng: incident.lng } });
  return res.json({ incident });
});

router.post("/:id/location", requireIncidentAccess, async (req, res) => {
  if (req.duplicateReporterToken) return res.status(403).json({ error: "Only the original reporter can refine the merged incident location" });
  if (!req.headers["x-incident-token"] && normalizeRole(req.user?.role) !== "citizen") return res.status(403).json({ error: "Only the incident reporter can refine its location" });
  const lat = Number(req.body?.lat); const lng = Number(req.body?.lng); const accuracy = Number(req.body?.location_accuracy);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: "Valid lat and lng are required" });
  const incident = await Incident.findByIdAndUpdate(req.params.id, { $set: { lat, lng, location_landmark: "", location_source: req.body.location_source || "refined", location_accuracy: Number.isFinite(accuracy) ? accuracy : null, updated_at: new Date() } }, { new: true });
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.location_refined", actor_role: "citizen", data: { lat, lng, location_source: incident.location_source, location_accuracy: incident.location_accuracy } });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/acknowledge", authMiddleware, requireRoles("dispatcher"), async (req, res) => {
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, agency_id: req.user.agency_id, status: { $in: ["Pending", "Dispatched"] }, acknowledged_at: null }, { $set: { status: "Acknowledged", acknowledged_at: new Date(), acknowledged_by: req.user._id, updated_at: new Date() } }, { new: true });
  if (!incident) return res.status(409).json({ error: "Incident is unavailable or already acknowledged" });
  await cancelEscalations(incident._id);
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.acknowledged", actor_id: req.user._id, actor_role: "dispatcher" });
  if (incident.reporter_phone) await sendIncidentSms(String(incident._id), "acknowledged", { reporter_phone: incident.reporter_phone, message: messages.renderMessage("sms.incident.acknowledged", { type: incident.type }) });
  emitIncidentEvent("incident-acknowledged", incident, { incidentId: incident._id });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.patch("/:id/progress", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const progress = String(req.body?.progress || "");
  if (!["accepted", "en_route", "on_scene", "done", "cannot_reach"].includes(progress)) return res.status(400).json({ error: "Invalid progress value" });
  if (progress === "cannot_reach") {
    const incident = await Incident.findOneAndUpdate({ _id: req.params.id, assigned_volunteer_id: req.user._id }, { $set: { assigned_volunteer_id: null, assigned_volunteer_name: null, assigned_at: null, volunteer_accepted_at: null, volunteer_progress: null, status: "Pending", updated_at: new Date() }, $addToSet: { responder_declined_ids: req.user._id }, $pull: { volunteer_steps_fired: { $in: [4, 5, 6] } } }, { new: true });
    if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
    await IncidentEvent.create({ incident_id: incident._id, type: "volunteer.cannot_reach", actor_id: req.user._id, actor_role: "volunteer", data: { reason: req.body?.reason || null } });
    emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
    return res.json({ incident });
  }
  const incident = await Incident.findOne({ _id: req.params.id, assigned_volunteer_id: req.user._id });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  const progressTransitions = { accepted: ["Dispatched"], en_route: ["Dispatched"], on_scene: ["En route"], done: ["On scene"] };
  if (progress !== "accepted" && !progressTransitions[progress]?.includes(incident.status)) {
    return res.status(409).json({ error: `Progress ${progress} cannot follow ${incident.status}` });
  }
  const safetyChecklist = req.body?.safety_checklist;
  if (progress === "en_route" && ["ppe", "scene_safe", "communication"].some((key) => safetyChecklist?.[key] !== true)) {
    return res.status(400).json({ error: "Complete the three-point safety checklist before going en route" });
  }
  incident.volunteer_progress = progress;
  if (progress === "en_route") { incident.status = "En route"; incident.en_route_at = new Date(); }
  if (progress === "on_scene") incident.status = "On scene";
  if (progress === "done") { incident.status = "Resolved"; incident.outcome = req.body?.outcome || "treated"; incident.outcome_note = req.body?.note || "Responder marked the incident complete."; }
  incident.updated_at = new Date();
  await incident.save();
  if (progress === "on_scene" && incident.reporter_phone) {
    await sendIncidentSms(String(incident._id), "arrived", { reporter_phone: incident.reporter_phone, message: messages.renderMessage("sms.incident.arrived", { type: incident.type }) });
  }
  if (progress === "done" && incident.reporter_phone) {
    await sendIncidentSms(String(incident._id), "resolved", { reporter_phone: incident.reporter_phone, message: messages.renderMessage("sms.incident.resolved", { type: incident.type }) });
  }
  await IncidentEvent.create({
    incident_id: incident._id,
    type: `volunteer.${progress}`,
    actor_id: req.user._id,
    actor_role: "volunteer",
    data: progress === "en_route" ? { safety_checklist: safetyChecklist } : {},
  });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/volunteer-decline", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, assigned_volunteer_id: req.user._id }, { $set: { assigned_volunteer_id: null, assigned_volunteer_name: null, assigned_at: null, volunteer_accepted_at: null, en_route_at: null, volunteer_progress: null, status: "Pending", updated_at: new Date() }, $addToSet: { responder_declined_ids: req.user._id }, $pull: { volunteer_steps_fired: { $in: [4, 5, 6] } } }, { new: true });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  await IncidentEvent.create({ incident_id: incident._id, type: "volunteer.declined", actor_id: req.user._id, actor_role: "volunteer", data: { reason: req.body?.reason || null } });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/responder-location", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const lat = Number(req.body?.lat); const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: "Valid lat and lng are required" });
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, assigned_volunteer_id: req.user._id }, { $set: { responder_lat: lat, responder_lng: lng, responder_location_updated_at: new Date() } }, { new: true });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  const updatedAt = incident.responder_location_updated_at;
  await Volunteer.updateOne({ _id: req.user._id }, { $set: { lat, lng, last_active: updatedAt } });
  await IncidentEvent.create({ incident_id: incident._id, type: "volunteer.location_updated", actor_id: req.user._id, actor_role: "volunteer", data: { lat, lng } });
  const locationEvent = { incidentId: String(incident._id), lat, lng, updated_at: updatedAt };
  emitToIncident(incident._id, "responder-location", locationEvent);
  emitToTeam("responder-location", { ...locationEvent, agency_id: incident.agency_id });
  return res.json({ updated: true });
});

router.get(
  "/:id/recommendation",
  authMiddleware,
  requireRoles("dispatcher", "super_admin"),
  async (req, res) => {
    try {
      const incident = await Incident.findById(req.params.id);
      if (!incident) {
        return res.status(404).json({ error: "Incident not found" });
      }
      if (normalizeRole(req.user.role) === "dispatcher" &&
          String(incident.agency_id || "") !== String(req.user.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only view their agency's incidents" });
      }

      const recommendation = await buildIncidentRecommendation(incident);
      res.json({ recommendation });
    } catch {
      res.status(500).json({ error: "Failed to get recommendation" });
    }
  },
);

router.get(
  "/:id/timeline",
  authMiddleware,
  requireRoles("dispatcher", "super_admin"),
  async (req, res) => {
    try {
      const incident = await Incident.findById(req.params.id);
      if (!incident) {
        return res.status(404).json({ error: "Incident not found" });
      }
      if (normalizeRole(req.user.role) === "dispatcher" &&
          String(incident.agency_id || "") !== String(req.user.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only view their agency's incidents" });
      }

      const timeline = await buildIncidentTimeline(incident);
      res.json({ timeline });
    } catch {
      res.status(500).json({ error: "Failed to get timeline" });
    }
  },
);

router.post(
  "/:id/volunteer-accept",
  authMiddleware,
  requireRoles("volunteer", "dispatcher"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const volunteer = req.user;

      const role = normalizeIncidentMessageRole(volunteer.role);
      if (role === "volunteer" && volunteer.approval_status !== "approved") {
        return res.status(403).json({
          error:
            volunteer.approval_status === "rejected"
              ? "Your volunteer application was not approved. Contact a dispatcher for details."
              : "Your volunteer registration is pending dispatcher approval.",
        });
      }
      if (role === "volunteer" && !volunteer.email_verified) {
        return res.status(403).json({ error: "Please verify your email before responding to incidents" });
      }

      const targetIncident = await Incident.findById(id).select("type agency_id requires_verification");
      if (!targetIncident) return res.status(404).json({ error: "Incident not found" });
      if (role === "volunteer" && targetIncident.requires_verification) return res.status(409).json({ error: "A dispatcher must confirm the reporter before volunteers can accept this alert" });
      const targetAgency = targetIncident.agency_id
        ? await Agency.findById(targetIncident.agency_id).select("type")
        : null;
      if (role === "dispatcher" &&
          String(targetIncident.agency_id || "") !== String(volunteer.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only manage their agency's incidents" });
      }
      const incidentType = String(targetIncident.type || "").toLowerCase();
      const policeIncident = targetAgency?.type === "police" ||
        ["police", "crime", "threat", "crime or threat"].includes(incidentType);
      if (role === "volunteer" && policeIncident) {
        return res.status(403).json({ error: "Volunteers cannot be sent to police or crime incidents" });
      }
      if (role === "volunteer") {
        const requiredSkill = ["fire", "fire & rescue"].includes(incidentType) ? "fire_safety" : "health";
        if (!volunteer.approved_skills?.includes(requiredSkill)) {
          return res.status(403).json({ error: "Your approved skills do not match this incident" });
        }
        if (!volunteer.agency_id || String(volunteer.agency_id) !== String(targetIncident.agency_id || "")) {
          return res.status(403).json({ error: "This incident is outside your approved agency" });
        }
      }

      // Atomic, conditional update: only succeeds if assigned_volunteer_id
      // is still null AND the incident is still Pending at the moment
      // MongoDB applies the write. If two volunteers race to accept the
      // same Pending incident, MongoDB serializes the writes per-document —
      // exactly one of these calls can match the filter and win; the other
      // gets null back and is told it's taken.
      const incident = await Incident.findOneAndUpdate(
        { _id: id, assigned_volunteer_id: null, status: { $in: ["Pending", "Acknowledged"] }, requires_verification: { $ne: true }, responder_declined_ids: { $ne: volunteer._id } },
        {
          $set: {
            assigned_volunteer_id: volunteer._id,
            assigned_volunteer_name: volunteer.name,
            assigned_at: new Date(),
            volunteer_accepted_at: new Date(),
            volunteer_progress: "accepted",
            status: "Dispatched",
            updated_at: new Date(),
          },
          $pull: { volunteer_steps_fired: { $in: [4, 5, 6] } },
        },
        { new: true },
      );

      if (!incident) {
        const existing = await Incident.findById(id);
        if (!existing) {
          return res.status(404).json({ error: "Incident not found" });
        }
        if (!["Pending", "Acknowledged"].includes(existing.status)) {
          return res.status(409).json({
            error: `This incident is already "${existing.status}" and can no longer be accepted.`,
          });
        }
        return res.status(409).json({
          error:
            "This incident has already been accepted by another responder.",
          assigned_volunteer_name: existing.assigned_volunteer_name,
        });
      }

      await IncidentEvent.create({
        incident_id: incident._id,
        type: "incident.accepted",
        actor_id: volunteer._id,
        actor_role: role,
        data: { assigned_volunteer_id: volunteer._id },
      });

      const responderLabel =
        normalizeIncidentMessageRole(volunteer.role) || "volunteer";
      const acceptMessage = await Message.create({
        incident_id: id,
        sender: responderLabel,
        message: `${responderLabel === "dispatcher" ? "Dispatcher" : "Volunteer"} update: ${volunteer.name} has accepted this incident and is en route.`,
      });

      emitIncidentEvent("incident-updated", incident, { incidentId: id });
      emitIncidentEvent(`incident-${id}`, incident, { incidentId: id });
      emitToTeamAndIncident(id, `message-${id}`, acceptMessage);

      await emitPushToEmergencyTeam(
        {
          title: "Volunteer Accepted Incident",
          body: `${volunteer.name} accepted the ${incident.type} incident and is en route.`,
          url: "/dispatcher",
          tag: `incident-accept-${id}`,
          data: { incidentId: String(id) },
        },
        { incidentLocation: { lat: incident.lat, lng: incident.lng } },
      );

      if (incident.reporter_phone) {
        try {
          const smsMessage = messages.renderMessage("sms.incident.assigned", { name: volunteer.name, type: incident.type });
          await sendIncidentSms(String(incident._id), "volunteer-accepted", { reporter_phone: incident.reporter_phone, message: smsMessage });
        } catch (smsError) {
          console.error("SMS notification failed:", smsError);
        }
      }

      res.json({ success: true, message: "Incident accepted", incident });
    } catch (err) {
      console.error("Volunteer accept error:", err);
      res.status(500).json({ error: "Failed to accept incident" });
    }
  },
);

// Valid forward-only transitions. A dispatcher can't jump straight from
// Pending to Resolved — an incident has to actually be Dispatched first.
const VALID_STATUS_TRANSITIONS = {
  Pending: ["Acknowledged", "Dispatched", "Cancelled", "False alarm"],
  Acknowledged: ["Dispatched", "Cancelled", "False alarm"],
  Dispatched: ["En route", "Resolved", "Cancelled", "False alarm"],
  "En route": ["On scene", "Resolved", "Cancelled", "False alarm"],
  "On scene": ["Resolved", "False alarm"],
  Resolved: [],
  Cancelled: [],
  "False alarm": [],
};

router.patch(
  "/:id/status",
  authMiddleware,
  requireRoles("dispatcher"),
  async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const current = await Incident.findById(id);
      if (!current) {
        return res.status(404).json({ error: "Incident not found" });
      }
      if (String(current.agency_id || "") !== String(req.user.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only update their agency's incidents" });
      }

      if (status === "Resolved" && (!req.body?.outcome || !String(req.body?.note || "").trim())) {
        return res.status(400).json({ error: "A resolution outcome and note are required" });
      }
      if (status === "False alarm" && !String(req.body?.reason || "").trim()) {
        return res.status(400).json({ error: "A reason is required to confirm a false alarm" });
      }
      if (status === "Cancelled" && !String(req.body?.reason || "").trim()) {
        return res.status(400).json({ error: "A cancellation reason is required" });
      }

      const allowedNextStatuses =
        VALID_STATUS_TRANSITIONS[current.status] || [];
      if (!allowedNextStatuses.includes(status)) {
        return res.status(400).json({
          error: `Cannot change status from "${current.status}" to "${status}". Valid next step(s): ${
            allowedNextStatuses.length
              ? allowedNextStatuses.join(", ")
              : "none — this incident is already closed"
          }.`,
        });
      }

      const incident = await Incident.findOneAndUpdate(
        { _id: id, status: current.status, agency_id: req.user.agency_id },
        { $set: { status, updated_at: new Date(), ...(status === "Acknowledged" ? { acknowledged_at: new Date(), acknowledged_by: req.user._id } : {}), ...(status === "Resolved" ? { outcome: req.body.outcome, outcome_note: String(req.body.note).trim() } : {}), ...(["False alarm", "Cancelled"].includes(status) ? { cancel_reason: String(req.body.reason || req.body.note).trim() } : {}) } },
        { new: true },
      );
      // ...rest unchanged

      if (!incident) {
        return res.status(409).json({ error: "Incident changed during this update. Refresh and try again." });
      }

      if (status === "Acknowledged") await cancelEscalations(incident._id);
      if (["Cancelled", "False alarm"].includes(status)) await cancelEscalations(incident._id);

      await IncidentEvent.create({
        incident_id: incident._id,
        type: "incident.status_changed",
        actor_id: req.user._id,
        actor_role: "dispatcher",
        data: { status },
      });
      if (status === "False alarm") {
        await recordFalseAlarmStrike({ reporterPhone: incident.reporter_phone, incident, dispatcher: req.user, reason: req.body.reason });
        await AuditLog.create({ actor_id: req.user._id, action: "incident.false_alarm_confirmed", target_type: "Incident", target_id: String(incident._id), after: { reason: req.body.reason } });
      }
      if (status === "On scene" && incident.reporter_phone) {
        await sendIncidentSms(String(incident._id), "arrived", { reporter_phone: incident.reporter_phone, message: messages.renderMessage("sms.incident.arrived", { type: incident.type }) });
      }

      const dispatcherUpdate = await Message.create({
        incident_id: id,
        sender: normalizeIncidentMessageRole(req.user?.role) || "dispatcher",
        message: `Dispatcher updated the incident status to ${status}.`,
      });

      emitIncidentEvent("incident-updated", incident, { incidentId: id });
      emitIncidentEvent(`incident-${id}`, incident, { incidentId: id });
      emitToTeamAndIncident(id, `message-${id}`, dispatcherUpdate);

      await emitPushToEmergencyTeam(
        {
          title: `Incident ${status}`,
          body: `${incident.type} case is now marked ${status.toLowerCase()}.`,
          url: "/dispatcher",
          tag: `incident-status-${id}`,
          data: {
            incidentId: String(id),
            status,
          },
        },
        { incidentLocation: { lat: incident.lat, lng: incident.lng } },
      );

      if (status === "Resolved" && incident.reporter_phone) {
        try {
          const smsMessage = messages.renderMessage("sms.incident.resolved", { type: incident.type });
          await sendIncidentSms(String(incident._id), "resolved", { reporter_phone: incident.reporter_phone, message: smsMessage });
        } catch (smsError) {
          console.error("SMS notification failed:", smsError);
        }
      }

      res.json(incident);
    } catch (err) {
      console.error("Update status error:", err);
      res.status(500).json({ error: "Failed to update status" });
    }
  },
);

router.post(
  "/:id/handoff",
  authMiddleware,
  requireRoles("dispatcher"),
  async (req, res) => {
    try {
      const { agency_id: destinationAgencyId, reason } = req.body || {};
      if (!destinationAgencyId || typeof reason !== "string" || !reason.trim()) {
        return res.status(400).json({ error: "agency_id and a handoff reason are required" });
      }
      const incident = await Incident.findById(req.params.id);
      if (!incident) return res.status(404).json({ error: "Incident not found" });
      if (String(incident.agency_id || "") !== String(req.user.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only hand off their agency's incidents" });
      }
      const destination = await Agency.findOne({ _id: destinationAgencyId, status: "active" });
      if (!destination) return res.status(404).json({ error: "Active destination agency not found" });
      if (String(destination._id) === String(incident.agency_id)) {
        return res.status(400).json({ error: "Incident already belongs to this agency" });
      }
      const fromAgencyId = incident.agency_id;
      incident.handoffs.push({
        from_agency_id: fromAgencyId,
        to_agency_id: destination._id,
        reason: reason.trim(),
        actor_id: req.user._id,
        at: new Date(),
      });
      incident.agency_id = destination._id;
      incident.updated_at = new Date();
      await incident.save();
      await IncidentEvent.create({
        incident_id: incident._id,
        type: "incident.handed_off",
        actor_id: req.user._id,
        actor_role: "dispatcher",
        data: { from_agency_id: fromAgencyId, to_agency_id: destination._id, reason: reason.trim() },
      });
      const handoffMessage = await Message.create({
        incident_id: incident._id,
        sender: "dispatcher",
        agency_id: destination._id,
        message: `Incident handed to ${destination.name}: ${reason.trim()}`,
      });
      emitIncidentEvent("incident-handoff", incident, { incidentId: incident._id });
      emitToTeamAndIncident(incident._id, `message-${incident._id}`, handoffMessage);
      return res.json({ incident });
    } catch (err) {
      console.error("Incident handoff error:", err);
      return res.status(500).json({ error: "Unable to hand off incident" });
    }
  },
);

module.exports = router;
