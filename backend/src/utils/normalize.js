const normalizeRole = (value) => {
  const role = String(value || "").trim().toLowerCase();
  return role === "admin" ? "super_admin" : role;
};

const normalizeIncidentMessageRole = (value) => {
  const rawRole = String(value || "").trim().toLowerCase();
  if (rawRole === "admin") return "dispatcher";
  const role = normalizeRole(rawRole);
  if (["citizen", "volunteer", "dispatcher"].includes(role)) return role;
  return null;
};

module.exports = { normalizeRole, normalizeIncidentMessageRole };
