const { Queue } = require("bullmq");
const crypto = require("crypto");
const { getConnection, isRedisAvailable } = require("../lib/redis");
const { sendAccountEmail } = require("../integrations/mailer");

const EMAIL_QUEUE = "email";
const EMAIL_DEAD_LETTER_QUEUE = "email-dead-letter";
let emailQueue;
let deadLetterQueue;

const getQueue = (name, current) => {
  if (current) return current;
  if (!isRedisAvailable()) return null;
  const connection = getConnection();
  if (!connection) return null;
  return new Queue(name, { connection });
};

const getEmailQueue = () => {
  emailQueue = getQueue(EMAIL_QUEUE, emailQueue);
  return emailQueue;
};

const getDeadLetterQueue = () => {
  deadLetterQueue = getQueue(EMAIL_DEAD_LETTER_QUEUE, deadLetterQueue);
  return deadLetterQueue;
};

const enqueueEmail = async (message) => {
  const queue = getEmailQueue();
  if (queue) {
    return queue.add("send-email", message, {
      jobId: crypto.randomUUID(),
      attempts: 5,
      backoff: { type: "quickreach-email", delay: 10000 },
      removeOnComplete: { age: 86400, count: 1000 },
      removeOnFail: false,
    });
  }

  if (!["development", "test"].includes(process.env.NODE_ENV)) {
    throw new Error("Redis-backed email queue is unavailable");
  }
  const job = { id: crypto.randomUUID(), data: message, attemptsMade: 0 };
  setImmediate(async () => {
    try {
      await sendAccountEmail(message);
    } catch (err) {
      console.error("Local email preview failed:", err.message);
    }
  });
  return job;
};

const getQueueDepth = async () => {
  const queue = getEmailQueue();
  if (!queue) return null;
  return queue.getJobCounts("waiting", "active", "delayed", "failed");
};

module.exports = {
  EMAIL_QUEUE,
  EMAIL_DEAD_LETTER_QUEUE,
  getEmailQueue,
  getDeadLetterQueue,
  enqueueEmail,
  getQueueDepth,
};
