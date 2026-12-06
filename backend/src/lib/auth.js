const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { Volunteer } = require("../models");
const { getConnection, isRedisAvailable, isRedisEnabled } = require("./redis");

const JWT_SECRET = process.env.JWT_SECRET;
const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL || "15m";
const REFRESH_TOKEN_TTL_SECONDS = Number(
  process.env.REFRESH_TOKEN_TTL_SECONDS || 7 * 24 * 60 * 60,
);
const REFRESH_KEY_PREFIX = "quickreach:refresh:";
const USER_REFRESH_KEY_PREFIX = "quickreach:refresh-user:";
const localRefreshSessions = new Map();
const consumeRefreshScript =
  "local value = redis.call('GET', KEYS[1]); " +
  "if value then redis.call('DEL', KEYS[1]); redis.call('SREM', KEYS[2], ARGV[1]); end; return value";
const revokeAllRefreshScript =
  "local ids = redis.call('SMEMBERS', KEYS[1]); " +
  "for _, jti in ipairs(ids) do redis.call('DEL', ARGV[1] .. jti); end; " +
  "redis.call('DEL', KEYS[1]); return #ids";

if (!JWT_SECRET) {
  throw new Error(
    "JWT_SECRET is not set. Refusing to start with an insecure fallback secret.",
  );
}

const generateToken = (user) => {
  return jwt.sign(
    { id: user._id || user.id, role: user.role || "volunteer", tokenType: "access" },
    JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_TTL },
  );
};

const getRefreshStore = () => {
  if (!isRedisEnabled()) return null;
  // Local development can use the in-process refresh store when Redis is down.
  // Production must fail closed because in-memory sessions are not shared across instances.
  if (!isRedisAvailable()) {
    if (process.env.NODE_ENV !== "production") return null;
    throw new Error("Redis is unavailable for refresh-token storage");
  }
  const connection = getConnection();
  if (!connection) throw new Error("Redis refresh-token storage is unavailable");
  return connection;
};

const issueTokenPair = async (user) => {
  const id = String(user._id || user.id);
  const accessToken = generateToken(user);
  const refreshToken = jwt.sign(
    { id, role: user.role || "volunteer", tokenType: "refresh" },
    JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_TTL_SECONDS, jwtid: crypto.randomUUID() },
  );
  const decoded = jwt.decode(refreshToken);
  const redis = getRefreshStore();

  if (redis) {
    await redis.set(`${REFRESH_KEY_PREFIX}${decoded.jti}`, id, "EX", REFRESH_TOKEN_TTL_SECONDS);
    const userRefreshKey = `${USER_REFRESH_KEY_PREFIX}${id}`;
    await redis.sadd(userRefreshKey, decoded.jti);
    await redis.expire(userRefreshKey, REFRESH_TOKEN_TTL_SECONDS);
  } else {
    localRefreshSessions.set(refreshToken, {
      userId: id,
      expiresAt: Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000,
    });
  }

  return { token: accessToken, refreshToken };
};

const consumeRefreshToken = async (token) => {
  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
  if (decoded.tokenType !== "refresh" || !decoded.jti) return null;

  // A token issued during a local Redis outage stays valid if Redis reconnects
  // before the user refreshes their session.
  const localSession = localRefreshSessions.get(token);
  if (localSession) {
    localRefreshSessions.delete(token);
    if (localSession.expiresAt <= Date.now()) return null;
    return localSession.userId;
  }

  const redis = getRefreshStore();
  if (redis) {
    const userId = await redis.eval(
      consumeRefreshScript,
      2,
      `${REFRESH_KEY_PREFIX}${decoded.jti}`,
      `${USER_REFRESH_KEY_PREFIX}${decoded.id}`,
      decoded.jti,
    );
    return userId ? String(userId) : null;
  }

  return null;
};

const revokeAllUserRefreshTokens = async (userId) => {
  const id = String(userId);
  const redis = getRefreshStore();
  if (redis) {
    return redis.eval(
      revokeAllRefreshScript,
      1,
      `${USER_REFRESH_KEY_PREFIX}${id}`,
      REFRESH_KEY_PREFIX,
    );
  }

  let revoked = 0;
  for (const [token, session] of localRefreshSessions.entries()) {
    if (session.userId === id) {
      localRefreshSessions.delete(token);
      revoked += 1;
    }
  }
  return revoked;
};

const revokeRefreshToken = async (token) => {
  const userId = await consumeRefreshToken(token);
  return Boolean(userId);
};

// Shared by both the Express authMiddleware (below) and Socket.io's
// connection handshake, so both surfaces trust identity the exact same way
// instead of two slightly-different implementations drifting apart.
const verifyUserFromToken = async (token) => {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.tokenType !== "access") return null;
    const volunteer = await Volunteer.findById(decoded.id);
    return volunteer || null;
  } catch {
    return null;
  }
};

const ACCESS_COOKIE_NAME = "quickreach_access_token";
const REFRESH_COOKIE_NAME = "quickreach_refresh_token";
const CSRF_COOKIE_NAME = "quickreach_csrf_token";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const parseCookies = (cookieHeader = "") => {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return cookies;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
};

const isHttpsRequest = (req) =>
  process.env.NODE_ENV === "production" ||
  Boolean(req?.secure) ||
  String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase() === "https";

const getCookieOptions = (req, { httpOnly = true, maxAge } = {}) => {
  const secure = isHttpsRequest(req);
  const options = {
    httpOnly,
    path: "/",
    sameSite: secure ? "none" : "lax",
    secure,
  };
  if (typeof maxAge === "number") options.maxAge = maxAge;
  return options;
};

const setAuthCookies = (req, res, { token, refreshToken }) => {
  const decodedAccess = token ? jwt.decode(token) : null;
  const accessMaxAge = decodedAccess?.exp
    ? Math.max(1000, decodedAccess.exp * 1000 - Date.now())
    : 15 * 60 * 1000;
  const refreshMaxAge = REFRESH_TOKEN_TTL_SECONDS * 1000;
  const csrfToken = crypto.randomBytes(32).toString("hex");

  res.cookie(ACCESS_COOKIE_NAME, token, getCookieOptions(req, { httpOnly: true, maxAge: accessMaxAge }));
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getCookieOptions(req, { httpOnly: true, maxAge: refreshMaxAge }));
  res.cookie(CSRF_COOKIE_NAME, csrfToken, getCookieOptions(req, { httpOnly: false, maxAge: refreshMaxAge }));
  return csrfToken;
};

const clearAuthCookies = (req, res) => {
  res.clearCookie(ACCESS_COOKIE_NAME, getCookieOptions(req, { httpOnly: true }));
  res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions(req, { httpOnly: true }));
  res.clearCookie(CSRF_COOKIE_NAME, getCookieOptions(req, { httpOnly: false }));
};

const extractRequestToken = (req) => {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return { token: authHeader.slice(7).trim(), transport: "bearer" };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[ACCESS_COOKIE_NAME]) {
    return { token: cookies[ACCESS_COOKIE_NAME], transport: "cookie" };
  }
  return { token: null, transport: null };
};

const csrfProtection = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  if (typeof req.headers.authorization === "string" && req.headers.authorization.startsWith("Bearer ")) {
    return next();
  }
  if (req.path === "/api/auth/login" || req.path === "/api/auth/register") {
    return next();
  }
  const cookies = parseCookies(req.headers.cookie);
  if (!cookies[ACCESS_COOKIE_NAME] && !cookies[REFRESH_COOKIE_NAME]) {
    return next();
  }
  const headerToken = String(req.headers["x-csrf-token"] || "");
  const cookieToken = String(cookies[CSRF_COOKIE_NAME] || "");
  const headerBuf = Buffer.from(headerToken, "utf8");
  const cookieBuf = Buffer.from(cookieToken, "utf8");
  if (!headerToken || !cookieToken || headerBuf.length !== cookieBuf.length || !crypto.timingSafeEqual(headerBuf, cookieBuf)) {
    return res.status(403).json({ error: "Invalid CSRF token" });
  }
  return next();
};

const authMiddleware = async (req, res, next) => {
  try {
    const { token, transport } = extractRequestToken(req);
    if (!token) {
      return res.status(401).json({ error: "No authorization token" });
    }

    const user = await verifyUserFromToken(token);
    if (!user) {
      return res.status(401).json({ error: "Invalid token" });
    }

    req.user = user;
    req.authTransport = transport;
    next();
  } catch {
    return res.status(401).json({ error: "Invalid token" });
  }
};

module.exports = {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  parseCookies,
  setAuthCookies,
  clearAuthCookies,
  csrfProtection,
  generateToken,
  issueTokenPair,
  consumeRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  authMiddleware,
  verifyUserFromToken,
  JWT_SECRET,
};
