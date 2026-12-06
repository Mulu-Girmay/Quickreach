require("./config/env");

const { createApp } = require("./app");
const { connectDB } = require("./lib/mongodb");
const { initRedis } = require("./lib/redis");
const { startIncidentUpdateService } = require("./services/incidentNotifier");
const { startEmailWorker } = require("./workers/emailWorker");
const { startUnverifiedAccountCleanup } = require("./modules/accounts/cleanup");
const { isRedisAvailable } = require("./lib/redis");
const { startEscalationSweeper } = require("./modules/escalation/sweeper");
const { startEscalationWorker } = require("./workers/escalationWorker");
const { startIncidentIntakeWorker } = require("./workers/incidentIntakeWorker");
const { startCanary } = require("./services/canary");
const { configureRedisAdapter } = require("./sockets/io");

const { app, server } = createApp();
const PORT = require("./config/env").port;

const startServer = async () => {
  try {
    await connectDB();
    await initRedis();
    await configureRedisAdapter();
    startEmailWorker();
    startEscalationSweeper();
    startCanary();
    if (isRedisAvailable()) {
      startEscalationWorker();
      startIncidentIntakeWorker();
    }
    startUnverifiedAccountCleanup();
    await startIncidentUpdateService();
    server.listen(PORT, () => {
      console.log(`
  server is running at http://localhost:${PORT}
  `);
    });
  } catch (error) {
    console.error("Startup failed:", error.message);
    process.exit(1);
  }
};

server.on("error", (err) => {
  if (err && err.code === "EADDRINUSE") {
    console.error(
      ` Port ${PORT} is already in use. Stop the other process or change PORT in backend/.env.`,
    );
  } else {
    console.error("Server error:", err);
  }
  process.exit(1);
});

startServer();

module.exports = { app, server };
