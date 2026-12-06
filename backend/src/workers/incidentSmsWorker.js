const { Worker } = require("bullmq");
const { getConnection } = require("../lib/redis");
const { Incident } = require("../models");
const { sendSMS } = require("../lib/sms");
const { NOTIFICATION_JOB_NAME } = require("../queues/incidentSmsQueue");
const { sendAccountEmail } = require("../integrations/mailer");
const { Queue } = require("bullmq");
const {
  INCIDENT_SMS_QUEUE_NAME,
  SWEEP_JOB_NAME,
} = require("../queues/incidentSmsQueue");

// Same logic that used to live inside the setInterval. Only difference: this
// now only runs once per scheduled tick, on whichever single worker process
// picks the job up — not once per running backend instance.
const processDispatchSweep = async () => {
  const incidents = await Incident.find({
    status: "Dispatched",
    notified_dispatched: false,
  });

  let sent = 0;
  for (const incident of incidents) {
    try {
      const phone = incident.reporter_phone.replace(/^(USSD|WEB|MOBILE)\s+/i, "");
      const message = `QuickReach: Dispatch confirmed. The ${incident.type} team is moving toward you. 2km remaining.`;
      await sendSMS(phone, message);

      await Incident.findByIdAndUpdate(incident._id, {
        notified_dispatched: true,
      });
      sent += 1;
    } catch (err) {
      // Deliberately swallow per-incident errors so one bad phone number or
      // one SMS-gateway blip doesn't fail the whole sweep or trigger BullMQ
      // to retry-storm the entire batch.
      console.error(
        `Failed to send SMS for incident ${incident._id}:`,
        err.message,
      );
    }
  }

  return { checked: incidents.length, sent };
};

let worker = null;

const startIncidentSmsWorker = () => {
  if (worker) return worker;
  const connection = getConnection();
  if (!connection) {
    throw new Error("Redis connection is not available for BullMQ worker");
  }

  worker = new Worker(
    INCIDENT_SMS_QUEUE_NAME,
    async (job) => {
      if (job.name === SWEEP_JOB_NAME) {
        return processDispatchSweep();
      }
      if (job.name === NOTIFICATION_JOB_NAME) {
        const { payload } = job.data;
        const phone = String(payload?.reporter_phone || "").replace(/^(USSD|WEB|MOBILE)\s+/i, "");
        if (!phone) throw new Error("SMS notification has no reporter phone");
        return sendSMS(phone, payload.message);
      }
    },
    { connection },
  );

  worker.on("completed", (job, result) => {
    if (result?.sent) {
      console.log(
        `✅ Dispatch sweep sent ${result.sent}/${result.checked} pending SMS confirmations.`,
      );
    }
  });

  worker.on("failed", (job, err) => {
    console.error(`❌ Incident SMS job ${job?.id} failed:`, err.message);
    if (job?.attemptsMade >= (job.opts.attempts || 1)) {
      const connection = getConnection();
      if (connection) {
        const deadLetter = new Queue("incident-sms-dead-letter", { connection });
        deadLetter.add("failed-notification", { original: job.data, error: err.message, failedAt: new Date().toISOString() }).catch((queueError) => console.error("SMS dead-letter write failed:", queueError.message));
      }
      const adminEmail = process.env.ADMIN_ALERT_EMAIL;
      if (adminEmail) sendAccountEmail({ to: adminEmail, subject: "QuickReach SMS delivery failed", text: `SMS job ${job.id} failed after retries: ${err.message}` }).catch((emailError) => console.error("SMS failure alert failed:", emailError.message));
    }
  });

  return worker;
};

module.exports = { startIncidentSmsWorker, processDispatchSweep };
