const express = require("express");
const { Volunteer, Incident, IncidentEvent, Agency, AuditLog, VolunteerHelpRequest } = require("../models");
const { authMiddleware } = require("../lib/auth");
const { requireRoles } = require("../middleware/roles");
const { normalizeIncidentMessageRole, normalizeRole } = require("../utils/normalize");
const { emitToTeam } = require("../sockets/io");
const { emitPushToDispatchers } = require("../services/pushFanout");

const router = express.Router();

router.get("/help-requests", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  const filter = { status: "open" };
  if (normalizeRole(req.user.role) === "dispatcher") {
    if (!req.user.agency_id) return res.status(403).json({ error: "Dispatcher account is not assigned to an agency" });
    filter.agency_id = req.user.agency_id;
  }
  try {
    const requests = await VolunteerHelpRequest.find(filter).sort({ createdAt: -1 }).limit(50).lean();
    return res.json({ requests: requests.map((request) => ({ ...request, request_id: String(request._id), volunteer_id: String(request.volunteer_id), agency_id: request.agency_id ? String(request.agency_id) : null })) });
  } catch (err) {
    console.error("Fetch volunteer help requests failed:", err);
    return res.status(500).json({ error: "Could not fetch volunteer help requests" });
  }
});

router.patch("/help-requests/:id", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  const status = String(req.body?.status || "");
  if (!["acknowledged", "resolved"].includes(status)) return res.status(400).json({ error: "status must be acknowledged or resolved" });
  try {
    const request = await VolunteerHelpRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ error: "Help request not found" });
    if (normalizeRole(req.user.role) === "dispatcher" && String(req.user.agency_id || "") !== String(request.agency_id || "")) {
      return res.status(403).json({ error: "This dispatcher can only manage their agency's help requests" });
    }
    const before = request.toObject();
    request.status = status;
    if (status === "acknowledged") {
      request.acknowledged_by = req.user._id;
      request.acknowledged_at = new Date();
    }
    if (status === "resolved") request.resolved_at = new Date();
    await request.save();
    await AuditLog.create({ actor_id: req.user._id, action: `volunteer.help_${status}`, target_type: "VolunteerHelpRequest", target_id: String(request._id), before: { status: before.status }, after: { status, volunteer_id: String(request.volunteer_id) } });
    return res.json({ request });
  } catch (error) {
    console.error("Update volunteer help request failed:", error);
    return res.status(500).json({ error: "Could not update volunteer help request" });
  }
});

const getAgencyAndSkill = async (user) => {
  if (normalizeRole(user.role) !== "dispatcher") return null;
  const agency = await Agency.findById(user.agency_id).select("type");
  if (!agency) return false;
  const skill = agency.type === "health" ? "health" : agency.type === "fire" ? "fire_safety" : null;
  return { agency, skill };
};

const scopeVolunteerQuery = async (req, res, query) => {
  const scope = await getAgencyAndSkill(req.user);
  if (scope === false) {
    res.status(403).json({ error: "Dispatcher account is not assigned to a valid agency" });
    return false;
  }
  if (scope) {
    if (!scope.skill) {
      query._id = { $in: [] };
      return true;
    }
    query.skills = scope.skill;
    query.agency_id = req.user.agency_id;
  }
  return true;
};

router.get("/", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const { status, online } = req.query;
    const query = { role: "volunteer" };
    if (!await scopeVolunteerQuery(req, res, query)) return;
    if (status && status !== "all") query.approval_status = status;
    if (online !== undefined && online !== "all") query.is_online = online === "true";

    const volunteers = await Volunteer.find(query)
      .select("-password -push_subscriptions")
      .sort({ is_online: -1, created_at: -1 })
      .lean();
    const volunteerIds = volunteers.map((user) => user._id);
    const activeIncidents = await Incident.find({
      assigned_volunteer_id: { $in: volunteerIds },
      status: { $nin: ["Resolved", "Cancelled", "False alarm"] },
    }).select("_id type status lat lng reporter_phone created_at assigned_volunteer_id agency_id").lean();
    const activeByVolunteer = new Map(activeIncidents.map((incident) => [
      String(incident.assigned_volunteer_id), incident,
    ]));
    return res.json({ volunteers: volunteers.map((user) => ({
      ...user,
      active_incident: activeByVolunteer.get(String(user._id)) || null,
    })) });
  } catch (err) {
    console.error("Fetch volunteers error:", err);
    return res.status(500).json({ error: "Failed to fetch volunteers" });
  }
});

router.get("/online", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const query = { role: "volunteer", is_online: true, email_verified: true, approval_status: "approved" };
    if (!await scopeVolunteerQuery(req, res, query)) return;
    const volunteers = await Volunteer.find(query).select("-password -push_subscriptions");
    return res.json({ volunteers });
  } catch (err) {
    console.error("Fetch online volunteers error:", err);
    return res.status(500).json({ error: "Failed to fetch volunteers" });
  }
});

router.get("/pending", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const query = { role: "volunteer", approval_status: "pending", email_verified: true };
    if (!await scopeVolunteerQuery(req, res, query)) return;
    const pending = await Volunteer.find(query)
      .select("-password -push_subscriptions")
      .sort({ created_at: -1 });
    return res.json({ volunteers: pending });
  } catch (err) {
    console.error("Fetch pending volunteers error:", err);
    return res.status(500).json({ error: "Failed to fetch pending volunteers" });
  }
});

router.patch("/:id/approval", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const { approval_status: approvalStatus } = req.body || {};
    if (!["approved", "rejected"].includes(approvalStatus)) {
      return res.status(400).json({ error: 'approval_status must be "approved" or "rejected"' });
    }
    const volunteer = await Volunteer.findOne({ _id: req.params.id, role: "volunteer" });
    if (!volunteer) return res.status(404).json({ error: "Volunteer not found" });
    if (!volunteer.email_verified) return res.status(403).json({ error: "Unverified volunteers cannot enter the approval queue" });

    const scope = await getAgencyAndSkill(req.user);
    if (scope === false) return res.status(403).json({ error: "Dispatcher account is not assigned to a valid agency" });
    let skill = req.body?.skill || scope?.skill || volunteer.skills[0];
    if (scope && (!scope.skill || !volunteer.skills.includes(scope.skill))) {
      return res.status(403).json({ error: "This volunteer does not have a skill approved by your agency" });
    }
    if (approvalStatus === "approved" && !volunteer.skills.includes(skill)) {
      return res.status(400).json({ error: "Choose one of the volunteer's registered skills" });
    }

    if (approvalStatus === "approved") {
      if (!volunteer.approved_skills.includes(skill)) volunteer.approved_skills.push(skill);
      volunteer.approval_status = "approved";
      if (scope) volunteer.agency_id = req.user.agency_id;
    } else {
      volunteer.approved_skills = volunteer.approved_skills.filter((item) => item !== skill);
      volunteer.approval_status = volunteer.approved_skills.length ? "approved" : "rejected";
      if (!volunteer.approved_skills.length) {
        volunteer.is_online = false;
        volunteer.lat = null;
        volunteer.lng = null;
      }
    }
    await volunteer.save();
    await AuditLog.create({
      actor_id: req.user._id,
      action: `volunteer.${approvalStatus}`,
      target_type: "User",
      target_id: String(volunteer._id),
      after: { approval_status: volunteer.approval_status, skill, agency_id: volunteer.agency_id },
    });
    const safeVolunteer = await Volunteer.findById(volunteer._id).select("-password -push_subscriptions");
    emitToTeam("volunteer-updated", safeVolunteer);
    return res.json({ volunteer: safeVolunteer });
  } catch (err) {
    console.error("Update volunteer approval error:", err);
    return res.status(500).json({ error: "Failed to update approval status" });
  }
});

router.get("/me", authMiddleware, requireRoles("volunteer", "dispatcher", "super_admin"), async (req, res) => {
  const volunteer = await Volunteer.findById(req.user._id).select("-password -push_subscriptions");
  return res.json({ volunteer });
});

router.get("/me/history", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  try {
    const userId = req.user._id;
    const [assigned, actedEvents] = await Promise.all([
      Incident.find({ assigned_volunteer_id: userId }).select("_id").lean(),
      IncidentEvent.find({ actor_id: userId, $or: [{ type: { $regex: /^volunteer\./ } }, { type: "incident.accepted" }] }).select("incident_id type at").sort({ at: -1 }).limit(500).lean(),
    ]);
    const incidentIds = [...new Set([...assigned.map((incident) => String(incident._id)), ...actedEvents.map((event) => String(event.incident_id))])];
    if (!incidentIds.length) return res.json({ metrics: { total: 0, completed: 0, active: 0, average_accept_minutes: 0 }, incidents: [] });
    const incidents = await Incident.find({ _id: { $in: incidentIds } })
      .select("type status created_at updated_at outcome outcome_note assigned_volunteer_id agency_id")
      .sort({ created_at: -1 })
      .limit(100)
      .lean();
    const acceptedAtByIncident = new Map();
    for (const event of actedEvents) {
      if (["volunteer.accepted", "incident.accepted"].includes(event.type) && !acceptedAtByIncident.has(String(event.incident_id))) {
        acceptedAtByIncident.set(String(event.incident_id), new Date(event.at).getTime());
      }
    }
    const acceptedDurations = incidents.map((incident) => acceptedAtByIncident.get(String(incident._id)) - new Date(incident.created_at).getTime()).filter((duration) => Number.isFinite(duration) && duration >= 0);
    const completed = incidents.filter((incident) => incident.status === "Resolved").length;
    return res.json({
      metrics: {
        total: incidents.length,
        completed,
        active: incidents.filter((incident) => !["Resolved", "Cancelled", "False alarm"].includes(incident.status)).length,
        average_accept_minutes: acceptedDurations.length ? Number((acceptedDurations.reduce((sum, value) => sum + value, 0) / acceptedDurations.length / 60000).toFixed(1)) : 0,
      },
      incidents: incidents.map((incident) => ({ ...incident, _id: String(incident._id) })),
    });
  } catch (err) {
    console.error("Fetch volunteer history failed:", err);
    return res.status(500).json({ error: "Could not fetch response history" });
  }
});

router.post("/me/help", authMiddleware, requireRoles("volunteer"), async (req, res) => {
  try {
    const volunteer = await Volunteer.findById(req.user._id).select("name agency_id is_online approval_status lat lng");
    if (!volunteer || !volunteer.is_online || volunteer.approval_status !== "approved") {
      return res.status(409).json({ error: "Go online as an approved volunteer before requesting help" });
    }
    const lat = Number(req.body?.lat ?? volunteer.lat);
    const lng = Number(req.body?.lng ?? volunteer.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return res.status(400).json({ error: "A current location is required to request help" });
    }
    const request = {
      volunteer_id: String(volunteer._id),
      volunteer_name: volunteer.name,
      agency_id: volunteer.agency_id ? String(volunteer.agency_id) : null,
      lat,
      lng,
      created_at: new Date(),
      message: String(req.body?.message || "Volunteer requested assistance").slice(0, 300),
    };
    const savedRequest = await VolunteerHelpRequest.create({
      volunteer_id: volunteer._id,
      agency_id: volunteer.agency_id,
      volunteer_name: volunteer.name,
      lat,
      lng,
      message: request.message,
    });
    request.request_id = String(savedRequest._id);
    await AuditLog.create({ actor_id: volunteer._id, action: "volunteer.help_requested", target_type: "Volunteer", target_id: String(volunteer._id), after: request });
    emitToTeam("volunteer-help-requested", request);
    await emitPushToDispatchers(volunteer.agency_id, {
      title: "Volunteer needs help",
      body: `${volunteer.name} requested assistance. Open the dispatcher dashboard to view their location.`,
      url: "/dispatcher",
      tag: `volunteer-help-${volunteer._id}`,
      data: { type: "volunteer-help-requested", ...request },
    });
    return res.status(202).json({ accepted: true, request });
  } catch (err) {
    console.error("Volunteer help request failed:", err);
    return res.status(500).json({ error: "Could not send help request" });
  }
});

router.patch("/me/status", authMiddleware, requireRoles("volunteer", "dispatcher"), async (req, res) => {
  try {
    const { is_online: isOnline, lat, lng } = req.body || {};
    if (typeof isOnline !== "boolean") return res.status(400).json({ error: "is_online must be a boolean" });
    if (isOnline && (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng)))) {
      return res.status(400).json({ error: "A valid location is required to go online" });
    }
    const role = normalizeIncidentMessageRole(req.user.role);
    if (role === "volunteer" && isOnline) {
      if (!req.user.email_verified) return res.status(403).json({ error: "Please verify your email before going online" });
      if (req.user.approval_status !== "approved" || !req.user.approved_skills?.length) {
        return res.status(403).json({ error: "Volunteer approval is required before going online" });
      }
    }
    const update = {
      is_online: isOnline,
      last_active: new Date(),
      lat: isOnline ? Number(lat) : null,
      lng: isOnline ? Number(lng) : null,
    };
    const volunteer = await Volunteer.findByIdAndUpdate(req.user._id, update, { new: true })
      .select("-password -push_subscriptions");
    emitToTeam("volunteer-updated", volunteer);
    return res.json(volunteer);
  } catch (err) {
    console.error("Update volunteer status error:", err);
    return res.status(500).json({ error: "Failed to update status" });
  }
});

module.exports = router;
