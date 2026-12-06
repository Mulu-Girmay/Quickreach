require("dotenv").config();

const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  port: Number(process.env.PORT || 3000),
  mongoUri: process.env.MONGO_URI || process.env.MONGODB_URI || "",
  redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
  redisEnabled: process.env.ENABLE_REDIS !== "false" && process.env.REDIS_ENABLED !== "false",
  jwtSecret: process.env.JWT_SECRET || "",
  appBaseUrl: process.env.APP_BASE_URL || "http://localhost:5173",
};

module.exports = env;
