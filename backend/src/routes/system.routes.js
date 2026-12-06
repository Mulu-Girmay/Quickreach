const express = require("express");
const mongoose = require("mongoose");
const { isRedisAvailable, isRedisEnabled } = require("../lib/redis");
const { getIncidentSmsQueue } = require("../queues/incidentSmsQueue");
const { Settings } = require("../models");
const defaults = require("../config/defaults");

const router = express.Router();

router.get("/", (req, res) => {
  res.json({ message: "QuickReach Backend API is live." });
});

router.get("/api/settings/public", async (_req, res) => {
  try {
    const stored = await Settings.findOne({ key: "global" }).select("values").lean();
    const values = { ...defaults, ...(stored?.values || {}) };
    return res.json({
      official_numbers: values.official_numbers,
      sms_fallback_number: values.sms_fallback_number || "",
    });
  } catch (error) {
    console.error("Public settings fetch failed:", error.message);
    return res.json({ official_numbers: defaults.official_numbers, sms_fallback_number: defaults.sms_fallback_number });
  }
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
