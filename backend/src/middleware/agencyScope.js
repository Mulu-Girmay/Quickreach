const { normalizeRole } = require("../utils/normalize");

const requireAgencyScope = (req, res, next) => {
  if (normalizeRole(req.user?.role) === "super_admin") return next();
  if (!req.user?.agency_id) {
    return res.status(403).json({ error: "Dispatcher account is not assigned to an agency" });
  }
  const agencyId = String(req.params.agencyId || req.params.id || req.body?.agency_id || "");
  if (agencyId && agencyId !== String(req.user.agency_id)) {
    return res.status(403).json({ error: "This dispatcher can only access their own agency" });
  }
  return next();
};

module.exports = { requireAgencyScope };
