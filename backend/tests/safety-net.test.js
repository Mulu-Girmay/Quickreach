const request = require("supertest");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { connect, clearDatabase, closeDatabase } = require("./helpers/db");
const { buildApp, createUser } = require("./helpers/testApp");
const { getIO } = require("../src/sockets/io");
const { Incident, Volunteer, Agency } = require("../src/models");

let app;

beforeAll(async () => {
  await connect();
  ({ app } = buildApp());
});

afterEach(async () => clearDatabase());

afterAll(async () => {
  getIO().close();
  await closeDatabase();
});

const reportIncident = async (clientRequestId = `request-${Date.now()}`) =>
  request(app).post("/api/incidents/public").send({
    type: "Medical",
    lat: 9.03,
    lng: 38.75,
    reporter_phone: "+251911000001",
    client_request_id: clientRequestId,
  });

describe("Phase 0 safety net", () => {
  test("creates an incident and returns the existing incident for a retry", async () => {
    const requestId = "same-client-request";
    const first = await reportIncident(requestId);
    const retry = await reportIncident(requestId);

    expect(first.status).toBe(200);
    expect(retry.status).toBe(200);
    expect(String(retry.body.incidentId)).toBe(String(first.body.incidentId));
    expect(await Incident.countDocuments({ client_request_id: requestId })).toBe(1);
  });

  test("enforces valid incident status transitions", async () => {
    const created = await reportIncident("status-flow");
    const { token } = await createUser({ role: "dispatcher" });
    const incidentId = created.body.incidentId;

    const skipAhead = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "Resolved" });
    expect(skipAhead.status).toBe(400);

    const dispatched = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "Dispatched" });
    expect(dispatched.status).toBe(200);

    const enRoute = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "En route" });
    expect(enRoute.status).toBe(200);
    const onScene = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "On scene" });
    expect(onScene.status).toBe(200);
    const resolved = await request(app)
      .patch(`/api/incidents/${incidentId}/status`)
      .set("Authorization", `Bearer ${token}`)
      .send({ status: "Resolved", outcome: "treated", note: "Patient checked by responder" });
    expect(resolved.status).toBe(200);
  });

  test("allows only one volunteer to accept an incident", async () => {
    const agency = await Agency.create({
      name: "Health Agency",
      type: "health",
      status: "active",
      coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 20 },
    });
    const created = await reportIncident("accept-race");
    const [firstVolunteer, secondVolunteer] = await Promise.all([
      createUser({ email: "one@example.com", agency_id: agency._id }),
      createUser({ email: "two@example.com", agency_id: agency._id }),
    ]);

    const accept = (token) =>
      request(app)
        .post(`/api/incidents/${created.body.incidentId}/volunteer-accept`)
        .set("Authorization", `Bearer ${token}`);
    const results = await Promise.all([
      accept(firstVolunteer.token),
      accept(secondVolunteer.token),
    ]);

    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const incident = await Incident.findById(created.body.incidentId);
    expect(incident.assigned_volunteer_id).toBeTruthy();
    expect(
      [String(firstVolunteer.user._id), String(secondVolunteer.user._id)],
    ).toContain(String(incident.assigned_volunteer_id));
    expect(await Volunteer.countDocuments({ role: "volunteer" })).toBe(2);
  });

  test("walks a USSD caller through the menu state machine", async () => {
    const sessionId = "ussd-flow-1";
    const call = (text) =>
      request(app).post("/ussd").send({
        sessionId,
        phoneNumber: "+251911000002",
        text,
      });

    expect((await call("")).text).toContain("Welcome to QuickReach Emergency");
    expect((await call("1")).text).toContain("Choose Location");
    expect((await call("1*2")).text).toContain("Confirm Medical request at Bole");
    expect(await Incident.countDocuments({ reporter_phone: /USSD/ })).toBe(1);
    expect((await call("1*2*1")).text).toContain("END Help is coming");
    expect(await Incident.countDocuments({ reporter_phone: /USSD/ })).toBe(1);
  });

  test("serves incident events since a timestamp and accepts reporter location refinements", async () => {
    const created = await reportIncident("phase2-location");
    const eventList = await request(app)
      .get(`/api/incidents/${created.body.incidentId}/events?since=2000-01-01T00:00:00.000Z`)
      .set("x-incident-token", created.body.incident_access_token);
    expect(eventList.status).toBe(200);
    expect(eventList.body.events.some((event) => event.type === "incident.created")).toBe(true);

    const updated = await request(app)
      .post(`/api/incidents/${created.body.incidentId}/location`)
      .set("x-incident-token", created.body.incident_access_token)
      .send({ lat: 9.04, lng: 38.76, location_source: "gps_refinement", location_accuracy: 12 });
    expect(updated.status).toBe(200);
    expect(updated.body.incident.location_source).toBe("gps_refinement");
    expect(updated.body.incident.location_accuracy).toBe(12);
  });

  test("dispatcher acknowledgement records a timestamp and blocks repeat acknowledgement", async () => {
    const created = await reportIncident("phase2-ack");
    const { token } = await createUser({ role: "dispatcher" });
    const ack = () => request(app)
      .post(`/api/incidents/${created.body.incidentId}/acknowledge`)
      .set("Authorization", `Bearer ${token}`);
    expect((await ack()).status).toBe(200);
    expect((await Incident.findById(created.body.incidentId)).acknowledged_at).toBeTruthy();
    expect((await ack()).status).toBe(409);
  });

  test("requires privileged access for online volunteer location data", async () => {
    await Volunteer.create({
      name: "Online volunteer",
      email: "online@example.com",
      role: "volunteer",
      approval_status: "approved",
      approved_skills: ["health"],
      skills: ["health"],
      email_verified: true,
      is_online: true,
      lat: 9.03,
      lng: 38.75,
    });

    expect((await request(app).get("/api/volunteers/online")).status).toBe(401);
    const { token: volunteerToken } = await createUser({ email: "reader@example.com" });
    expect(
      (
        await request(app)
          .get("/api/volunteers/online")
          .set("Authorization", `Bearer ${volunteerToken}`)
      ).status,
    ).toBe(403);

    const { token: dispatcherToken } = await createUser({
      email: "dispatcher@example.com",
      role: "super_admin",
    });
    const allowed = await request(app)
      .get("/api/volunteers/online")
      .set("Authorization", `Bearer ${dispatcherToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.body.volunteers).toHaveLength(1);
  });

  test("rotates refresh tokens and rejects reuse or logout revocation", async () => {
    const registered = await request(app).post("/api/auth/register").send({
      name: "Refresh Test",
      email: "refresh@example.com",
      password: "test-password-123",
    });
    expect(registered.status).toBe(201);
    expect(registered.body.token).toBeTruthy();
    expect(registered.body.refreshToken).toBeTruthy();
    const accessClaims = jwt.decode(registered.body.token);
    expect(accessClaims.exp - accessClaims.iat).toBe(15 * 60);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: registered.body.refreshToken });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.token).toBeTruthy();
    expect(refreshed.body.refreshToken).not.toBe(registered.body.refreshToken);

    const replay = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: registered.body.refreshToken });
    expect(replay.status).toBe(401);

    await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: refreshed.body.refreshToken });
    const afterLogout = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: refreshed.body.refreshToken });
    expect(afterLogout.status).toBe(401);
  });

  test("reports database, Redis and queue health", async () => {
    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    expect(health.body.checks.mongodb.status).toBe("connected");
    expect(health.body.checks.redis.status).toBe("disconnected");
    expect(health.body.checks.queues.incidentSms).toBeNull();
    expect(mongoose.connection.readyState).toBe(1);
  });

  test("does not include reporter rankings in analytics", async () => {
    const agency = await Agency.create({
      name: "Analytics Agency",
      type: "health",
      status: "active",
      coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 20 },
    });
    const { token } = await createUser({ role: "dispatcher", agency_id: agency._id });
    const response = await request(app)
      .get("/api/analytics/overview")
      .set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty("top_reporters");
  });

  test("authenticates browser sessions with httpOnly cookies and enforces CSRF protection", async () => {
    const registered = await request(app).post("/api/auth/register").send({
      name: "Cookie User",
      email: "cookie-auth@example.com",
      password: "test-password-123",
    });
    expect(registered.status).toBe(201);
    const setCookies = registered.headers["set-cookie"] || [];
    expect(setCookies.some((c) => c.startsWith("quickreach_access_token=") && c.includes("HttpOnly"))).toBe(true);
    expect(setCookies.some((c) => c.startsWith("quickreach_refresh_token=") && c.includes("HttpOnly"))).toBe(true);
    const csrfCookie = setCookies.find((c) => c.startsWith("quickreach_csrf_token="));
    expect(csrfCookie).toBeTruthy();
    const csrfToken = csrfCookie.split(";")[0].split("=")[1];
    const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");

    const me = await request(app).get("/api/auth/me").set("Cookie", cookieHeader);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe("cookie-auth@example.com");

    const blockedRefresh = await request(app).post("/api/auth/refresh").set("Cookie", cookieHeader);
    expect(blockedRefresh.status).toBe(403);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .set("Cookie", cookieHeader)
      .set("x-csrf-token", csrfToken);
    expect(refreshed.status).toBe(200);
    const refreshedCookies = (refreshed.headers["set-cookie"] || []).map((c) => c.split(";")[0]).join("; ");
    const nextCsrf = (refreshed.headers["set-cookie"] || []).find((c) => c.startsWith("quickreach_csrf_token=")).split(";")[0].split("=")[1];

    const loggedOut = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", refreshedCookies)
      .set("x-csrf-token", nextCsrf);
    expect(loggedOut.status).toBe(200);
    expect((loggedOut.headers["set-cookie"] || []).some((c) => c.startsWith("quickreach_access_token=;") || c.includes("Expires=Thu, 01 Jan 1970"))).toBe(true);
  });
});
