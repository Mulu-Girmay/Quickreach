const { Worker, Queue } = require("bullmq");
const { getConnection } = require("../lib/redis");
const { QUEUE_NAME } = require("../queues/incidentIntakeQueue");
const { triggerEmergency } = require("../ussd/handler");
const { Message } = require("../models");
const { emitIncidentEvent, emitToTeamAndIncident } = require("../sockets/io");
const { emitPushToEmergencyTeam } = require("../services/pushFanout");
const { assessIncidentAbuse } = require("../modules/abuse/counters");
const { isCriticalIncident } = require("../modules/incidents/triage");
let worker;
const startIncidentIntakeWorker = () => {
  if (worker) return worker;
  const connection = getConnection();
  if (!connection) return null;
  worker = new Worker(QUEUE_NAME, async (job) => {
    const data = job.data;
    const abusePolicy = data.abuse_policy || await assessIncidentAbuse({
      phone: data.reporter_phone,
      deviceId: data.device_id,
      ip: data.ip,
      critical: isCriticalIncident({ description: data.description, answers: data.triage_answers }),
    });
    data.abuse_policy = abusePolicy;
    const result = await triggerEmergency(data, data.reporter_phone, null, data.source || "web");
    if (result.created !== false) {
      const incidentId = result.incident._id;
      const message = await Message.create({ incident_id: incidentId, sender: "citizen", message: data.description?.trim() || `SOS alert received for ${data.type} emergency.` });
      emitToTeamAndIncident(incidentId, `message-${incidentId}`, message);
      emitIncidentEvent("new-incident", result.incident, { incidentId });
      await emitPushToEmergencyTeam({ title: "New Emergency Alert", body: `${result.incident.type} incident reported. Open QuickReach to review details.`, url: "/dispatcher", tag: `incident-${incidentId}`, data: { incidentId: String(incidentId), status: result.incident.status } }, { incidentLocation: { lat: result.incident.lat, lng: result.incident.lng } });
    }
    return { incidentId: String(result.incidentId), created: result.created !== false };
  }, { connection });
  worker.on("failed", async (job, err) => {
    console.error(`[intake] Job ${job?.id} failed:`, err.message);
    if (job && job.attemptsMade >= (job.opts.attempts || 1)) {
      const dlq = new Queue("incident-intake-dead-letter", { connection });
      await dlq.add("failed-intake", { requestId: job.data.client_request_id, error: err.message, failed_at: new Date().toISOString() }, { removeOnComplete: false }).catch((e) => console.error("Intake DLQ write failed:", e.message));
      if (process.env.ADMIN_ALERT_EMAIL) {
        const { sendAccountEmail } = require("../integrations/mailer");
        await sendAccountEmail({ to: process.env.ADMIN_ALERT_EMAIL, subject: "QuickReach incident intake failed", text: `Incident intake ${job.data.client_request_id} exhausted retries: ${err.message}` }).catch((e) => console.error("Intake alert failed:", e.message));
      }
    }
  });
  return worker;
};
module.exports = { startIncidentIntakeWorker };
