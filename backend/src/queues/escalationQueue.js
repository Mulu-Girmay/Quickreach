const { Queue } = require("bullmq");
const { getConnection } = require("../lib/redis");
const QUEUE_NAME = "incident-escalation";
let queue;
const getEscalationQueue = () => {
  if (!queue) {
    const connection = getConnection();
    if (!connection) throw new Error("Redis is required for delayed escalation scheduling");
    queue = new Queue(QUEUE_NAME, { connection });
  }
  return queue;
};
const scheduleEscalations = async (incident) => {
  const { getEscalationDelays } = require("../modules/escalation/ladder");
  const q = getEscalationQueue();
  const delays = getEscalationDelays(incident.triage_score);
  const created = new Date(incident.created_at || Date.now()).getTime();
  for (let step = 1; step <= delays.length; step += 1) {
    await q.add("fire-step", { incidentId: String(incident._id), step }, {
      jobId: `incident-${incident._id}-step-${step}`,
      delay: Math.max(0, created + delays[step - 1] - Date.now()),
      attempts: 5,
      backoff: { type: "exponential", delay: 1000 },
      removeOnComplete: 1000,
      removeOnFail: false,
    });
  }
};
const cancelEscalations = async (incidentId) => {
  try {
    const q = getEscalationQueue();
    for (let step = 1; step <= 4; step += 1) {
      const job = await q.getJob(`incident-${incidentId}-step-${step}`);
      if (job) await job.remove();
    }
  } catch { /* Mongo sweeper also checks acknowledgement before firing. */ }
};
module.exports = { QUEUE_NAME, getEscalationQueue, scheduleEscalations, cancelEscalations };
