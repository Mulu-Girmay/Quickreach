const request = require("supertest");
const { connect, clearDatabase, closeDatabase } = require("./helpers/db");
const { buildApp, createUser } = require("./helpers/testApp");
const { getIO } = require("../src/sockets/io");
const { Agency, Facility, Incident, IncidentEvent, AuditLog, User } = require("../src/models");
const { getEmailPreviews, clearEmailPreviews } = require("../src/integrations/mailer");
const { issueTokenPair } = require("../src/lib/auth");

let app;

beforeAll(async () => {
  await connect();
  ({ app } = buildApp());
});

beforeEach(async () => {
  await clearDatabase();
  clearEmailPreviews();
});

afterAll(async () => {
  getIO().close();
  await closeDatabase();
});

const makeAgency = (name, type, overrides = {}) => Agency.create({
  name,
  type,
  status: "active",
  coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 20 },
  ...overrides,
});

const addFacility = (agencyId, name, lat = 9.03, lng = 38.75) => Facility.create({
  agency_id: agencyId,
  name,
  lat,
  lng,
  capacity: 100,
  available_beds: 40,
  capacity_updated_at: new Date(),
});

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

const latestEmail = async () => {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const messages = getEmailPreviews();
    if (messages.length) return messages[messages.length - 1];
    await nextTurn();
  }
  throw new Error("No local email preview was generated");
};

const tokenFromEmail = (message) => {
  const match = message.text.match(/[?&]token=([^\s&]+)/);
  if (!match) throw new Error("Email message did not include an action token");
  return decodeURIComponent(match[1]);
};

const createIncident = (key = `phase1-${Date.now()}`) =>
  request(app).post("/api/incidents/public").send({
    type: "Medical",
    lat: 9.03,
    lng: 38.75,
    reporter_phone: "+251911123456",
    client_request_id: key,
  });

describe("Phase 1 agencies and account lifecycle", () => {
  test("serves public coverage areas only for active agencies", async () => {
    await makeAgency("Active Health", "health", {
      coverage: { center: { lat: 9.03, lng: 38.75 }, radius_km: 15, sub_cities: ["Bole", "Yeka"] },
    });
    await makeAgency("Suspended Fire", "fire", {
      status: "suspended",
      coverage: { center: { lat: 9.01, lng: 38.74 }, radius_km: 15, sub_cities: ["HiddenArea"] },
    });

    const response = await request(app).get("/api/agencies/public-areas");
    expect(response.status).toBe(200);
    expect(response.body.areas.map((area) => area.value)).toEqual(["Bole", "Yeka"]);
    expect(response.body.agencies).toHaveLength(1);
  });

  test("scopes dispatcher lists and incident detail to one agency", async () => {
    const health = await makeAgency("Health Agency", "health");
    const fire = await makeAgency("Fire Agency", "fire");
    await addFacility(health._id, "Health Facility");
    await addFacility(fire._id, "Fire Facility");
    const healthDispatcher = await createUser({ role: "dispatcher", agency_id: health._id });
    const fireDispatcher = await createUser({ role: "dispatcher", agency_id: fire._id });
    const admin = await createUser({ role: "super_admin" });

    const created = await createIncident("agency-scope");
    expect(created.status).toBe(200);
    expect(String((await Incident.findById(created.body.incidentId)).agency_id)).toBe(String(health._id));

    const healthList = await request(app).get("/api/incidents/")
      .set("Authorization", `Bearer ${healthDispatcher.token}`);
    const fireList = await request(app).get("/api/incidents/")
      .set("Authorization", `Bearer ${fireDispatcher.token}`);
    expect(healthList.body.incidents).toHaveLength(1);
    expect(fireList.body.incidents).toHaveLength(0);

    const forbidden = await request(app).get(`/api/incidents/${created.body.incidentId}`)
      .set("Authorization", `Bearer ${fireDispatcher.token}`);
    expect(forbidden.status).toBe(403);
    const readOnlyAdmin = await request(app).patch(`/api/incidents/${created.body.incidentId}/status`)
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ status: "Dispatched" });
    expect(readOnlyAdmin.status).toBe(403);
  });

  test("creates a scoped facility and rejects cross-agency edits", async () => {
    const health = await makeAgency("Facility Health", "health");
    const fire = await makeAgency("Facility Fire", "fire");
    const healthDispatcher = await createUser({ role: "dispatcher", agency_id: health._id });
    const fireDispatcher = await createUser({ role: "dispatcher", agency_id: fire._id });

    const created = await request(app)
      .post(`/api/agencies/${health._id}/facilities`)
      .set("Authorization", `Bearer ${healthDispatcher.token}`)
      .send({ name: "Central Clinic", lat: 9.03, lng: 38.75, capacity: 80, available_beds: 24 });
    expect(created.status).toBe(201);
    expect(created.body.facility.capacity_updated_at).toBeTruthy();

    const crossAgency = await request(app)
      .patch(`/api/agencies/facilities/${created.body.facility._id}`)
      .set("Authorization", `Bearer ${fireDispatcher.token}`)
      .send({ available_beds: 0 });
    expect(crossAgency.status).toBe(403);
    expect(await AuditLog.countDocuments({ action: "facility.created" })).toBe(1);
  });

  test("hands an incident to another agency and records the timeline event", async () => {
    const health = await makeAgency("Handoff Health", "health");
    const fire = await makeAgency("Handoff Fire", "fire");
    await addFacility(health._id, "Health Hub");
    const dispatcher = await createUser({ role: "dispatcher", agency_id: health._id });
    const created = await createIncident("handoff-flow");

    const handoff = await request(app)
      .post(`/api/incidents/${created.body.incidentId}/handoff`)
      .set("Authorization", `Bearer ${dispatcher.token}`)
      .send({ agency_id: fire._id, reason: "Fire response requested" });
    expect(handoff.status).toBe(200);
    expect(String(handoff.body.incident.agency_id)).toBe(String(fire._id));
    expect(handoff.body.incident.handoffs).toHaveLength(1);
    expect(await IncidentEvent.exists({ incident_id: created.body.incidentId, type: "incident.handed_off" })).toBeTruthy();
  });

  test("requires email verification before an account can be approved or go online", async () => {
    const agency = await makeAgency("Volunteer Health", "health");
    const dispatcher = await createUser({ role: "dispatcher", agency_id: agency._id });
    const registered = await request(app).post("/api/auth/register").send({
      email: "  New.Volunteer@Example.COM ",
      password: "safe-password-123",
      name: "New Volunteer",
      skills: ["health"],
    });
    expect(registered.status).toBe(201);
    const volunteer = await User.findOne({ email: "new.volunteer@example.com" });
    expect(volunteer.email_verified).toBe(false);
    expect(volunteer.status).toBe("unverified");

    const approval = await request(app).patch(`/api/volunteers/${volunteer._id}/approval`)
      .set("Authorization", `Bearer ${dispatcher.token}`)
      .send({ approval_status: "approved" });
    expect(approval.status).toBe(403);

    const token = tokenFromEmail(await latestEmail());
    const verified = await request(app).post("/api/auth/verify-email").send({ token });
    expect(verified.status).toBe(200);
    expect(verified.body.user.email_verified).toBe(true);
    expect((await request(app).post("/api/auth/verify-email").send({ token })).status).toBe(400);

    const accepted = await request(app).patch(`/api/volunteers/${volunteer._id}/approval`)
      .set("Authorization", `Bearer ${dispatcher.token}`)
      .send({ approval_status: "approved" });
    expect(accepted.status).toBe(200);
    expect(accepted.body.volunteer.approved_skills).toContain("health");
  });

  test("sends dispatcher invitations without setting a default password", async () => {
    const agency = await makeAgency("Invite Agency", "health");
    const admin = await createUser({ role: "super_admin" });
    const response = await request(app).post("/api/admin/dispatchers")
      .set("Authorization", `Bearer ${admin.token}`)
      .send({ email: "invite@example.com", name: "Invited Dispatcher", agency_id: agency._id });
    expect(response.status).toBe(201);
    expect(response.body.user.status).toBe("unverified");
    const invited = await User.findOne({ email: "invite@example.com" });
    expect(invited.password).toBeUndefined();
    expect(String(invited.agency_id)).toBe(String(agency._id));

    const invitationToken = tokenFromEmail(await latestEmail());
    const activated = await request(app).post("/api/auth/activate")
      .send({ token: invitationToken, password: "invite-password-123" });
    expect(activated.status).toBe(200);
    expect(activated.body.user.email_verified).toBe(true);
    expect((await request(app).post("/api/auth/activate")
      .send({ token: invitationToken, password: "invite-password-123" })).status).toBe(400);
  });

  test("password reset is single-use and revokes existing refresh tokens", async () => {
    const user = await User.create({
      name: "Reset User",
      email: "reset@example.com",
      password: "old-password-123",
      role: "citizen",
      email_verified: true,
      status: "active",
      is_active: true,
    });
    const existingTokens = await issueTokenPair(user);
    const requested = await request(app).post("/api/auth/forgot-password").send({ email: user.email });
    expect(requested.status).toBe(200);
    const resetToken = tokenFromEmail(await latestEmail());

    const reset = await request(app).post("/api/auth/reset-password")
      .send({ token: resetToken, password: "new-password-456" });
    expect(reset.status).toBe(200);
    expect((await request(app).post("/api/auth/reset-password")
      .send({ token: resetToken, password: "new-password-456" })).status).toBe(400);
    expect((await request(app).post("/api/auth/refresh")
      .send({ refreshToken: existingTokens.refreshToken })).status).toBe(401);
  });

  test("resend verification returns a neutral response for registered and unknown email", async () => {
    const known = await User.create({
      name: "Unverified User",
      email: "neutral@example.com",
      password: "safe-password-123",
      role: "citizen",
      email_verified: false,
      status: "unverified",
    });
    expect(known).toBeTruthy();
    const knownResponse = await request(app).post("/api/auth/resend-verification").send({ email: known.email });
    const unknownResponse = await request(app).post("/api/auth/resend-verification").send({ email: "missing@example.com" });
    expect(knownResponse.status).toBe(200);
    expect(unknownResponse.status).toBe(200);
    expect(knownResponse.body).toEqual(unknownResponse.body);
  });
});
