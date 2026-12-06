const request = require("supertest");
const { connect, clearDatabase, closeDatabase } = require("./helpers/db");
const { buildApp, createUser } = require("./helpers/testApp");
const { getIO } = require("../src/sockets/io");
const { AbuseIdentity, Incident, IncidentEvent, AuditLog } = require("../src/models");
const { assessIncidentAbuse, hashIdentity, clearAbuseCounterFallback } = require("../src/modules/abuse/counters");
const { issuePhoneVerificationCode, verifyPhoneCode } = require("../src/modules/abuse/phoneVerification");
const { recordFalseAlarmStrike } = require("../src/modules/abuse/strikes");

let app;
beforeAll(async () => { await connect(); ({ app } = buildApp()); });
beforeEach(async () => { await clearDatabase(); clearAbuseCounterFallback(); });
afterAll(async () => { getIO().close(); await closeDatabase(); });

const makeIncident = (phone, id = `abuse-${Math.random()}`, overrides = {}) => request(app).post("/api/incidents/public").send({
  type: "Medical", lat: 9.03, lng: 38.75, reporter_phone: phone, client_request_id: id,
  ...overrides,
});

describe("Phase 4 abuse control and trust", () => {
  test("flags reports four and five, limits the sixth, and never drops the alert", async () => {
    const phone = "+251911700001";
    const reports = [];
    for (let i = 1; i <= 6; i += 1) {
      reports.push(await makeIncident(phone, `abuse-threshold-${i}`));
    }
    expect(reports.every((response) => response.status === 200)).toBe(true);
    expect(reports[0].body.abuse).toBeUndefined();
    expect(reports[3].body.abuse.flags).toContain("verify_by_callback");
    expect(reports[4].body.abuse.form_limited).toBe(false);
    expect(reports[5].body.abuse.form_limited).toBe(true);
    expect(await Incident.countDocuments({ reporter_phone_hash: hashIdentity("251911700001") })).toBe(1);
    expect(await Incident.countDocuments({ duplicate_count: 5 })).toBe(1);
    const merged = await Incident.findOne({ reporter_phone_hash: hashIdentity("251911700001") });
    expect(merged.abuse_flags).toContain("form_rate_limited");
    expect(merged.abuse_counts.find((entry) => entry.kind === "phone").short).toBe(6);
  });

  test("critical answers bypass form restrictions while still accepting the report", async () => {
    const phone = "+251911700002";
    for (let i = 0; i < 6; i += 1) await assessIncidentAbuse({ phone, deviceId: "device-critical", ip: "10.0.0.1" });
    const critical = await assessIncidentAbuse({ phone, deviceId: "device-critical", ip: "10.0.0.1", critical: true });
    expect(critical.criticalBypass).toBe(true);
    expect(critical.formLimited).toBe(false);
    expect(critical.flags).toEqual([]);
    const accepted = await makeIncident(phone, "critical-bypass", { triage_answers: { breathing: "no" } });
    expect(accepted.status).toBe(200);
  });

  test("phone verification code is single-use and marks the phone verified", async () => {
    const phone = "+251911700003";
    const phoneHash = hashIdentity("251911700003");
    const pending = await Incident.create({
      type: "Medical", lat: 9.03, lng: 38.75, reporter_phone: phone,
      reporter_phone_hash: phoneHash, reporter_phone_hashes: [phoneHash],
      requires_verification: true, abuse_flags: ["phone_verification_required"],
    });
    const wrongAttemptCode = await issuePhoneVerificationCode(phone);
    expect(await verifyPhoneCode(phone, wrongAttemptCode === "000000" ? "000001" : "000000")).toBe(false);
    const code = await issuePhoneVerificationCode(phone);
    expect(await verifyPhoneCode(phone, code)).toBe(true);
    expect(await verifyPhoneCode(phone, code)).toBe(false);
    const profile = await AbuseIdentity.findOne({ phone_hash: phoneHash });
    expect(profile.phone_verified).toBe(true);
    expect((await Incident.findById(pending._id)).requires_verification).toBe(false);
    expect(await IncidentEvent.exists({ incident_id: pending._id, type: "incident.phone_verified" })).toBeTruthy();
  });

  test("only dispatcher-confirmed false alarms add strikes and super admins can lift review restrictions", async () => {
    const phone = "+251911700004";
    const reporter = await createUser({ role: "citizen", phone, phone_hash: hashIdentity("251911700004") });
    const dispatcher = await createUser({ role: "dispatcher" });
    const created = await makeIncident(phone, "false-alarm-flow");
    const dismissedByReporter = await request(app).post(`/api/incidents/${created.body.incidentId}/cancel`)
      .set("x-incident-token", created.body.incident_access_token).send({ reason: "false_alarm" });
    expect(dismissedByReporter.status).toBe(200);
    expect((await AbuseIdentity.findOne({ phone_hash: hashIdentity("251911700004") }))?.strikes || []).toHaveLength(0);

    const another = await makeIncident(phone, "false-alarm-confirmed");
    const confirmed = await request(app).post(`/api/incidents/${another.body.incidentId}/cancel`)
      .set("Authorization", `Bearer ${dispatcher.token}`).send({ reason: "false_alarm", note: "Dispatcher confirmed no emergency" });
    expect(confirmed.status).toBe(200);
    expect((await AbuseIdentity.findOne({ phone_hash: hashIdentity("251911700004") })).strikes).toHaveLength(1);
    expect(await AuditLog.exists({ action: "abuse.false_alarm_strike_added" })).toBeTruthy();

    const identity = await AbuseIdentity.findOne({ phone_hash: hashIdentity("251911700004") });
    identity.needs_review = true;
    identity.review_reason = "test review";
    identity.restriction = { level: "form_limited", reason: "test", until: new Date(Date.now() + 10000) };
    identity.form_restricted_until = identity.restriction.until;
    identity.user_ids = [reporter.user._id];
    await identity.save();
    const admin = await createUser({ role: "super_admin" });
    const queue = await request(app).get("/api/admin/review").set("Authorization", `Bearer ${admin.token}`);
    expect(queue.status).toBe(200);
    expect(queue.body.review.some((row) => String(row._id) === String(identity._id))).toBe(true);
    const lift = await request(app).patch(`/api/admin/review/${identity._id}`)
      .set("Authorization", `Bearer ${admin.token}`).send({ action: "lift_restrictions", reason: "Verified reporter identity with support" });
    expect(lift.status).toBe(200);
    expect((await AbuseIdentity.findById(identity._id)).needs_review).toBe(false);
    expect((await AbuseIdentity.findById(identity._id)).restriction).toBeNull();
  });

  test("expired strikes are removed before thresholds are applied", async () => {
    const phone = "+251911700005";
    const profile = await AbuseIdentity.create({ phone_hash: hashIdentity("251911700005"), strikes: [{ at: new Date(Date.now() - 100 * 86400000) }] });
    const incident = await Incident.create({ type: "Medical", lat: 9.03, lng: 38.75, reporter_phone: phone });
    const outcome = await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Confirmed by dispatch" });
    expect(outcome.strikes).toBe(1);
    expect((await AbuseIdentity.findById(profile._id)).strikes).toHaveLength(1);
  });

  test("strike thresholds apply verification durations and review at five within ninety days", async () => {
    const phone = "+251911700006";
    const incident = await Incident.create({ type: "Medical", lat: 9.03, lng: 38.75, reporter_phone: phone });
    const one = await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Dispatcher confirmed" });
    const two = await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Dispatcher confirmed" });
    expect(one.strikes).toBe(1);
    expect(two.restriction.level).toBe("verification_required");
    expect(new Date(two.restriction.until).getTime() - Date.now()).toBeGreaterThan(23 * 3600000);
    await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Dispatcher confirmed" });
    const third = await AbuseIdentity.findOne({ phone_hash: hashIdentity("251911700006") });
    expect(third.restriction.level).toBe("phone_verification_required");
    expect(new Date(third.restriction.until).getTime() - Date.now()).toBeGreaterThan(6 * 86400000);
    await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Dispatcher confirmed" });
    const fifth = await recordFalseAlarmStrike({ reporterPhone: phone, incident, reason: "Dispatcher confirmed" });
    expect(fifth.needsReview).toBe(true);
    expect(fifth.restriction.level).toBe("form_limited");
    expect(fifth.strikes).toBe(5);
  });
});
