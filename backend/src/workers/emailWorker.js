const { Worker } = require("bullmq");
const { getConnection, isRedisAvailable } = require("../lib/redis");
const { sendAccountEmail } = require("../integrations/mailer");
const messages = require("../config/messages");
const { EMAIL_QUEUE, EMAIL_DEAD_LETTER_QUEUE, getDeadLetterQueue } = require("../queues/emailQueue");

const EMAIL_BACKOFF_MS = [10000, 30000, 90000, 270000, 810000];
let worker;

const startEmailWorker = () => {
  if (worker || !isRedisAvailable()) return worker;
  const connection = getConnection();
  if (!connection) return null;

  worker = new Worker(
    EMAIL_QUEUE,
    (job) => sendAccountEmail(job.data),
    {
      connection,
      settings: {
        backoffStrategy: (attemptsMade) =>
          EMAIL_BACKOFF_MS[attemptsMade - 1] ?? -1,
      },
    },
  );

  worker.on("failed", async (job, error) => {
    console.error(`[email] Job ${job?.id} failed:`, error.message);
    if (job && job.attemptsMade >= (job.opts.attempts || 1)) {
      try {
        const queue = getDeadLetterQueue();
        if (queue) {
          await queue.add("email-failed", {
            originalJobId: job.id,
            recipient: job.data?.to,
            subject: job.data?.subject,
            error: error.message,
            failed_at: new Date().toISOString(),
          }, { removeOnComplete: false, removeOnFail: { age: 7 * 86400 } });
        }
        console.error("[email] Alert: an email job reached the dead-letter queue.");
        if (process.env.ADMIN_ALERT_EMAIL) {
          await sendAccountEmail({
            to: process.env.ADMIN_ALERT_EMAIL,
            subject: messages.renderMessage("email.dead_letter.subject"),
            text: messages.renderMessage("email.dead_letter.body", {
              recipient: job.data?.to,
              jobId: job.id,
              error: error.message,
            }),
          });
        }
      } catch (deadLetterError) {
        console.error("[email] Failed to record dead-letter job:", deadLetterError.message);
      }
    }
  });

  return worker;
};

const stopEmailWorker = async () => {
  if (!worker) return;
  await worker.close();
  worker = null;
};

module.exports = { EMAIL_BACKOFF_MS, startEmailWorker, stopEmailWorker };
