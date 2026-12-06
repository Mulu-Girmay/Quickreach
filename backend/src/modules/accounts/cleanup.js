const { User } = require("../../models");

const DAY_MS = 24 * 60 * 60 * 1000;
let cleanupTimer;

const deleteExpiredUnverifiedAccounts = async () => {
  const cutoff = new Date(Date.now() - 7 * DAY_MS);
  const result = await User.deleteMany({
    email_verified: false,
    status: "unverified",
    created_at: { $lt: cutoff },
  });
  return result.deletedCount || 0;
};

const startUnverifiedAccountCleanup = () => {
  if (cleanupTimer) return cleanupTimer;
  cleanupTimer = setInterval(() => {
    deleteExpiredUnverifiedAccounts().catch((err) =>
      console.error("Unverified account cleanup failed:", err.message),
    );
  }, DAY_MS);
  if (cleanupTimer.unref) cleanupTimer.unref();
  return cleanupTimer;
};

const stopUnverifiedAccountCleanup = () => {
  if (!cleanupTimer) return;
  clearInterval(cleanupTimer);
  cleanupTimer = null;
};

module.exports = { deleteExpiredUnverifiedAccounts, startUnverifiedAccountCleanup, stopUnverifiedAccountCleanup };
