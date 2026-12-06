const request = require("supertest");
const { connect, clearDatabase, closeDatabase } = require("./helpers/db");
const { buildApp, createUser } = require("./helpers/testApp");
const { getIO } = require("../src/sockets/io");
const { Incident, IncidentEvent, AuditLog, Agency } = require("../src/models");
const { computeTriageScore } = require("../src/modules/incidents/triage");

let app;
beforeAll(async () => { await connect(); ({ app } = buildApp()); });
beforeEach(clearDatabase);
afterAll(async () => { getIO().close(); await closeDatabase(); });

const report = (overrides = {}) => request(app).post("/api/incidents/public").send({
  type: "Medical", lat: 9.03, lng: 38.75, reporter_phone: "+251911222333", client_request_id: `phase3-${Math.random()}`,
  ...overrides,
});

describe("Phase 3 triage and live incident flow", () => {
  test("scores category, critical answers, duplicate reports, and reporter history", () => {
    expect(computeTriageScore({ type: "Medical" })).toBe(3);
    expect(computeTriageScore({ type: "Medical", answers: { breathing: "no" } })).toBe(5);
    expect(computeTriageScore({ type: "Medical", duplicateCount: 4, reporterHistoryCount: 3 })).toBe(5);
  });

  test("merges same-category reports within 200m and five minutes with a separate reporter token", async () => {
    const first = await report({ client_request_id: "phase3-duplicate-first" });
    const second = await report({ client_request_id: "phase3-duplicate-second", reporter_phone: "+251911444555", lat: 9.031 });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(String(second.body.incidentId)).toBe(String(first.body.incidentId));
    expect(second.body.incident_access_token).not.toBe(first.body.incident_access_token);
    expect(await Incident.countDocuments()).toBe(1);
    expect((await Incident.findById(first.body.incidentId)).duplicate_count).toBe(1);
    const events = await request(app).get(`/api/incidents/${second.body.incidentId}/events`)
      .set("x-incident-token", second.body.incident_access_token);
    expect(events.status).toBe(200);
    expect(events.body.events.some((event) => event.type === "incident.duplicate_merged")).toBe(true);
  });

  test("uses critical answers and records dispatcher triage overrides", async () => {
    const created = await report({ client_request_id: "phase3-triage", triage_answers: { breathing: "no" } });
    expect(created.body.incident.triage_score).toBe(5);
    const { token } = await createUser({ role: "dispatcher" });
    const changed = await request(app).patch(`/api/incidents/${created.body.incidentId}/triage`)
      .set("Authorization", `Bearer ${token}`).send({ score: 2, reason: "Caller confirmed breathing normally" });
    expect(changed.status).toBe(200);
    expect(changed.body.incident.triage_score).toBe(2);
    expect(await IncidentEvent.exists({ incident_id: created.body.incidentId, type: "incident.triage_overridden" })).toBeTruthy();
    expect(await AuditLog.exists({ action: "incident.triage_overridden" })).toBeTruthy();
  });

  test("supports immediate reporter cancellation and returns only assigned responder tracking", async () => {
    const agency = await Agency.create({
      name: "Tracking Health",
      type: "health",
      status: "active",
      coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 20 },
    });
    const created = await report({ client_request_id: "phase3-tracking" });
    const reporterToken = created.body.incident_access_token;
    const volunteer = await createUser({ email: "tracking-volunteer@example.com", agency_id: agency._id });
    const accepted = await request(app).post(`/api/incidents/${created.body.incidentId}/volunteer-accept`)
      .set("Authorization", `Bearer ${volunteer.token}`);
    expect(accepted.status).toBe(200, JSON.stringify(accepted.body));
    const position = await request(app).post(`/api/incidents/${created.body.incidentId}/responder-location`)
      .set("Authorization", `Bearer ${volunteer.token}`).send({ lat: 9.04, lng: 38.76 });
    expect(position.status).toBe(200);
    const tracking = await request(app).get(`/api/incidents/${created.body.incidentId}/responder`)
      .set("x-incident-token", reporterToken);
    expect(tracking.status).toBe(200);
    expect(tracking.body.responder.name).toBe(volunteer.user.name);
    expect(tracking.body.responder.lat).toBe(9.04);

    const cancelled = await request(app).post(`/api/incidents/${created.body.incidentId}/cancel`)
      .set("x-incident-token", reporterToken).send({ reason: "no_longer_needed" });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.incident.status).toBe("Cancelled");
  });

  test("a volunteer can accept after dispatcher acknowledgement and a decliner is not offered again", async () => {
    const agency = await Agency.create({
      name: "Ack Health",
      type: "health",
      status: "active",
      coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 20 },
    });
    const created = await report({ client_request_id: "phase3-ack-accept", reporter_phone: "+251911800001" });
    const dispatcher = await createUser({ role: "dispatcher", agency_id: agency._id });
    const acknowledged = await request(app).post(`/api/incidents/${created.body.incidentId}/acknowledge`)
      .set("Authorization", `Bearer ${dispatcher.token}`);
    expect(acknowledged.status).toBe(200);
    expect(acknowledged.body.incident.status).toBe("Acknowledged");

    const volunteer = await createUser({ email: "declining-volunteer@example.com", agency_id: agency._id });
    const accepted = await request(app).post(`/api/incidents/${created.body.incidentId}/volunteer-accept`)
      .set("Authorization", `Bearer ${volunteer.token}`);
    expect(accepted.status).toBe(200);
    const declined = await request(app).post(`/api/incidents/${created.body.incidentId}/volunteer-decline`)
      .set("Authorization", `Bearer ${volunteer.token}`).send({ reason: "Unable to respond" });
    expect(declined.status).toBe(200);
    expect(declined.body.incident.responder_declined_ids.map(String)).toContain(String(volunteer.user._id));

    const reaccept = await request(app).post(`/api/incidents/${created.body.incidentId}/volunteer-accept`)
      .set("Authorization", `Bearer ${volunteer.token}`);
    expect(reaccept.status).toBe(409);
  });
});
