const express = require("express");
const { Agency, Facility, AuditLog, Incident, User } = require("../../models");
const { authMiddleware } = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { normalizeRole } = require("../../utils/normalize");
const { getCapacityFreshness } = require("../../utils/capacityFreshness");

const router = express.Router();
const canManageAgency = (req, res, agencyId) => {
  if (normalizeRole(req.user?.role) === "super_admin") return true;
  if (String(req.user?.agency_id || "") === String(agencyId)) return true;
  res.status(403).json({ error: "This dispatcher can only manage their own agency" });
  return false;
};

const audit = (actor, action, targetType, targetId, before, after) =>
  AuditLog.create({ actor_id: actor._id, action, target_type: targetType, target_id: String(targetId), before, after });

// Applicants can choose an active agency before they have an account.
router.get("/public-options", async (_req, res) => {
  const agencies = await Agency.find({ status: "active", type: { $in: ["health", "fire"] } }).select("name type").sort({ name: 1 }).lean();
  return res.json({ agencies });
});

// Public citizen alert page loads active agencies and coverage areas from MongoDB.
router.get("/public-areas", async (_req, res) => {
  const agencies = await Agency.find({ status: "active" })
    .select("name type coverage.sub_cities coverage.center")
    .sort({ name: 1 })
    .lean();
  const areaMap = new Map();
  for (const agency of agencies) {
    const centerLat = Number(agency.coverage?.center?.lat);
    const centerLng = Number(agency.coverage?.center?.lng);
    const hasCenter = Number.isFinite(centerLat) && Number.isFinite(centerLng);
    for (const rawSubCity of agency.coverage?.sub_cities || []) {
      const name = String(rawSubCity || "").trim();
      if (!name || areaMap.has(name)) continue;
      areaMap.set(name, {
        value: name,
        ...(hasCenter ? { lat: centerLat, lng: centerLng } : {}),
      });
    }
  }
  const areas = [...areaMap.values()].sort((a, b) => a.value.localeCompare(b.value));
  return res.json({
    areas,
    agencies: agencies.map(({ _id, name, type, coverage }) => ({
      _id,
      name,
      type,
      sub_cities: coverage?.sub_cities || [],
    })),
  });
});

router.get("/", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  const query = normalizeRole(req.user.role) === "super_admin"
    ? {}
    : { _id: req.user.agency_id };
  const agencies = await Agency.find(query).sort({ name: 1 }).lean();
  return res.json({ agencies });
});

router.post("/", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  try {
    const { name, type, contact_phone, contact_email, coverage, verification_ref, is_call_taker } = req.body || {};
    if (!name || !["health", "fire", "police", "other"].includes(type)) {
      return res.status(400).json({ error: "name and a valid agency type are required" });
    }
    const agency = await Agency.create({
      name,
      type,
      contact_phone,
      contact_email,
      coverage,
      verification_ref,
      is_call_taker: Boolean(is_call_taker),
      status: "pending_verification",
      created_by: req.user._id,
    });
    await audit(req.user, "agency.created", "Agency", agency._id, null, agency.toObject());
    return res.status(201).json({ agency });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Unable to create agency" });
  }
});

router.get("/:agencyId/facilities", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  if (!canManageAgency(req, res, req.params.agencyId)) return;
  const facilities = await Facility.find({ agency_id: req.params.agencyId }).sort({ name: 1 }).lean();
  return res.json({ facilities: facilities.map((facility) => ({
    ...facility,
    ...getCapacityFreshness(facility.capacity_updated_at),
  })) });
});

router.post("/:agencyId/facilities", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  if (!canManageAgency(req, res, req.params.agencyId)) return;
  try {
    const agency = await Agency.findById(req.params.agencyId);
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const { name, lat, lng, location, contact, capacity, available_beds } = req.body || {};
    if (!name) return res.status(400).json({ error: "Facility name is required" });
    const facilityLat = lat === undefined ? Number(location?.coordinates?.[1]) : Number(lat);
    const facilityLng = lng === undefined ? Number(location?.coordinates?.[0]) : Number(lng);
    if (!Number.isFinite(facilityLat) || facilityLat < -90 || facilityLat > 90 || !Number.isFinite(facilityLng) || facilityLng < -180 || facilityLng > 180) {
      return res.status(400).json({ error: "Valid facility latitude and longitude are required" });
    }
    const numericCapacity = capacity === undefined ? undefined : Number(capacity);
    const numericBeds = available_beds === undefined ? undefined : Number(available_beds);
    if ((numericCapacity !== undefined && (!Number.isFinite(numericCapacity) || numericCapacity < 0)) ||
        (numericBeds !== undefined && (!Number.isFinite(numericBeds) || numericBeds < 0)) ||
        (numericCapacity !== undefined && numericBeds !== undefined && numericBeds > numericCapacity)) {
      return res.status(400).json({ error: "Capacity and available beds must be non-negative, with available beds no greater than capacity" });
    }
    const facility = await Facility.create({
      agency_id: agency._id,
      name,
      lat: facilityLat,
      lng: facilityLng,
      location,
      contact,
      capacity: numericCapacity,
      available_beds: numericBeds,
      capacity_updated_at: available_beds === undefined ? null : new Date(),
    });
    await audit(req.user, "facility.created", "Facility", facility._id, null, facility.toObject());
    return res.status(201).json({ facility });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Unable to create facility" });
  }
});

router.patch("/facilities/:facilityId", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const facility = await Facility.findById(req.params.facilityId);
    if (!facility) return res.status(404).json({ error: "Facility not found" });
    if (!canManageAgency(req, res, facility.agency_id)) return;
    const before = facility.toObject();
    const nextCapacity = req.body?.capacity === undefined ? facility.capacity : Number(req.body.capacity);
    const nextBeds = req.body?.available_beds === undefined ? facility.available_beds : Number(req.body.available_beds);
    const nextLat = req.body?.lat === undefined ? facility.lat : Number(req.body.lat);
    const nextLng = req.body?.lng === undefined ? facility.lng : Number(req.body.lng);
    if ((nextCapacity != null && (!Number.isFinite(nextCapacity) || nextCapacity < 0)) ||
        (nextBeds != null && (!Number.isFinite(nextBeds) || nextBeds < 0)) ||
        (nextCapacity != null && nextBeds != null && nextBeds > nextCapacity)) {
      return res.status(400).json({ error: "Capacity and available beds must be non-negative, with available beds no greater than capacity" });
    }
    if (!Number.isFinite(nextLat) || nextLat < -90 || nextLat > 90 || !Number.isFinite(nextLng) || nextLng < -180 || nextLng > 180) {
      return res.status(400).json({ error: "Facility latitude and longitude must be valid coordinates" });
    }
    const allowed = ["name", "contact", "capacity", "available_beds", "lat", "lng", "location"];
    for (const field of allowed) {
      if (req.body?.[field] !== undefined) facility[field] = req.body[field];
    }
    if (req.body?.capacity !== undefined) facility.capacity = Number(req.body.capacity);
    if (req.body?.available_beds !== undefined) {
      facility.available_beds = Number(req.body.available_beds);
      facility.capacity_updated_at = new Date();
    }
    if (req.body?.lat !== undefined) facility.lat = nextLat;
    if (req.body?.lng !== undefined) facility.lng = nextLng;
    await facility.save();
    await audit(req.user, "facility.updated", "Facility", facility._id, before, facility.toObject());
    return res.json({ facility: { ...facility.toObject(), ...getCapacityFreshness(facility.capacity_updated_at) } });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Unable to update facility" });
  }
});

router.patch("/:agencyId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  try {
    const agency = await Agency.findById(req.params.agencyId);
    if (!agency) return res.status(404).json({ error: "Agency not found" });
    const before = agency.toObject();
    const reason = String(req.body?.reason || "").trim();
    if (req.body?.status === "suspended" && !reason) {
      return res.status(400).json({ error: "A reason is required to suspend an agency" });
    }
    const allowed = ["name", "type", "contact_phone", "contact_email", "coverage", "verification_ref", "is_call_taker"];
    for (const field of allowed) if (req.body?.[field] !== undefined) agency[field] = req.body[field];
    if (req.body?.status !== undefined) {
      if (!["pending_verification", "active", "suspended"].includes(req.body.status)) {
        return res.status(400).json({ error: "Invalid agency status" });
      }
      agency.status = req.body.status;
    }
    await agency.save();
    await audit(req.user, req.body?.status === "suspended" ? "agency.suspended" : "agency.updated", "Agency", agency._id, before, { ...agency.toObject(), ...(reason ? { change_reason: reason } : {}) });
    return res.json({ agency });
  } catch (err) {
    return res.status(400).json({ error: err.message || "Unable to update agency" });
  }
});

router.delete("/:agencyId", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const reason = String(req.body?.reason || "").trim();
  if (!reason) return res.status(400).json({ error: "An audit reason is required to delete an agency" });
  const agency = await Agency.findById(req.params.agencyId);
  if (!agency) return res.status(404).json({ error: "Agency not found" });
  const [facilityCount, incidentCount, staffCount] = await Promise.all([
    Facility.countDocuments({ agency_id: agency._id }),
    Incident.countDocuments({ agency_id: agency._id }),
    User.countDocuments({ agency_id: agency._id }),
  ]);
  // Agencies referenced by incident history cannot be safely removed. Keep the
  // history intact and require the admin to resolve references first.
  if (facilityCount || staffCount || incidentCount) {
    return res.status(409).json({ error: "Agency has linked facilities, incidents, or staff", links: { facilities: facilityCount, incidents: incidentCount, staff: staffCount } });
  }
  await Agency.deleteOne({ _id: agency._id });
  await audit(req.user, "agency.deleted", "Agency", agency._id, agency.toObject(), { reason });
  return res.json({ deleted: true, agency_id: String(agency._id) });
});

module.exports = router;
