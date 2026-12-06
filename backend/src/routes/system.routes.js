const express = require("express");
const mongoose = require("mongoose");
const { isRedisAvailable, isRedisEnabled } = require("../lib/redis");
const { getIncidentSmsQueue } = require("../queues/incidentSmsQueue");

const router = express.Router();

router.get("/", (req, res) => {
  res.json({ message: "QuickReach Backend API is live." });
});

router.get("/health", (req, res) => {
  const mongoConnected = mongoose.connection.readyState === 1;
  const redisConnected = isRedisAvailable();

  const respond = (queueDepth) => {
    const status = mongoConnected ? (redisConnected ? "ok" : "degraded") : "unhealthy";
    res.status(mongoConnected ? 200 : 503).json({
      status,
      checks: {
        mongodb: { status: mongoConnected ? "connected" : "disconnected" },
        redis: {
          status: redisConnected ? "connected" : "disconnected",
          required: isRedisEnabled(),
        },
        queues: { incidentSms: queueDepth },
      },
    });
  };

  if (!redisConnected) return respond(null);

  try {
    const queue = getIncidentSmsQueue();
    return queue
      .getJobCounts("waiting", "active", "delayed", "failed")
      .then(respond)
      .catch(() => respond(null));
  } catch {
    return respond(null);
  }
});

module.exports = router;
