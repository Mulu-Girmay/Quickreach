const { Incident } = require("../models");
const { pingRedis } = require("../lib/redis");
const { sendAccountEmail } = require("../integrations/mailer");
let timer;
const runCanary = async () => {
  let probe;
  try {
    probe = await Incident.create({ type: "Canary", lat: 0, lng: 0, reporter_phone: "CANARY", status: "Pending", is_canary: true, description: "Internal service health check" });
    const found = await Incident.exists({ _id: probe._id, is_canary: true });
    if (!found) throw new Error("MongoDB canary read failed");
    if (process.env.ENABLE_REDIS !== "false" && process.env.REDIS_ENABLED !== "false") {
      if (!await pingRedis()) throw new Error("Redis canary ping failed");
    }
    return true;
  } catch (error) {
    console.error("[canary] Service health check failed:", error.message);
    if (process.env.ADMIN_ALERT_EMAIL) {
      await sendAccountEmail({ to: process.env.ADMIN_ALERT_EMAIL, subject: "QuickReach service canary failed", text: `The 5-minute service check failed: ${error.message}` }).catch((mailError) => console.error("[canary] Alert email failed:", mailError.message));
    }
    return false;
  } finally {
    if (probe?._id) await Incident.deleteOne({ _id: probe._id }).catch((error) => console.error("[canary] Cleanup failed:", error.message));
  }
};
const startCanary = () => {
  if (!timer) {
    timer = setInterval(() => runCanary(), 5 * 60 * 1000);
    timer.unref?.();
  }
  return timer;
};
const stopCanary = () => { if (timer) clearInterval(timer); timer = null; };
module.exports = { runCanary, startCanary, stopCanary };
