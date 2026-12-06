require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB, mongoose } = require("../lib/mongodb");
const { User, Agency, Facility, Settings } = require("../models");
const defaults = require("../config/defaults");

const DEMO_CENTRE = { lat: 9.03, lng: 38.75 };
const requireDemoPassword = () => {
  const password = process.env.DEMO_ACCOUNTS_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error("Set DEMO_ACCOUNTS_PASSWORD to a value at least 12 characters long before seeding demo users.");
  }
  return password;
};

const seedAgency = async ({ name, type, callTaker, facilityName, lat, lng }) => {
  const agency = await Agency.findOneAndUpdate(
    { name, type },
    {
      $set: {
        name,
        type,
        status: "active",
        is_call_taker: callTaker,
        coverage: { center: DEMO_CENTRE, radius_km: 20, sub_cities: ["Addis Ababa"] },
        verification_ref: "SIMULATED-DEMO-DATA",
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  const facility = await Facility.findOneAndUpdate(
    { agency_id: agency._id, name: facilityName },
    {
      $set: {
        agency_id: agency._id,
        name: facilityName,
        lat,
        lng,
        contact: "Demo contact — not a real service",
        capacity: type === "health" ? 100 : undefined,
        available_beds: type === "health" ? 55 : undefined,
        capacity_updated_at: new Date(),
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  return { agency, facility };
};

const seedAccount = async ({ email, role, name, password, agencyId, skills = [], approvalStatus }) => {
  const normalizedEmail = email.trim().toLowerCase();
  return User.findOneAndUpdate(
    { email: normalizedEmail },
    {
      $set: {
        email: normalizedEmail,
        role,
        name,
        password: await bcrypt.hash(password, 10),
        agency_id: agencyId || null,
        skills,
        approval_status: approvalStatus || "approved",
        email_verified: true,
        email_verified_at: new Date(),
        status: "active",
        is_active: true,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
};

const run = async () => {
  if (process.env.NODE_ENV === "production") throw new Error("Demo seeding is disabled in production.");
  const password = requireDemoPassword();
  await connectDB();

  const [health, fire, police] = await Promise.all([
    seedAgency({ name: "Demo Addis Health Agency", type: "health", callTaker: true, facilityName: "Demo Central Health Facility", lat: 9.03, lng: 38.75 }),
    seedAgency({ name: "Demo Addis Fire Agency", type: "fire", callTaker: false, facilityName: "Demo Central Fire Station", lat: 9.02, lng: 38.74 }),
    seedAgency({ name: "Demo Addis Police Agency", type: "police", callTaker: false, facilityName: "Demo Central Police Station", lat: 9.04, lng: 38.76 }),
  ]);

  const globalSettings = { ...defaults, call_taker_agency_id: health.agency._id };
  await Settings.findOneAndUpdate({ key: "global" }, { $set: { values: globalSettings } }, { upsert: true, new: true });

  const accountDefinitions = [
    { email: process.env.SUPER_ADMIN_SEED_EMAIL || "superadmin@quickreach.local", role: "super_admin", name: "Demo Super Admin" },
    { email: process.env.HEALTH_DISPATCHER_SEED_EMAIL || "health.dispatcher@quickreach.local", role: "dispatcher", name: "Demo Health Dispatcher", agencyId: health.agency._id },
    { email: process.env.FIRE_DISPATCHER_SEED_EMAIL || "fire.dispatcher@quickreach.local", role: "dispatcher", name: "Demo Fire Dispatcher", agencyId: fire.agency._id },
    { email: process.env.POLICE_DISPATCHER_SEED_EMAIL || "police.dispatcher@quickreach.local", role: "dispatcher", name: "Demo Police Dispatcher", agencyId: police.agency._id },
    { email: process.env.DEMO_CITIZEN_EMAIL || "citizen@quickreach.local", role: "citizen", name: "Demo Citizen" },
    { email: process.env.DEMO_HEALTH_VOLUNTEER_EMAIL || "health.volunteer@quickreach.local", role: "volunteer", name: "Demo Health Volunteer", skills: ["health"] },
    { email: process.env.DEMO_FIRE_VOLUNTEER_EMAIL || "fire.volunteer@quickreach.local", role: "volunteer", name: "Demo Fire Safety Volunteer", skills: ["fire_safety"] },
  ];
  for (const account of accountDefinitions) {
    await seedAccount({ ...account, password });
  }

  console.log("Seeded simulated Addis Ababa agencies, facilities and verified demo accounts.");
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error("Demo seeding failed:", err.message);
  if (mongoose.connection.readyState) await mongoose.disconnect();
  process.exitCode = 1;
});
