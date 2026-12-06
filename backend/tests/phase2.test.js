jest.mock("../src/services/pushFanout", () => ({
  emitPushToEmergencyTeam: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../src/sockets/io", () => ({
  emitIncidentEvent: jest.fn(),
}));

const { connect, clearDatabase, closeDatabase } = require("./helpers/db");
const { Incident, IncidentEvent } = require("../src/models");
const { getEscalationDelays } = require("../src/modules/escalation/ladder");
const { sweepMissedEscalations } = require("../src/modules/escalation/sweeper");

beforeAll(connect);
beforeEach(clearDatabase);
afterAll(closeDatabase);

describe("Phase 2 escalation recovery", () => {
  test("uses absolute 30/60/120/180 second deadlines and halves high triage", () => {
    expect(getEscalationDelays(2)).toEqual([30000, 60000, 120000, 180000]);
    expect(getEscalationDelays(4)).toEqual([15000, 30000, 60000, 90000]);
  });

  test("Mongo sweeper catches missed steps and claims each step once", async () => {
    const incident = await Incident.create({
      type: "Medical",
      lat: 9.03,
      lng: 38.75,
      reporter_phone: "WEB +251911000001",
      created_at: new Date(Date.now() - 4 * 60 * 1000),
    });

    const firstSweep = await sweepMissedEscalations();
    const secondSweep = await sweepMissedEscalations();
    const refreshed = await Incident.findById(incident._id);
    const events = await IncidentEvent.countDocuments({ incident_id: incident._id, type: "incident.escalated" });

    expect(firstSweep.fired).toBe(4);
    expect(secondSweep.fired).toBe(0);
    expect(refreshed.escalation_steps_fired).toEqual([1, 2, 3, 4]);
    expect(events).toBe(4);
  });
});
