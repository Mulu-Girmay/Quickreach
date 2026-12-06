const express = require("express");
const { Volunteer, Incident, Agency, AuditLog } = require("../models");
const { authMiddleware } = require("../lib/auth");
const { requireRoles } = require("../middleware/roles");
const { normalizeIncidentMessageRole, normalizeRole } = require("../utils/normalize");
const { emitToTeam } = require("../sockets/io");

const router = express.Router();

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
