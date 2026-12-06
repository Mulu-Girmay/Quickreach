const { Incident } = require("../../models");
const { getEscalationDelays, fireEscalationStep } = require("./ladder");
const { IncidentEvent } = require("../../models");
const { emitPushToEmergencyTeam } = require("../../services/pushFanout");
let timer;
const sweepMissedEscalations = async (now = Date.now()) => {
  const pending = await Incident.find({ is_canary: { $ne: true }, status: { $in: ["Pending", "Dispatched"] }, acknowledged_at: null }).select("_id created_at triage_score escalation_steps_fired").lean();
  let fired = 0;
  for (const incident of pending) {
    const delays = getEscalationDelays(incident.triage_score);
    const createdAt = new Date(incident.created_at).getTime();
    for (let i = 0; i < delays.length; i += 1) {
      const step = i + 1;
      if (now >= createdAt + delays[i] && !(incident.escalation_steps_fired || []).includes(step)) {
        if (await fireEscalationStep(incident._id, step)) fired += 1;
      }
    }
  }
  return { checked: pending.length, fired };
};
const claimVolunteerStep = async (incidentId, step, update = {}, conditions = {}, declinedVolunteerId = null) => Incident.findOneAndUpdate(
  { _id: incidentId, volunteer_steps_fired: { $ne: step }, ...conditions },
  { $addToSet: { volunteer_steps_fired: step, ...(declinedVolunteerId ? { responder_declined_ids: declinedVolunteerId } : {}) }, $set: update },
  { new: true },
);
const sweepVolunteerLadder = async (now = Date.now()) => {
  const records = await Incident.find({ is_canary: { $ne: true }, status: { $in: ["Pending", "Dispatched", "En route"] } }).select("_id type lat lng status created_at assigned_at assigned_volunteer_id volunteer_accepted_at responder_location_updated_at volunteer_radius_km volunteer_steps_fired").lean();
  let actions = 0;
  for (const item of records) {
    const age = now - new Date(item.created_at).getTime();
    if (!item.assigned_volunteer_id) {
      if (age >= 45000 && !item.volunteer_steps_fired?.includes(1)) {
        const claimed = await claimVolunteerStep(item._id, 1);
        if (claimed) {
          actions += 1;
          await emitPushToEmergencyTeam({ title: "Responder offer still open", body: `A ${item.type} incident is waiting for an available responder.`, url: "/volunteer", tag: `offer-${item._id}`, data: { incidentId: String(item._id) } }, { incidentLocation: { lat: item.lat, lng: item.lng } });
        }
      }
      for (const [step, threshold, radius] of [[2, 60000, 10], [3, 120000, 15]]) {
        if (age >= threshold && !item.volunteer_steps_fired?.includes(step)) {
        const claimed = await claimVolunteerStep(item._id, step, { volunteer_radius_km: radius }, { status: "Pending", assigned_volunteer_id: null });
          if (claimed) actions += 1;
        }
      }
    } else {
      const assignedAge = now - new Date(item.volunteer_accepted_at || item.assigned_at || item.created_at).getTime();
      const gpsAge = item.responder_location_updated_at ? now - new Date(item.responder_location_updated_at).getTime() : assignedAge;
      if (item.status === "Dispatched" && assignedAge >= 120000 && !item.volunteer_steps_fired?.includes(4)) {
        const claimed = await claimVolunteerStep(item._id, 4, { assigned_volunteer_id: null, assigned_volunteer_name: null, assigned_at: null, volunteer_accepted_at: null, volunteer_progress: null, status: "Pending" }, { assigned_volunteer_id: item.assigned_volunteer_id, status: "Dispatched" }, item.assigned_volunteer_id);
        if (claimed) {
          actions += 1;
          await IncidentEvent.create({ incident_id: item._id, type: "volunteer.unassigned", data: { reason: "responder_not_en_route" } });
          await emitPushToEmergencyTeam({ title: "Responder needed", body: `The assigned responder has not started travel to the ${item.type} incident.`, url: "/dispatcher", tag: `reassign-${item._id}`, data: { incidentId: String(item._id) } }, { incidentLocation: { lat: item.lat, lng: item.lng } });
        }
      } else if (gpsAge >= 90000 && !item.volunteer_steps_fired?.includes(5)) {
        const claimed = await claimVolunteerStep(item._id, 5, {}, { assigned_volunteer_id: item.assigned_volunteer_id, responder_location_updated_at: item.responder_location_updated_at });
        if (claimed) {
          actions += 1;
          await IncidentEvent.create({ incident_id: item._id, type: "volunteer.location_warning", data: { reason: "responder_location_stale" } });
        }
      }
      if (gpsAge >= 180000 && !item.volunteer_steps_fired?.includes(6)) {
        const claimed = await claimVolunteerStep(item._id, 6, { assigned_volunteer_id: null, assigned_volunteer_name: null, assigned_at: null, volunteer_accepted_at: null, volunteer_progress: null, status: "Pending" }, { assigned_volunteer_id: item.assigned_volunteer_id, responder_location_updated_at: item.responder_location_updated_at }, item.assigned_volunteer_id);
        if (claimed) {
          actions += 1;
          await IncidentEvent.create({ incident_id: item._id, type: "volunteer.reassigned", data: { reason: "responder_gps_stale" } });
        }
      }
    }
  }
  return { checked: records.length, actions };
};
const startEscalationSweeper = () => {
  if (!timer) {
    timer = setInterval(async () => {
      try { await sweepMissedEscalations(); await sweepVolunteerLadder(); }
      catch (err) { console.error("Escalation sweep failed:", err.message); }
    }, 10000);
    timer.unref?.();
  }
  return timer;
};
const stopEscalationSweeper = () => { if (timer) clearInterval(timer); timer = null; };
module.exports = { sweepMissedEscalations, sweepVolunteerLadder, startEscalationSweeper, stopEscalationSweeper };
