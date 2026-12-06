const { Worker } = require("bullmq");
const { getConnection } = require("../lib/redis");
const { QUEUE_NAME } = require("../queues/escalationQueue");
const { fireEscalationStep } = require("../modules/escalation/ladder");
let worker;
const startEscalationWorker = () => {
  if (worker) return worker;
  const connection = getConnection();
  if (!connection) return null;
  worker = new Worker(QUEUE_NAME, (job) => fireEscalationStep(job.data.incidentId, job.data.step), { connection });
  worker.on("failed", (job, err) => console.error(`[escalation] Job ${job?.id} failed:`, err.message));
  return worker;
};
module.exports = { startEscalationWorker };
