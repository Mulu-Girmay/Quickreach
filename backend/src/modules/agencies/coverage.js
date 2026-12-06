const { Agency, Facility, Settings } = require("../../models");
const defaults = require("../../config/defaults");
const { haversineKm } = require("../../utils/geo");

const agencyTypeForIncident = (type) => {
  const normalized = String(type || "").trim().toLowerCase();
  if (["medical", "health", "ambulance"].includes(normalized)) return ["health"];
  if (["fire", "fire & rescue"].includes(normalized)) return ["fire"];
  if (["police", "crime", "threat", "crime or threat"].includes(normalized)) return ["police"];
  if (["accident", "road accident"].includes(normalized)) return ["health", "police"];
  if (["disaster"].includes(normalized)) return ["other", "health"];
  return [];
};

const pointInPolygon = (lat, lng, polygon) => {
  if (!Array.isArray(polygon) || polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [lngI, latI] = polygon[i];
    const [lngJ, latJ] = polygon[j];
    const crosses = (latI > lat) !== (latJ > lat) &&
      lng < ((lngJ - lngI) * (lat - latI)) / (latJ - latI) + lngI;
    if (crosses) inside = !inside;
  }
  return inside;
};

const agencyCoversPoint = (agency, lat, lng) => {
  const coverage = agency.coverage || {};
  if (pointInPolygon(lat, lng, coverage.polygon)) return true;
  const center = coverage.center || {};
  if (!Number.isFinite(Number(center.lat)) || !Number.isFinite(Number(center.lng))) return false;
  const radiusKm = Number(coverage.radius_km);
  return Number.isFinite(radiusKm) &&
    haversineKm(lat, lng, Number(center.lat), Number(center.lng)) <= radiusKm;
};

const getSettings = async () => {
  const record = await Settings.findOne({ key: "global" }).lean();
  return { ...defaults, ...(record?.values || {}) };
};

const nearestFacilityDistance = async (agencyId, lat, lng) => {
  const facilities = await Facility.find({ agency_id: agencyId }).select("lat lng location").lean();
  const distances = facilities.map((facility) => {
    const facilityLat = Number(facility.lat ?? facility.location?.coordinates?.[1]);
    const facilityLng = Number(facility.lng ?? facility.location?.coordinates?.[0]);
    if (!Number.isFinite(facilityLat) || !Number.isFinite(facilityLng)) return Infinity;
    return haversineKm(lat, lng, facilityLat, facilityLng);
  });
  return distances.length ? Math.min(...distances) : Infinity;
};

const routeToAgency = async (type, lat, lng, { exclude = [] } = {}) => {
  const normalized = String(type || "").trim().toLowerCase();
  const agencies = await Agency.find({ status: "active" }).lean();
  if (["unsure", "unknown", "not sure"].includes(normalized)) {
    const settings = await getSettings();
    const callTakerId = settings.call_taker_agency_id;
    const callTaker = agencies.find((agency) =>
      agency.is_call_taker || String(agency._id) === String(callTakerId),
    );
    return callTaker || null;
  }

  const allowedTypes = agencyTypeForIncident(type);
  if (!allowedTypes.length) return null;
  const excluded = new Set(exclude.filter(Boolean).map(String));
  const hasLocation = lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
  if (!hasLocation) {
    const callTaker = agencies.find((agency) => !excluded.has(String(agency._id)) && agency.is_call_taker);
    if (callTaker) return callTaker;
    return agencies.find((agency) => !excluded.has(String(agency._id)) && allowedTypes.includes(agency.type)) || null;
  }
  const covering = agencies.filter((agency) =>
    !excluded.has(String(agency._id)) && allowedTypes.includes(agency.type) && agencyCoversPoint(agency, lat, lng),
  );

  let best = null;
  let bestDistance = Infinity;
  for (const agency of covering) {
    const distance = await nearestFacilityDistance(agency._id, lat, lng);
    if (distance < bestDistance) {
      best = agency;
      bestDistance = distance;
    }
  }
  if (best) return best;

  let fallback = covering[0] || null;
  let fallbackDistance = Infinity;
  for (const agency of covering) {
    const center = agency.coverage?.center;
    const distance = center && Number.isFinite(Number(center.lat)) && Number.isFinite(Number(center.lng))
      ? haversineKm(lat, lng, Number(center.lat), Number(center.lng))
      : Infinity;
    if (distance < fallbackDistance) {
      fallback = agency;
      fallbackDistance = distance;
    }
  }
  return fallback;
};

module.exports = { agencyTypeForIncident, agencyCoversPoint, routeToAgency, getSettings };
