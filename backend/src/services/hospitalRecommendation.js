const { Hospital, Facility, Agency } = require("../models");
const { haversineKm } = require("../utils/geo");
const findNearestHospital = async (lat, lng) => {
  const incidentLat = Number(lat);
  const incidentLng = Number(lng);

  if (!Number.isFinite(incidentLat) || !Number.isFinite(incidentLng)) {
    return null;
  }

  const healthAgencyIds = await Agency.find({ type: "health", status: "active" }).distinct("_id");
  const facilities = healthAgencyIds.length
    ? await Facility.find({ agency_id: { $in: healthAgencyIds } }).lean()
    : [];
  const locations = facilities.length ? facilities : await Hospital.find().lean();
  if (locations.length === 0) return null;

  let nearestHospital = null;
  let nearestDistanceKm = Infinity;

  for (const hospital of locations) {
    const hospitalLng = Number(hospital.lng ?? hospital.location?.coordinates?.[0]);
    const effectiveLat = Number(hospital.lat ?? hospital.location?.coordinates?.[1]);
    if (!Number.isFinite(effectiveLat) || !Number.isFinite(hospitalLng))
      continue;

    const distanceKm = haversineKm(
      incidentLat,
      incidentLng,
      effectiveLat,
      hospitalLng,
    );

    if (distanceKm < nearestDistanceKm) {
      nearestDistanceKm = distanceKm;
      nearestHospital = hospital;
    }
  }

  if (!nearestHospital) return null;

  return { hospital: nearestHospital, distanceKm: nearestDistanceKm };
};

const buildIncidentRecommendation = async (incident) => {
  const result = await findNearestHospital(incident?.lat, incident?.lng);

  if (!result) {
    return {
      hospital_name: "No facility available",
      facility_name: "No facility available",
      eta_minutes: null,
      capacity_confidence: 0,
      distance_km: null,
      available_beds: null,
      capacity: null,
      contact: null,
    };
  }

  const { hospital: nearestHospital, distanceKm: nearestDistanceKm } = result;

  const capacity = Number(
    nearestHospital.capacity ?? nearestHospital.max_capacity ?? 0,
  );
  const availableBeds = Number(
    nearestHospital.available_beds ?? nearestHospital.current_capacity ?? 0,
  );
  const availabilityRatio =
    capacity > 0 ? Math.max(0, Math.min(1, availableBeds / capacity)) : 0.5;
  const etaMinutes = Math.max(2, Math.round((nearestDistanceKm / 35) * 60));

  return {
    hospital_name: nearestHospital.name || "Nearest hospital",
    facility_name: nearestHospital.name || "Nearest facility",
    eta_minutes: etaMinutes,
    capacity_confidence: Number(availabilityRatio.toFixed(2)),
    distance_km: Number(nearestDistanceKm.toFixed(1)),
    available_beds: availableBeds,
    capacity,
    contact: nearestHospital.contact || null,
    hospital_id: nearestHospital._id || nearestHospital.id || null,
    facility_id: nearestHospital._id || nearestHospital.id || null,
    capacity_updated_at: nearestHospital.capacity_updated_at || nearestHospital.beds_updated_at || null,
    capacity_stale: Boolean(
      (nearestHospital.capacity_updated_at || nearestHospital.beds_updated_at) &&
      Date.now() - new Date(nearestHospital.capacity_updated_at || nearestHospital.beds_updated_at).getTime() > 12 * 60 * 60 * 1000,
    ),
  };
};

module.exports = { buildIncidentRecommendation, findNearestHospital };
