const express = require("express");
const { User, Agency, AuditLog, Settings, AbuseIdentity, Incident } = require("../../models");
const defaults = require("../../config/defaults");
const { authMiddleware } = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { inviteDispatcher, resendDispatcherInvite } = require("../accounts/service");
const { revokeAllUserRefreshTokens } = require("../../lib/auth");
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

router.post("/dispatchers/:userId/resend-invite", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role !== "dispatcher") return res.status(404).json({ error: "Dispatcher account not found" });
  try {
    const sent = await resendDispatcherInvite(user);
    if (!sent) return res.status(409).json({ error: "This account is not awaiting invitation" });
    await AuditLog.create({ actor_id: req.user._id, action: "dispatcher.invite_resent", target_type: "User", target_id: String(user._id), after: { email: user.email, agency_id: user.agency_id } });
    return res.json({ sent: true });
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.status ? err.message : "Invitation could not be resent" });
  }
});

router.patch("/dispatchers/:userId/status", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role !== "dispatcher") return res.status(404).json({ error: "Dispatcher account not found" });
  const active = req.body?.active;
  if (typeof active !== "boolean") return res.status(400).json({ error: "active must be a boolean" });
  const reason = String(req.body?.reason || "").trim();
  if (!reason) return res.status(400).json({ error: "An audit reason is required" });
  const before = { status: user.status, is_active: user.is_active };
  user.is_active = active;
  user.status = active ? (user.email_verified ? "active" : "unverified") : "suspended";
  await user.save();
  if (!active) await revokeAllUserRefreshTokens(user._id);
  await AuditLog.create({ actor_id: req.user._id, action: active ? "dispatcher.activated" : "dispatcher.deactivated", target_type: "User", target_id: String(user._id), before, after: { status: user.status, is_active: user.is_active, reason } });
  return res.json({ user: { _id: user._id, status: user.status, is_active: user.is_active } });
});

router.patch("/dispatchers/:userId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const user = await User.findById(req.params.userId);
  if (!user || user.role !== "dispatcher") return res.status(404).json({ error: "Dispatcher account not found" });
  const reason = String(req.body?.reason || "").trim();
  if (!reason) return res.status(400).json({ error: "An audit reason is required" });
  const before = { name: user.name, agency_id: user.agency_id };
  const name = req.body?.name === undefined ? user.name : String(req.body.name).trim();
  const agencyId = req.body?.agency_id === undefined ? user.agency_id : req.body.agency_id;
  if (!name) return res.status(400).json({ error: "A name is required" });
  const agency = await Agency.findById(agencyId);
  if (!agency) return res.status(400).json({ error: "A valid agency is required" });
  user.name = name;
  user.agency_id = agency._id;
  await user.save();
  await AuditLog.create({ actor_id: req.user._id, action: "dispatcher.updated", target_type: "User", target_id: String(user._id), before, after: { name: user.name, agency_id: user.agency_id, reason } });
  return res.json({ user: { _id: user._id, name: user.name, email: user.email, role: user.role, agency_id: user.agency_id, status: user.status } });
});

router.delete("/dispatchers/:userId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const reason = String(req.body?.reason || "").trim();
  if (!reason) return res.status(400).json({ error: "An audit reason is required" });
  const user = await User.findById(req.params.userId);
  if (!user || user.role !== "dispatcher") return res.status(404).json({ error: "Dispatcher account not found" });
  const { Incident } = require("../../models");
  const references = await Incident.countDocuments({ $or: [{ acknowledged_by: user._id }, { assigned_volunteer_id: user._id }] });
  if (references) return res.status(409).json({ error: "This dispatcher is referenced by incident history and cannot be deleted" });
  await AuditLog.create({ actor_id: req.user._id, action: "dispatcher.deleted", target_type: "User", target_id: String(user._id), before: { name: user.name, email: user.email, agency_id: user.agency_id }, after: { deleted: true, reason } });
  await user.deleteOne();
  return res.json({ deleted: true, user_id: String(user._id) });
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
  const identities = await AbuseIdentity.find({ $or: [
    { needs_review: true },
    { "restriction.until": { $gt: new Date() } },
  ] }).select("phone_last4 phone_verified strikes restriction verification_required_until form_restricted_until needs_review review_reason createdAt updatedAt").sort({ needs_review: -1, updatedAt: -1 }).lean();
  return res.json({ restrictions: users, abuse_identities: identities });
});

router.get("/review", authMiddleware, requireRoles("super_admin"), async (_req, res) => {
  const identities = await AbuseIdentity.find({ needs_review: true })
    .select("phone_hash phone_last4 phone_verified strikes restriction verification_required_until form_restricted_until review_reason createdAt updatedAt")
    .sort({ updatedAt: -1 }).lean();
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const review = await Promise.all(identities.map(async (identity) => {
    const identityQuery = { $or: [{ reporter_phone_hash: identity.phone_hash }, { reporter_phone_hashes: identity.phone_hash }] };
    const recentCount = await Incident.countDocuments({ ...identityQuery, abuse_needs_review: true, created_at: { $gte: since } });
    const recentIncidents = await Incident.find({ ...identityQuery, abuse_needs_review: true })
      .select("_id type status triage_score abuse_flags abuse_counts created_at")
      .sort({ created_at: -1 }).limit(20).lean();
    const { phone_hash: _phoneHash, ...safeIdentity } = identity;
    return { ...safeIdentity, recent_flagged_incident_count: recentCount, recent_incidents: recentIncidents };
  }));
  return res.json({ review });
});

router.patch("/review/:identityId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const identity = await AbuseIdentity.findById(req.params.identityId);
  if (!identity) return res.status(404).json({ error: "Review identity not found" });
  const before = { needs_review: identity.needs_review, restriction: identity.restriction, verification_required_until: identity.verification_required_until, form_restricted_until: identity.form_restricted_until };
  const action = req.body?.action;
  const reviewReason = String(req.body?.reason || "").trim();
  if (action === "lift_restrictions" && !reviewReason) return res.status(400).json({ error: "An audit reason is required to lift restrictions" });
  if (action === "dismiss") {
    identity.needs_review = false;
    identity.review_reason = null;
  } else if (action === "lift_restrictions") {
    identity.needs_review = false;
    identity.review_reason = null;
    identity.restriction = null;
    identity.verification_required_until = null;
    identity.form_restricted_until = null;
  } else if (action === "restrict") {
    const reason = String(req.body?.reason || "").trim();
    const hours = Number(req.body?.hours);
    if (!reason || !Number.isFinite(hours) || hours <= 0 || hours > 24 * 30) return res.status(400).json({ error: "A reason and restriction duration from 1 hour to 30 days are required" });
    const until = new Date(Date.now() + hours * 3600000);
    identity.restriction = { level: "form_limited", reason, until };
    identity.form_restricted_until = until;
    identity.needs_review = true;
    identity.review_reason = reason;
  } else {
    return res.status(400).json({ error: "action must be dismiss, lift_restrictions, or restrict" });
  }
  identity.reviewed_at = new Date();
  identity.reviewed_by = req.user._id;
  await identity.save();
  const users = await User.find({ _id: { $in: identity.user_ids || [] } });
  for (const user of users) {
    if (action === "lift_restrictions") {
      user.restriction = null;
      user.verification_required_until = null;
      user.needs_review = false;
    } else if (action === "dismiss") {
      user.needs_review = false;
    } else {
      user.restriction = identity.restriction;
      user.needs_review = true;
    }
    await user.save();
  }
  if (action === "lift_restrictions") {
    const { clearFormLimit } = require("../abuse/counters");
    await clearFormLimit(identity.phone_hash);
  }
  await AuditLog.create({ actor_id: req.user._id, action: `abuse.review.${action}`, target_type: "AbuseIdentity", target_id: String(identity._id), before, after: { needs_review: identity.needs_review, restriction: identity.restriction, review_reason: identity.review_reason, ...(reviewReason ? { audit_reason: reviewReason } : {}) } });
  return res.json({ identity: { _id: identity._id, phone_last4: identity.phone_last4, needs_review: identity.needs_review, restriction: identity.restriction, reviewed_at: identity.reviewed_at } });
});

router.patch("/restrictions/:userId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const target = await User.findById(req.params.userId);
  if (!target) return res.status(404).json({ error: "User not found" });
  const before = target.restriction || null;
  const auditReason = String(req.body?.reason || "").trim();
  if (req.body?.lift && !auditReason) return res.status(400).json({ error: "An audit reason is required to lift a restriction" });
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
  if (target.phone) {
    const { hashIdentity, normalizePhone } = require("../abuse/counters");
    const profile = await AbuseIdentity.findOne({ phone_hash: hashIdentity(normalizePhone(target.phone)) });
    if (profile) {
      profile.restriction = restriction;
      if (!restriction) {
        profile.form_restricted_until = null;
        const { clearFormLimit } = require("../abuse/counters");
        await clearFormLimit(profile.phone_hash);
      }
      await profile.save();
    }
  }
  await AuditLog.create({
    actor_id: req.user._id,
    action: restriction ? "restriction.applied" : "restriction.lifted",
    target_type: "User",
    target_id: String(target._id),
    before,
    after: restriction ? { ...restriction, audit_reason: auditReason } : { restriction: null, audit_reason: auditReason },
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

router.get("/audit", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
  const filter = {};
  if (req.query.action) filter.action = String(req.query.action).slice(0, 120);
  if (req.query.target_type) filter.target_type = String(req.query.target_type).slice(0, 80);
  const entries = await AuditLog.find(filter).sort({ at: -1 }).limit(limit).lean();
  const actorIds = [...new Set(entries.map((entry) => String(entry.actor_id || "")).filter(Boolean))];
  const actors = actorIds.length
    ? await User.find({ _id: { $in: actorIds } }).select("name email").lean()
    : [];
  const actorById = new Map(actors.map((actor) => [String(actor._id), { name: actor.name, email: actor.email }]));
  return res.json({ entries: entries.map((entry) => ({ ...entry, actor: actorById.get(String(entry.actor_id || "")) || null })) });
});

module.exports = router;
