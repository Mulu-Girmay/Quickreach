const allowedOrigins = new Set([
  "https://quickreach-6mpk.onrender.com",
  "http://localhost:5173",
  "http://localhost:3000",
  "https://quickreach-tawny.vercel.app",
  ...(process.env.CORS_ORIGINS || "").split(",").map((origin) => origin.trim()).filter(Boolean),
]);

const isAllowedOrigin = (origin, callback) => {
  if (!origin) return callback(null, true);

  const isLocalDevelopmentOrigin =
    process.env.NODE_ENV !== "production" &&
    /^http:\/\/(localhost|127(?:\.\d{1,3}){3}|\[::1\])(:\d+)?$/i.test(origin);

  return callback(null, allowedOrigins.has(origin) || isLocalDevelopmentOrigin);
};

module.exports = { allowedOrigins: [...allowedOrigins], isAllowedOrigin };
