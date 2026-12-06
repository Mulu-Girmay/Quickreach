const crypto = require("crypto");
const { Server } = require("socket.io");
const { createAdapter } = require("@socket.io/redis-adapter");
const { getConnection, isRedisAvailable } = require("../lib/redis");
const { verifyUserFromToken, parseCookies, ACCESS_COOKIE_NAME } = require("../lib/auth");
const { normalizeRole } = require("../utils/normalize");
const { maskPhone } = require("../utils/mask");
const { Incident, Volunteer } = require("../models");
const { haversineKm } = require("../utils/geo");

let io = null;
let redisPublisher = null;
let redisSubscriber = null;

const TEAM_PRIVILEGED_ROOM = "team:privileged"; // dispatcher, admin — full data
const TEAM_VOLUNTEER_ROOM = "team:volunteer"; // volunteer — masked data
const SUPER_ADMIN_ROOM = "team:super-admin";
const agencyRoom = (agencyId) => `agency:${agencyId}`;
const volunteerRoom = (userId) => `volunteer:${userId}`;
const incidentRoom = (incidentId) => `incident:${incidentId}`;

const init = (server, originPolicy) => {
  io = new Server(server, {
    cors: { origin: originPolicy, credentials: true },
  });

  io.on("connection", async (socket) => {
    // Authenticate the socket using the same JWT the REST API trusts.
    // Anonymous connections are still allowed (citizens using the panic
    // button aren't logged in) — they just don't get auto-joined to any
    // team room, and can only join a specific incident's room by proving
    // they hold that incident's access token (see join-incident below).
    const cookies = parseCookies(socket.handshake.headers?.cookie);
    const token = socket.handshake.auth?.token || cookies[ACCESS_COOKIE_NAME];
    const user = token ? await verifyUserFromToken(token) : null;

    if (user) {
      socket.user = {
        id: String(user._id),
        role: user.role,
        agency_id: user.agency_id ? String(user.agency_id) : null,
      };
      const teamRole = normalizeRole(user.role);
      if (teamRole === "dispatcher" && user.agency_id) {
        socket.join(agencyRoom(user.agency_id));
      } else if (teamRole === "super_admin") {
        socket.join(SUPER_ADMIN_ROOM);
      } else if (teamRole === "volunteer") {
        socket.join(volunteerRoom(user._id));
      }
      console.log(`Client connected: ${socket.id} (${user.role})`);
    } else {
      socket.user = null;
      console.log(`Client connected: ${socket.id} (anonymous)`);
    }

    socket.on(
      "join-incident",
      async ({ incidentId, token: incidentToken } = {}, callback) => {
        const ack = typeof callback === "function" ? callback : () => {};

        if (!incidentId) {
          return ack({ ok: false, error: "incidentId is required" });
        }

        try {
          const incident = await Incident.findById(incidentId).select("access_token access_token_hashes agency_id assigned_volunteer_id responder_declined_ids");
          if (!incident) {
            return ack({ ok: false, error: "Incident not found" });
          }
          let valid = false;
          if (!socket.user) {
            const providedHash = crypto.createHash("sha256").update(String(incidentToken || "")).digest("hex");
            valid = incident.access_token
              ? String(incidentToken || "") === String(incident.access_token) || (incident.access_token_hashes || []).includes(providedHash)
              : String(incidentToken || "") === String(incidentId);
          } else if (normalizeRole(socket.user.role) === "super_admin") {
            valid = true;
          } else if (normalizeRole(socket.user.role) === "dispatcher") {
            valid = String(socket.user.agency_id || "") === String(incident.agency_id || "");
          } else if (normalizeRole(socket.user.role) === "volunteer") {
            valid = String(socket.user.id) === String(incident.assigned_volunteer_id || "");
          } else if (normalizeRole(socket.user.role) === "citizen") {
            const providedHash = crypto.createHash("sha256").update(String(incidentToken || "")).digest("hex");
            valid = incident.access_token
              ? String(incidentToken || "") === String(incident.access_token) || (incident.access_token_hashes || []).includes(providedHash)
              : String(incidentToken || "") === String(incidentId);
          }
          if (!valid) {
            return ack({ ok: false, error: "You do not have access to this incident" });
          }
        } catch {
          return ack({ ok: false, error: "Invalid incident id" });
        }

        socket.join(incidentRoom(incidentId));
        return ack({ ok: true });
      },
    );

    socket.on("disconnect", () => {
      console.log("Client disconnected:", socket.id);
    });
  });

  return io;
};

const getIO = () => {
  if (!io) {
    throw new Error(
      "Socket.io has not been initialized. Call init(server) first.",
    );
  }
  return io;
};

const configureRedisAdapter = async () => {
  if (!io || !isRedisAvailable()) return false;
  if (redisPublisher && redisSubscriber) return true;
  const connection = getConnection();
  if (!connection) return false;
  redisPublisher = connection.duplicate();
  redisSubscriber = connection.duplicate();
  try {
    await Promise.all([redisPublisher.ping(), redisSubscriber.ping()]);
    io.adapter(createAdapter(redisPublisher, redisSubscriber));
    console.log("✅ Socket.IO Redis adapter enabled.");
    return true;
  } catch (error) {
    redisPublisher.disconnect();
    redisSubscriber.disconnect();
    redisPublisher = null;
    redisSubscriber = null;
    console.warn("Socket.IO Redis adapter could not start:", error.message);
    return false;
  }
};
// Emit an event to the team, with different payloads for privileged
// (dispatcher/admin, full data) vs volunteer (masked) rooms, and optionally
// also to the specific incident's room (so the citizen who owns it gets the
// update too — same access-token trust model as the REST endpoints).
const eligibleVolunteerRooms = async (incident) => {
  if (!incident?.agency_id) return [];
  if (incident.lat == null || incident.lng == null || !Number.isFinite(Number(incident.lat)) || !Number.isFinite(Number(incident.lng))) return [];
  const type = String(incident?.type || "").toLowerCase();
  const requiredSkill = ["fire", "fire & rescue"].includes(type) ? "fire_safety" : "health";
  if (["police", "crime", "threat", "crime or threat"].includes(type) || incident?.requires_verification) return [];
  const declined = new Set((incident?.responder_declined_ids || []).map(String));
  const volunteers = await Volunteer.find({
    role: "volunteer",
    email_verified: true,
    approval_status: "approved",
    is_online: true,
    approved_skills: requiredSkill,
    agency_id: incident.agency_id,
  }).select("_id lat lng").lean();
  return volunteers
    .filter((volunteer) => {
      if (declined.has(String(volunteer._id))) return false;
      if (volunteer.lat == null || volunteer.lng == null) return false;
      return haversineKm(Number(incident.lat), Number(incident.lng), Number(volunteer.lat), Number(volunteer.lng)) <= Number(incident.volunteer_radius_km || 5);
    })
    .map((volunteer) => volunteerRoom(volunteer._id));
};

const emitIncidentEvent = (eventName, incident, { incidentId } = {}) => {
  const ioInstance = getIO();
  const maskedIncident = incident
    ? { ...incident, reporter_phone: maskPhone(incident.reporter_phone) }
    : incident;

  if (incident?.agency_id) {
    ioInstance.to(agencyRoom(incident.agency_id)).emit(eventName, incident);
  } else {
    ioInstance.to(TEAM_PRIVILEGED_ROOM).emit(eventName, incident);
  }
  ioInstance.to(SUPER_ADMIN_ROOM).emit(eventName, incident);

  if (incidentId) {
    ioInstance.to(incidentRoom(incidentId)).emit(eventName, maskedIncident);
  }
  if (eventName === "new-incident" && incident) {
    eligibleVolunteerRooms(incident)
      .then((rooms) => { if (rooms.length) ioInstance.to(rooms).emit(eventName, maskedIncident); })
      .catch((err) => console.error("Volunteer socket targeting failed:", err.message));
  }
};

const emitToTeam = (eventName, payload) => {
  const ioInstance = getIO();
  if (payload?.agency_id) {
    ioInstance.to(agencyRoom(payload.agency_id)).emit(eventName, payload);
  }
  ioInstance.to(SUPER_ADMIN_ROOM).emit(eventName, payload);
};

const emitToIncident = (incidentId, eventName, payload) => {
  const ioInstance = getIO();
  ioInstance.to(incidentRoom(incidentId)).emit(eventName, payload);
};

const emitToVolunteer = (userId, eventName, payload) => {
  getIO().to(volunteerRoom(userId)).emit(eventName, payload);
};

const emitToTeamAndIncident = (incidentId, eventName, payload) => {
  const ioInstance = getIO();
  ioInstance.to(incidentRoom(incidentId)).emit(eventName, payload);
  Incident.findById(incidentId).select("agency_id").lean().then((incident) => {
    const room = incident?.agency_id ? agencyRoom(incident.agency_id) : TEAM_PRIVILEGED_ROOM;
    ioInstance.to(room).emit(eventName, payload);
    ioInstance.to(SUPER_ADMIN_ROOM).emit(eventName, payload);
  }).catch((err) => console.error("Scoped socket event lookup failed:", err.message));
};
module.exports = {
  init,
  configureRedisAdapter,
  getIO,
  emitIncidentEvent,
  emitToTeam,
  emitToIncident,
  emitToVolunteer,
  emitToTeamAndIncident,
  TEAM_PRIVILEGED_ROOM,
  TEAM_VOLUNTEER_ROOM,
  SUPER_ADMIN_ROOM,
  agencyRoom,
  volunteerRoom,
  incidentRoom,
};
