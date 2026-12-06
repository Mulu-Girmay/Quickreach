const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");
const { Incident, Message, IncidentEvent, Agency } = require("../../models");
const { triggerEmergency } = require("../../ussd/handler");
const { sendSMS } = require("../../lib/sms");
const { authMiddleware } = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { requireIncidentAccess } = require("../../middleware/incidentAccess");
const {
  buildIncidentRecommendation,
} = require("../../services/hospitalRecommendation");
const { buildIncidentTimeline } = require("../../services/incidentTimeline");
const { emitPushToEmergencyTeam } = require("../../services/pushFanout");
const { emitIncidentEvent, emitToTeamAndIncident } = require("../../sockets/io");
const { normalizeIncidentMessageRole, normalizeRole } = require("../../utils/normalize");
const { maskPhone } = require("../../utils/mask");
const { incidentCreationLimiter } = require("../../middleware/ratelimit");
const { haversineKm } = require("../../utils/geo");
const { enqueueIncidentIntake } = require("../../queues/incidentIntakeQueue");
const { cancelEscalations } = require("../../queues/escalationQueue");
const { sendIncidentSms } = require("../../queues/incidentSmsQueue");

const router = express.Router();

/**
 * Public Incident Trigger (Web Panic Button)
 */
router.post("/public", incidentCreationLimiter, async (req, res) => {
  const requestId = String(req.body?.client_request_id || crypto.randomUUID());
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
    } = req.body;
    if (!type || typeof type !== "string") {
      return res.status(400).json({ error: "Incident type is required" });
    }
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return res.status(400).json({ error: "A valid lat and lng are required" });
    }
    if (!reporter_phone || typeof reporter_phone !== "string") {
      return res.status(400).json({ error: "reporter_phone is required" });
    }

    if (mongoose.connection.readyState !== 1) {
      try {
        const queuedId = await enqueueIncidentIntake({ type, lat: Number(lat), lng: Number(lng), reporter_phone, description, source: source || "web", offline_created, client_created_at, location_source, location_accuracy, client_request_id: requestId });
        return res.status(202).json({ queued: true, client_request_id: queuedId, message: "Your request is safely queued and will be processed when the service reconnects." });
      } catch {
        return res.status(503).json({ error: "Incident service is temporarily unavailable. Please retry shortly.", retryable: true });
      }
    }

    const unresolvedCount = await Incident.countDocuments({
      reporter_phone,
      status: { $in: ["Pending", "Dispatched"] },
      is_canary: { $ne: true },
    });
    if (unresolvedCount >= 3) {
      return res.status(429).json({
        error: "You already have 3 active SOS incidents. Please wait for one to be resolved before sending another.",
      });
    }

    const result = await triggerEmergency(
      {
        type,
        lat,
        lng,
        description,
        offline_created,
        client_created_at,
        client_request_id: requestId,
        location_source,
        location_accuracy,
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
    res.json({ ...result, client_request_id: requestId });
  } catch (err) {
    const mongoUnavailable = mongoose.connection.readyState !== 1 || ["MongoServerSelectionError", "MongooseServerSelectionError"].includes(err.name) || ["ECONNRESET", "ETIMEDOUT"].includes(err.code);
    if (mongoUnavailable && req.body?.reporter_phone) {
      try {
        const queuedId = await enqueueIncidentIntake({ ...req.body, client_request_id: requestId });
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
        const matchingTypes = [];
        if (req.user.skills?.includes("health")) matchingTypes.push("Medical", "Accident", "Disaster", "Unsure");
        if (req.user.skills?.includes("fire_safety")) matchingTypes.push("Fire");
        if (!matchingTypes.length) return res.json({ incidents: [] });
        query = {
          is_canary: { $ne: true },
          $or: [
            { assigned_volunteer_id: req.user._id },
            { status: "Pending", type: { $in: matchingTypes }, agency_id: { $ne: null } },
          ],
        };
      }
      let incidents = await Incident.find(query).sort({ created_at: -1 }).lean();

      if (role === "volunteer") {
        incidents = incidents.filter((incident) => {
          if (String(incident.assigned_volunteer_id || "") === String(req.user._id)) return true;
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
    res.json({ incident });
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

router.post("/:id/location", requireIncidentAccess, async (req, res) => {
  if (!req.headers["x-incident-token"] && normalizeRole(req.user?.role) !== "citizen") return res.status(403).json({ error: "Only the incident reporter can refine its location" });
  const lat = Number(req.body?.lat); const lng = Number(req.body?.lng); const accuracy = Number(req.body?.location_accuracy);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: "Valid lat and lng are required" });
  const incident = await Incident.findByIdAndUpdate(req.params.id, { $set: { lat, lng, location_source: req.body.location_source || "refined", location_accuracy: Number.isFinite(accuracy) ? accuracy : null, updated_at: new Date() } }, { new: true });
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.location_refined", actor_role: "citizen", data: { lat, lng, location_source: incident.location_source, location_accuracy: incident.location_accuracy } });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/acknowledge", authMiddleware, requireRoles("dispatcher"), async (req, res) => {
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, agency_id: req.user.agency_id, status: { $in: ["Pending", "Dispatched"] }, acknowledged_at: null }, { $set: { status: "Acknowledged", acknowledged_at: new Date(), acknowledged_by: req.user._id, updated_at: new Date() } }, { new: true });
  if (!incident) return res.status(409).json({ error: "Incident is unavailable or already acknowledged" });
  await cancelEscalations(incident._id);
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.acknowledged", actor_id: req.user._id, actor_role: "dispatcher" });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.patch("/:id/progress", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const progress = String(req.body?.progress || "");
  if (!["accepted", "en_route", "on_scene", "cannot_reach"].includes(progress)) return res.status(400).json({ error: "Invalid progress value" });
  const incident = await Incident.findOne({ _id: req.params.id, assigned_volunteer_id: req.user._id });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  incident.volunteer_progress = progress;
  if (progress === "en_route") { incident.status = "En route"; incident.en_route_at = new Date(); }
  if (progress === "on_scene") incident.status = "On scene";
  incident.updated_at = new Date();
  await incident.save();
  await IncidentEvent.create({ incident_id: incident._id, type: `volunteer.${progress}`, actor_id: req.user._id, actor_role: "volunteer" });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return res.json({ incident });
});

router.post("/:id/volunteer-decline", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, assigned_volunteer_id: req.user._id }, { $set: { assigned_volunteer_id: null, assigned_volunteer_name: null, assigned_at: null, volunteer_accepted_at: null, en_route_at: null, volunteer_progress: null, status: "Pending", updated_at: new Date() }, $addToSet: { responder_declined_ids: req.user._id }, $pull: { volunteer_steps_fired: { $in: [4, 5, 6] } } }, { new: true });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  await IncidentEvent.create({ incident_id: incident._id, type: "volunteer.declined", actor_id: req.user._id, actor_role: "volunteer", data: { reason: req.body?.reason || null } });
  return res.json({ incident });
});

router.post("/:id/responder-location", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  const lat = Number(req.body?.lat); const lng = Number(req.body?.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return res.status(400).json({ error: "Valid lat and lng are required" });
  const incident = await Incident.findOneAndUpdate({ _id: req.params.id, assigned_volunteer_id: req.user._id }, { $set: { responder_lat: lat, responder_lng: lng, responder_location_updated_at: new Date() } }, { new: true });
  if (!incident) return res.status(404).json({ error: "Assigned incident not found" });
  await IncidentEvent.create({ incident_id: incident._id, type: "volunteer.location_updated", actor_id: req.user._id, actor_role: "volunteer", data: { lat, lng } });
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

      const targetIncident = await Incident.findById(id).select("type agency_id");
      if (!targetIncident) return res.status(404).json({ error: "Incident not found" });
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
        if (!volunteer.skills?.includes(requiredSkill)) {
          return res.status(403).json({ error: "Your approved skills do not match this incident" });
        }
      }

      // Atomic, conditional update: only succeeds if assigned_volunteer_id
      // is still null AND the incident is still Pending at the moment
      // MongoDB applies the write. If two volunteers race to accept the
      // same Pending incident, MongoDB serializes the writes per-document —
      // exactly one of these calls can match the filter and win; the other
      // gets null back and is told it's taken.
      const incident = await Incident.findOneAndUpdate(
        { _id: id, assigned_volunteer_id: null, status: "Pending" },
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
        if (existing.status !== "Pending") {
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

      if (
        incident.reporter_phone &&
        !incident.reporter_phone.toUpperCase().startsWith("USSD")
      ) {
        try {
          const smsMessage = `QuickReach: Good news! ${volunteer.name} is on the way to help with your ${incident.type} emergency. Stay calm, help is coming.`;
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
  Pending: ["Dispatched"],
  Dispatched: ["Resolved"],
  Resolved: [],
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

      const incident = await Incident.findByIdAndUpdate(
        id,
        { status, updated_at: new Date() },
        { new: true },
      );
      // ...rest unchanged

      if (!incident) {
        return res.status(404).json({ error: "Incident not found" });
      }

      await IncidentEvent.create({
        incident_id: incident._id,
        type: "incident.status_changed",
        actor_id: req.user._id,
        actor_role: "dispatcher",
        data: { status },
      });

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

      if (
        status === "Resolved" &&
        incident.reporter_phone &&
        !incident.reporter_phone.toUpperCase().startsWith("USSD")
      ) {
        try {
          const phone = incident.reporter_phone.replace(/[\s\-()]/g, "");
          const smsMessage = `QuickReach: Your ${incident.type} emergency has been resolved. We hope you are safe. Thank you for using QuickReach.`;
          await sendSMS(phone, smsMessage);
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
