require("dotenv").config();
const { connectDB, mongoose } = require("../lib/mongodb");
const { User, Agency, Hospital, Facility } = require("../models");

const parseArgs = () => Object.fromEntries(process.argv.slice(2).flatMap((arg) => {
  const match = arg.match(/^--([^=]+)=(.*)$/);
  return match ? [[match[1], match[2]]] : [];
}));

const run = async () => {
  const args = parseArgs();
  await connectDB();
  const defaultAgency = args["default-agency-id"]
    ? await Agency.findById(args["default-agency-id"])
    : await Agency.findOne({ status: "active", type: "health" });

  let migrated = 0;
  for await (const user of User.find().cursor()) {
    const updates = {
      email: String(user.email || "").trim().toLowerCase(),
      email_verified: true,
      email_verified_at: user.email_verified_at || new Date(),
      status: user.is_active === false ? "suspended" : "active",
    };
    if (user.role === "admin") updates.role = "super_admin";
    if (user.role === "dispatcher" && !user.agency_id && defaultAgency) {
      updates.agency_id = defaultAgency._id;
    }
    await User.collection.updateOne({ _id: user._id }, { $set: updates });
    migrated += 1;
  }

  const facilityAgencyId = args["facility-agency-id"] || defaultAgency?._id;
  let facilitiesMigrated = 0;
  if (facilityAgencyId) {
    for await (const hospital of Hospital.find().cursor()) {
      await Facility.updateOne(
        { agency_id: facilityAgencyId, name: hospital.name },
        {
          $set: {
            agency_id: facilityAgencyId,
            name: hospital.name,
            lat: hospital.lat,
            lng: hospital.lng,
            contact: hospital.contact,
            capacity: hospital.capacity,
            available_beds: hospital.available_beds,
            capacity_updated_at: hospital.beds_updated_at,
          },
        },
        { upsert: true },
      );
      facilitiesMigrated += 1;
    }
  }

  console.log(`Migrated ${migrated} user roles/emails and ${facilitiesMigrated} legacy hospital records.`);
  await mongoose.disconnect();
};

run().catch(async (err) => {
  console.error("Role/data migration failed:", err.message);
  if (mongoose.connection.readyState) await mongoose.disconnect();
  process.exitCode = 1;
});
