const express = require("express");
const mongoose = require("mongoose");
const { Incident, IncidentEvent, Facility, Hospital, Volunteer, Message, Agency } = require("../models");
const { authMiddleware } = require("../lib/auth");
const { requireRoles } = require("../middleware/roles");
const { normalizeRole, normalizeIncidentMessageRole } = require("../utils/normalize");
const { getCapacityFreshness } = require("../utils/capacityFreshness");

const router = express.Router();
const validDate = (value, endOfDay = false) => {
  if (!value) return null;
  const date = new Date(value);
  if (endOfDay && typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) date.setUTCHours(23, 59, 59, 999);
  return Number.isNaN(date.getTime()) ? false : date;
};

router.get("/overview", authMiddleware, requireRoles("dispatcher", "super_admin"), async (req, res) => {
  try {
    const role = normalizeRole(req.user.role);
    const filter = {};
    if (role === "dispatcher") {
      if (!req.user.agency_id) return res.status(403).json({ error: "Dispatcher account is not assigned to an agency" });
      filter.agency_id = req.user.agency_id;
    } else if (req.query.agency_id) {
      if (!mongoose.isValidObjectId(req.query.agency_id)) return res.status(400).json({ error: "agency_id is invalid" });
      filter.agency_id = req.query.agency_id;
    }

    const from = validDate(req.query.from);
    const to = validDate(req.query.to, true);
    if (from === false || to === false) return res.status(400).json({ error: "from and to must be valid dates" });
    if (from && to && from > to) return res.status(400).json({ error: "from must be before to" });
    if (from || to) {
      filter.created_at = {};
      if (from) filter.created_at.$gte = from;
      if (to) filter.created_at.$lte = to;
    }
    if (req.query.type) filter.type = String(req.query.type).trim();

    const [incidents, volunteers, facilities, legacyHospitals] = await Promise.all([
      Incident.find(filter).sort({ created_at: -1 }).lean(),
      Volunteer.find({ role: "volunteer", ...(filter.agency_id ? { agency_id: filter.agency_id } : {}) })
        .select("name is_online last_active created_at agency_id")
        .lean(),
      Facility.find(filter.agency_id ? { agency_id: filter.agency_id } : {}).sort({ name: 1 }).lean(),
      role === "super_admin" && !filter.agency_id ? Hospital.find().lean() : Promise.resolve([]),
    ]);
    const incidentIds = incidents.map(({ _id }) => _id);
    const [messages, events] = incidentIds.length
      ? await Promise.all([
        Message.find({ incident_id: { $in: incidentIds } }).lean(),
        IncidentEvent.find({ incident_id: { $in: incidentIds } }).select("incident_id type at data").lean(),
      ])
      : [[], []];

    const onlineVolunteers = volunteers.filter((volunteer) => volunteer.is_online);
    const resolvedIncidents = incidents.filter((incident) => incident.status === "Resolved").length;
    const dispatchedIncidents = incidents.filter((incident) => ["Dispatched", "En route", "On scene", "Resolved"].includes(incident.status)).length;
    const ackDurations = incidents
      .map((incident) => incident.acknowledged_at && new Date(incident.acknowledged_at) - new Date(incident.created_at))
      .filter((duration) => Number.isFinite(duration) && duration >= 0);
    const arrivalByIncident = new Map();
    for (const event of events) {
      if (event.type !== "volunteer.arrived") continue;
      const id = String(event.incident_id);
      const at = new Date(event.at).getTime();
      if (Number.isFinite(at) && !arrivalByIncident.has(id)) arrivalByIncident.set(id, at);
    }
    const arrivalDurations = incidents
      .map((incident) => arrivalByIncident.get(String(incident._id)) - new Date(incident.created_at).getTime())
      .filter((duration) => Number.isFinite(duration) && duration >= 0);
    const averageMinutes = (values) => values.length
      ? Number((values.reduce((sum, value) => sum + value, 0) / values.length / 60000).toFixed(1))
      : 0;

    const dayBuckets = new Map();
    const typeCounts = new Map();
    const zoneCounts = new Map();
    const agencyCounts = new Map();
    for (const incident of incidents) {
      const created = new Date(incident.created_at);
      if (!Number.isNaN(created.getTime())) {
        const day = created.toISOString().slice(0, 10);
        dayBuckets.set(day, (dayBuckets.get(day) || 0) + 1);
      }
      const type = incident.type || "Unknown";
      typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
      const lat = incident.lat == null ? NaN : Number(incident.lat);
      const lng = incident.lng == null ? NaN : Number(incident.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        const zone = `${lat.toFixed(1)}, ${lng.toFixed(1)}`;
        zoneCounts.set(zone, (zoneCounts.get(zone) || 0) + 1);
      }
      if (incident.agency_id) {
        const id = String(incident.agency_id);
        agencyCounts.set(id, (agencyCounts.get(id) || 0) + 1);
      }
    }

    const hospitalLoad = (facilities.length ? facilities : legacyHospitals).map((facility) => {
      const capacity = Number(facility.capacity || 0);
      const availableBeds = Number(facility.available_beds || 0);
      const loadPct = capacity > 0 ? Math.max(0, Math.min(100, ((capacity - availableBeds) / capacity) * 100)) : 0;
      const freshness = getCapacityFreshness(facility.capacity_updated_at || facility.beds_updated_at);
      return {
        facility_id: String(facility._id),
        agency_id: facility.agency_id ? String(facility.agency_id) : null,
        name: facility.name,
        load_pct: Math.round(loadPct),
        available_beds: availableBeds,
        capacity,
        ...freshness,
      };
    });
    const agencyIds = [...agencyCounts.keys()];
    const agencies = agencyIds.length ? await Agency.find({ _id: { $in: agencyIds } }).select("name type").lean() : [];
    const agencyNames = new Map(agencies.map((agency) => [String(agency._id), agency]));
    const incidentHotspots = [...zoneCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([zone, count]) => ({ zone, count }));

    const totalIncidents = incidents.length;
    const falseAlarms = incidents.filter((incident) => incident.status === "False alarm").length;
    const response = {
      filters: {
        agency_id: filter.agency_id ? String(filter.agency_id) : null,
        from: from?.toISOString() || null,
        to: to?.toISOString() || null,
        type: filter.type || null,
      },
      metrics: {
        total_incidents: totalIncidents,
        dispatch_success_pct: totalIncidents ? Math.round((resolvedIncidents / totalIncidents) * 100) : 0,
        false_alarm_rate_pct: totalIncidents ? Math.round((falseAlarms / totalIncidents) * 100) : 0,
        avg_response_min: averageMinutes(ackDurations),
        avg_arrival_min: averageMinutes(arrivalDurations),
        volunteer_response_pct: volunteers.length ? Math.round((onlineVolunteers.length / volunteers.length) * 100) : 0,
        collapse_rate_pct: totalIncidents ? Math.round(((totalIncidents - dispatchedIncidents) / totalIncidents) * 100) : 0,
        average_priority: totalIncidents
          ? Number((incidents.reduce((sum, incident) => sum + Number(incident.triage_score || 0), 0) / totalIncidents).toFixed(1))
          : 0,
      },
      incident_trends: [...dayBuckets.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-30)
        .map(([day, count]) => ({ day, incidents: count })),
      emergency_distribution: [...typeCounts.entries()].map(([name, value]) => ({ name, value, color: null })),
      incident_hotspots: incidentHotspots,
      hospital_load: hospitalLoad,
      operator_accountability: messages.reduce((counts, message) => {
        const senderRole = normalizeIncidentMessageRole(message.sender) || "unknown";
        counts[senderRole] = (counts[senderRole] || 0) + 1;
        return counts;
      }, {}),
      recent_messages: messages.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 10),
    };
    if (role === "super_admin") {
      response.agency_breakdown = [...agencyCounts.entries()].map(([agencyId, count]) => ({
        agency_id: agencyId,
        agency_name: agencyNames.get(agencyId)?.name || "Unknown agency",
        agency_type: agencyNames.get(agencyId)?.type || "other",
        incidents: count,
      })).sort((a, b) => b.incidents - a.incidents);
    }
    return res.json(response);
  } catch (err) {
    console.error("Analytics overview error:", err);
    return res.status(500).json({ error: "Failed to fetch analytics overview" });
  }
});

module.exports = router;
