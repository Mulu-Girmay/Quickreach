const crypto = require("crypto");
const { Queue } = require("bullmq");
const { getConnection } = require("../lib/redis");
const QUEUE_NAME = "incident-intake";
let queue;
const getIncidentIntakeQueue = () => {
  if (!queue) {
    const connection = getConnection();
    if (!connection) throw new Error("Redis is required to safely queue incident intake");
    queue = new Queue(QUEUE_NAME, { connection });
  }
  return queue;
};
const enqueueIncidentIntake = async (payload) => {
  const id = payload.client_request_id || crypto.randomUUID();
  await getIncidentIntakeQueue().add("create-incident", { ...payload, client_request_id: id }, {
    jobId: `intake-${crypto.createHash("sha256").update(id).digest("hex")}`,
    attempts: 20,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 1000,
    removeOnFail: false,
  });
  return id;
};
module.exports = { QUEUE_NAME, getIncidentIntakeQueue, enqueueIncidentIntake };
