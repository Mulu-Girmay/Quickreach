const express = require("express");
const { User, Agency, AuditLog, Settings } = require("../../models");
const defaults = require("../../config/defaults");
const { authMiddleware } = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { inviteDispatcher } = require("../accounts/service");
const { getSettings } = require("./coverage");

const router = express.Router();

router.post("/dispatchers", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  try {
    const { name, email, agency_id: agencyId } = req.body || {};
    if (!email || !agencyId) return res.status(400).json({ error: "email and agency_id are required" });
    const user = await inviteDispatcher({ name, email, agencyId, createdBy: req.user._id });
    await AuditLog.create({
      actor_id: req.user._id,
      action: "dispatcher.invited",
      target_type: "User",
      target_id: String(user._id),
      after: { email: user.email, agency_id: user.agency_id },
    });
    return res.status(201).json({ user: { _id: user._id, name: user.name, email: user.email, role: user.role, agency_id: user.agency_id, status: user.status } });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "Email is already registered" });
    return res.status(err.status || 503).json({ error: err.status ? err.message : "Dispatcher invitation could not be created" });
  }
});

router.get("/settings", authMiddleware, requireRoles("super_admin"), async (_req, res) => {
  return res.json({ settings: await getSettings() });
});

router.patch("/settings", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const requested = req.body?.settings;
  if (!requested || typeof requested !== "object" || Array.isArray(requested)) {
    return res.status(400).json({ error: "settings object is required" });
  }
  const allowed = Object.keys(defaults);
  if (Object.keys(requested).some((key) => !allowed.includes(key))) {
    return res.status(400).json({ error: "Unknown settings field" });
  }
  const before = await getSettings();
  const values = { ...before, ...requested };
  try {
    const setting = await Settings.findOneAndUpdate(
      { key: "global" },
      { $set: { values, updated_by: req.user._id } },
      { new: true, upsert: true, setDefaultsOnInsert: true },
    );
    await AuditLog.create({ actor_id: req.user._id, action: "settings.updated", target_type: "Settings", target_id: "global", before, after: values });
    return res.json({ settings: setting.values });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Unable to update settings" });
  }
});

router.get("/restrictions", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const query = { "restriction.level": { $exists: true, $ne: null } };
  const users = await User.find(query)
    .select("name email phone role restriction strikes created_at")
    .sort({ "restriction.until": 1 })
    .lean();
  return res.json({ restrictions: users });
});

router.patch("/restrictions/:userId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const target = await User.findById(req.params.userId);
  if (!target) return res.status(404).json({ error: "User not found" });
  const before = target.restriction || null;
  let restriction = null;
  if (!req.body?.lift) {
    const { level, until, reason } = req.body || {};
    if (!level || !reason || !until || Number.isNaN(new Date(until).getTime())) {
      return res.status(400).json({ error: "level, reason and a valid until date are required" });
    }
    restriction = { level, reason, until: new Date(until) };
  }
  target.restriction = restriction;
  await target.save();
  await AuditLog.create({
    actor_id: req.user._id,
    action: restriction ? "restriction.applied" : "restriction.lifted",
    target_type: "User",
    target_id: String(target._id),
    before,
    after: restriction,
  });
  return res.json({ user: { _id: target._id, restriction: target.restriction } });
});

router.get("/agencies/:agencyId/dispatchers", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const agency = await Agency.findById(req.params.agencyId);
  if (!agency) return res.status(404).json({ error: "Agency not found" });
  const dispatchers = await User.find({ agency_id: agency._id, role: "dispatcher" })
    .select("-password -push_subscriptions")
    .sort({ name: 1 });
  return res.json({ dispatchers });
});

module.exports = router;
