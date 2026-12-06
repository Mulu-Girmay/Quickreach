const { Volunteer, Incident } = require("../models");
const { sendPushNotification } = require("../lib/push");
const { haversineKm } = require("../utils/geo");
const { normalizeRole } = require("../utils/normalize");

const EMERGENCY_TEAM_ROLES = ["volunteer", "dispatcher", "super_admin"];

// Default radius for "nearby" volunteer notifications. Dispatchers/admins
// always get notified regardless of distance — they're managing the whole
// board, not responding in person.
const DEFAULT_NOTIFY_RADIUS_KM = 10;

const normalizePushSubscription = (subscription, userAgent = "") => {
  if (
    !subscription?.endpoint ||
    !subscription?.keys?.p256dh ||
    !subscription?.keys?.auth
  ) {
    return null;
  }

  return {
    endpoint: subscription.endpoint,
    expirationTime: subscription.expirationTime || null,
    keys: {
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    userAgent: userAgent || "",
    created_at: new Date(),
  };
};

// `incidentLocation`, if provided as { lat, lng }, restricts volunteer
// recipients to those within `radiusKm` who have a known location.
// Volunteers with no lat/lng on file (e.g. they've never sent a location
// update) are treated as "unknown distance" and still notified — better to
// over-notify a volunteer who hasn't shared location than to silently drop
// them from every alert. Dispatchers/admins are never distance-filtered.
const emitPushToEmergencyTeam = async (
  payload,
  { incidentLocation = null, radiusKm = DEFAULT_NOTIFY_RADIUS_KM } = {},
) => {
  const recipients = await Volunteer.find({
    role: { $in: EMERGENCY_TEAM_ROLES },
    "push_subscriptions.0": { $exists: true },
  }).lean();

  const incidentId = payload?.data?.incidentId;
  const incident = incidentId ? await Incident.findById(incidentId).select("type agency_id volunteer_radius_km requires_verification responder_declined_ids").lean() : null;
  const incidentType = String(incident?.type || "").toLowerCase();
  const isPoliceIncident = ["police", "crime", "threat", "crime or threat"].includes(incidentType);
  const requiredSkill = ["fire", "fire & rescue"].includes(incidentType) ? "fire_safety" : "health";
  const declined = new Set((incident?.responder_declined_ids || []).map(String));

  const hasIncidentLocation =
    incidentLocation &&
    incidentLocation.lat != null &&
    incidentLocation.lng != null &&
    Number.isFinite(Number(incidentLocation.lat)) &&
    Number.isFinite(Number(incidentLocation.lng));

  const targetRecipients = recipients.filter((recipient) => {
    const role = normalizeRole(recipient.role);
    if (role === "super_admin") return true;
    if (role === "dispatcher") {
      return incident?.agency_id
        ? String(recipient.agency_id || "") === String(incident.agency_id)
        : !recipient.agency_id;
    }

    if (!hasIncidentLocation) return false;
    if (isPoliceIncident || !recipient.email_verified ||
        recipient.approval_status !== "approved" || !recipient.is_online ||
        !recipient.approved_skills?.includes(requiredSkill) ||
        !incident?.agency_id || String(recipient.agency_id || "") !== String(incident.agency_id)) return false;
    if (declined.has(String(recipient._id))) return false;
    if (incident?.requires_verification) return false;

    if (recipient.lat == null || recipient.lng == null) return false;

    const volLat = Number(recipient.lat);
    const volLng = Number(recipient.lng);
    if (!Number.isFinite(volLat) || !Number.isFinite(volLng)) {
      return false;
    }

    const distanceKm = haversineKm(
      Number(incidentLocation.lat),
      Number(incidentLocation.lng),
      volLat,
      volLng,
    );
    return distanceKm <= Number(incident?.volunteer_radius_km || radiusKm);
  });

  const jobs = [];

  for (const recipient of targetRecipients) {
    for (const subscription of recipient.push_subscriptions || []) {
      jobs.push(
        (async () => {
          try {
            await sendPushNotification(subscription, payload);
          } catch (error) {
            const statusCode = error?.statusCode || error?.status;
            if (statusCode === 410 || statusCode === 404) {
              await Volunteer.updateOne(
                { _id: recipient._id },
                {
                  $pull: {
                    push_subscriptions: { endpoint: subscription.endpoint },
                  },
                },
              );
            }
          }
        })(),
      );
    }
  }

  await Promise.allSettled(jobs);
};

const emitPushToDispatchers = async (agencyId, payload) => {
  const query = {
    role: { $in: ["dispatcher", "super_admin"] },
    "push_subscriptions.0": { $exists: true },
  };
  if (agencyId) query.$or = [{ role: "super_admin" }, { role: "dispatcher", agency_id: agencyId }];
  const recipients = await Volunteer.find(query).select("push_subscriptions").lean();
  const jobs = recipients.flatMap((recipient) => (recipient.push_subscriptions || []).map(async (subscription) => {
    try {
      await sendPushNotification(subscription, payload);
    } catch (error) {
      const statusCode = error?.statusCode || error?.status;
      if (statusCode === 410 || statusCode === 404) {
        await Volunteer.updateOne({ _id: recipient._id }, { $pull: { push_subscriptions: { endpoint: subscription.endpoint } } });
      }
    }
  }));
  await Promise.allSettled(jobs);
};

module.exports = {
  EMERGENCY_TEAM_ROLES,
  DEFAULT_NOTIFY_RADIUS_KM,
  normalizePushSubscription,
  emitPushToEmergencyTeam,
  emitPushToDispatchers,
};
