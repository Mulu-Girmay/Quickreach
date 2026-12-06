const CAPACITY_STALE_AFTER_MS = 12 * 60 * 60 * 1000;

const getCapacityFreshness = (updatedAt, now = Date.now()) => {
  const timestamp = updatedAt ? new Date(updatedAt).getTime() : NaN;
  const validTimestamp = Number.isFinite(timestamp);
  const ageMs = validTimestamp ? Math.max(0, now - timestamp) : null;

  return {
    capacity_updated_at: validTimestamp ? new Date(timestamp) : null,
    capacity_stale: !validTimestamp || ageMs > CAPACITY_STALE_AFTER_MS,
    capacity_age_hours: ageMs === null ? null : Math.floor(ageMs / (60 * 60 * 1000)),
  };
};

module.exports = { CAPACITY_STALE_AFTER_MS, getCapacityFreshness };
