const { Incident, IncidentEvent } = require("../../models");
const { emitPushToEmergencyTeam } = require("../../services/pushFanout");
const { emitIncidentEvent } = require("../../sockets/io");
const { routeToAgency } = require("../agencies/coverage");
const { sendIncidentSms } = require("../../queues/incidentSmsQueue");
const messages = require("../../config/messages");

const BASE_DELAYS_MS = [30, 60, 120, 180].map((seconds) => seconds * 1000);
const getEscalationDelays = (score) => BASE_DELAYS_MS.map((delay) =>
  Number(score) >= 4 ? delay / 2 : delay,
);

const fireEscalationStep = async (incidentId, step) => {
  if (![1, 2, 3, 4].includes(Number(step))) return false;
  const now = new Date();
  // Atomic claim makes a queue worker and Mongo sweeper race safely.
  const incident = await Incident.findOneAndUpdate(
    { _id: incidentId, status: { $in: ["Pending", "Dispatched"] }, acknowledged_at: null, escalation_steps_fired: { $ne: Number(step) } },
    { $addToSet: { escalation_steps_fired: Number(step) }, $set: { escalation_level: Number(step), updated_at: now } },
    { new: true },
  );
  if (!incident) return false;

  const payload = { title: "Unacknowledged emergency", body: `${incident.type} incident needs an immediate response.`, url: "/dispatcher", tag: `escalation-${incidentId}-${step}`, data: { incidentId: String(incidentId), step } };
  if (step === 1) {
    await emitPushToEmergencyTeam(payload, { incidentLocation: { lat: incident.lat, lng: incident.lng } });
  } else if (step === 2) {
    await emitPushToEmergencyTeam({ ...payload, title: "Supervisor attention required" }, { incidentLocation: { lat: incident.lat, lng: incident.lng } });
  } else if (step === 3) {
    const nextAgency = await routeToAgency(incident.type, incident.lat, incident.lng, { exclude: [incident.agency_id, ...(incident.handoffs || []).map((item) => item.to_agency_id)] });
    if (nextAgency) {
      incident.handoffs.push({ from_agency_id: incident.agency_id, to_agency_id: nextAgency._id, reason: "Automatic escalation: next nearest covering agency", at: now });
      incident.agency_id = nextAgency._id;
      await incident.save();
    }
    incident.volunteer_radius_km = 10;
    await incident.save();
    await emitPushToEmergencyTeam(payload, { incidentLocation: { lat: incident.lat, lng: incident.lng } });
  } else {
    incident.volunteer_radius_km = 15;
    await incident.save();
    await sendIncidentSms(String(incident._id), "escalation", { reporter_phone: incident.reporter_phone, incidentId: String(incident._id), message: messages.renderMessage("sms.incident.escalated", { type: incident.type }) });
    await emitPushToEmergencyTeam({ ...payload, title: "Emergency escalation alert" }, { incidentLocation: { lat: incident.lat, lng: incident.lng } });
  }
  await IncidentEvent.create({ incident_id: incident._id, type: "incident.escalated", data: { step: Number(step), agency_id: incident.agency_id, volunteer_radius_km: incident.volunteer_radius_km } });
  emitIncidentEvent("incident-escalated", incident, { incidentId: incident._id });
  emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
  return true;
};

module.exports = { BASE_DELAYS_MS, getEscalationDelays, fireEscalationStep };
