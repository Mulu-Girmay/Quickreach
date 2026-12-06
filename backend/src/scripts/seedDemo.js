require("dotenv").config();
const bcrypt = require("bcryptjs");
const { connectDB, mongoose } = require("../lib/mongodb");
const { User, Agency, Facility, Settings } = require("../models");
const defaults = require("../config/defaults");

const DEMO_CENTRE = { lat: 9.03, lng: 38.75 };
const SUPER_ADMIN_DEMO = { email: "super@gmail.com", name: "Demo Super Admin", password: "super123" };
const RETIRED_DEMO_EMAILS = [
  "superadmin@quickreach.local",
  "health.dispatcher@quickreach.local",
  "fire.dispatcher@quickreach.local",
  "police.dispatcher@quickreach.local",
  "citizen@quickreach.local",
  "health.volunteer@quickreach.local",
  "fire.volunteer@quickreach.local",
];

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
  await connectDB();

  const seededAgencies = await Promise.all([
    seedAgency({ name: "Demo Addis Health Agency", type: "health", callTaker: true, facilityName: "Demo Central Health Facility", lat: 9.03, lng: 38.75 }),
    seedAgency({ name: "Demo Addis Fire Agency", type: "fire", callTaker: false, facilityName: "Demo Central Fire Station", lat: 9.02, lng: 38.74 }),
    seedAgency({ name: "Demo Addis Police Agency", type: "police", callTaker: false, facilityName: "Demo Central Police Station", lat: 9.04, lng: 38.76 }),
  ]);
  const [health] = seededAgencies;

  const globalSettings = { ...defaults, call_taker_agency_id: health.agency._id };
  await Settings.findOneAndUpdate({ key: "global" }, { $set: { values: globalSettings } }, { upsert: true, new: true });

  const conflictingAccount = await User.findOne({ email: SUPER_ADMIN_DEMO.email }).select("role").lean();
  if (conflictingAccount && conflictingAccount.role !== "super_admin") {
    throw new Error("super@gmail.com already belongs to a non-super-admin account; choose a different demo email before seeding.");
  }
  await User.deleteMany({ email: { $in: RETIRED_DEMO_EMAILS } });
  await seedAccount({ ...SUPER_ADMIN_DEMO, role: "super_admin" });

  console.log("Seeded demo Addis Ababa agencies and facilities, removed legacy demo accounts, and created super@gmail.com.");
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error("Demo seeding failed:", err.message);
  if (mongoose.connection.readyState) await mongoose.disconnect();
  process.exitCode = 1;
});
