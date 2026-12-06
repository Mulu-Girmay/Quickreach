const crypto = require("crypto");
const { authMiddleware } = require("../lib/auth");
const { normalizeRole } = require("../utils/normalize");
const { Incident } = require("../models");

const getIncidentAccessToken = (req) =>
  String(req.headers["x-incident-token"] || "").trim();

const requireIncidentAccess = async (req, res, next) => {
  const incidentId =
    req.params.incidentId || req.params.id || req.body?.incident_id || req.body?.incidentId;
  const token = getIncidentAccessToken(req);
  const authHeader = req.headers.authorization;

  if (!incidentId) return res.status(400).json({ error: "Incident id is required" });

  if (authHeader) {
    return authMiddleware(req, res, () => {
      const role = normalizeRole(req.user?.role);
      if (role === "citizen") {
        return validateIncidentToken(token, incidentId, req, res, next);
      }
      return checkRoleIncidentScope(role, req.user, incidentId, req.method, res, next);
    });
  }

  if (!token) {
    return res.status(401).json({ error: "Incident token required" });
  }

  if (!incidentId) {
    return res.status(400).json({ error: "Incident id is required" });
  }

  return validateIncidentToken(token, incidentId, req, res, next);
};

const checkRoleIncidentScope = async (role, user, incidentId, method, res, next) => {
  if (role === "super_admin") {
    if (!["GET", "HEAD"].includes(method)) {
      return res.status(403).json({ error: "Super admins have read-only incident access" });
    }
    return next();
  }
  if (!["dispatcher", "volunteer"].includes(role)) {
    return res.status(403).json({ error: "Insufficient role permissions" });
  }
  try {
    const incident = await Incident.findById(incidentId).select("agency_id assigned_volunteer_id");
    if (!incident) return res.status(404).json({ error: "Incident not found" });
    if (role === "dispatcher") {
      const legacyUnscoped = !incident.agency_id && !user.agency_id;
      if (!legacyUnscoped && String(incident.agency_id || "") !== String(user.agency_id || "")) {
        return res.status(403).json({ error: "This dispatcher can only access their agency's incidents" });
      }
      return next();
    }
    if (String(incident.assigned_volunteer_id || "") !== String(user._id)) {
      return res.status(403).json({ error: "Volunteers can only access incidents assigned to them" });
    }
    return next();
  } catch {
    return res.status(400).json({ error: "Invalid incident id" });
  }
};

// Validates the token against the stored access_token on the Incident document.
// Falls back to comparing against _id for incidents created before this change.
const validateIncidentToken = async (token, incidentId, req, res, next) => {
  if (!token) return res.status(401).json({ error: "Incident token required" });
  try {
    const incident = await Incident.findById(incidentId).select("access_token access_token_hashes");
    if (!incident) return res.status(404).json({ error: "Incident not found" });

    const storedToken = incident.access_token;
    // If the incident has a real token, require an exact match.
    // Legacy incidents (no access_token) fall back to ID comparison.
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const valid = storedToken
      ? token === storedToken || (incident.access_token_hashes || []).includes(tokenHash)
      : String(token) === String(incidentId);

    if (!valid) return res.status(403).json({ error: "Invalid incident token" });
    req.duplicateReporterToken = Boolean((incident.access_token_hashes || []).includes(tokenHash));
    return next();
  } catch {
    return res.status(400).json({ error: "Invalid incident id" });
  }
};

module.exports = { requireIncidentAccess, getIncidentAccessToken };
