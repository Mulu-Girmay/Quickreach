const bcrypt = require("bcryptjs");
const { connectDB, mongoose } = require("../lib/mongodb");
const { Volunteer } = require("../models");

const ALLOWED_ROLES = ["citizen", "volunteer", "dispatcher", "super_admin"];

const parseArgs = () => {
  const args = {};
  for (const raw of process.argv.slice(2)) {
    const match = raw.match(/^--([^=]+)=(.*)$/);
    if (match) {
      args[match[1]] = match[2];
    }
  }
  return args;
};

const seedUser = async ({
  email,
  password,
  role,
  name,
  forceReset = false,
  agencyId = null,
}) => {
  const normalizedRole = String(role).toLowerCase();
  const displayName = name || email.split("@")[0];

  const existing = await Volunteer.findOne({ email });

  if (existing && !forceReset) {
    console.log(
      `✓ Account "${email}" already exists with role "${existing.role}". Preserving existing credentials (idempotent).`,
    );
    return existing;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await Volunteer.findOneAndUpdate(
    { email },
    {
      $set: {
        name: displayName,
        role: normalizedRole,
        agency_id: agencyId,
        password: hashedPassword,
        approval_status: "approved",
        is_active: true,
        email_verified: true,
        email_verified_at: new Date(),
        status: "active",
      },
    },
    { upsert: true, new: true },
  );

  if (existing) {
    console.log(
      `✓ Updated existing account "${email}" -> role: ${normalizedRole} (credentials reset).`,
    );
  } else {
    console.log(`✓ Created new account "${email}" with role: ${normalizedRole}`);
  }
  console.log({
    id: user._id,
    email: user.email,
    role: user.role,
    name: user.name,
  });
  return user;
};

const run = async () => {
  const args = parseArgs();
  const { email, password, role = "dispatcher", name, agency_id: agencyId, force = false, "reset-password": resetPassword } = args;
  const forceReset = force === "true" || force === true || resetPassword === "true";

  await connectDB();

  if (!email || !password) {
    throw new Error('Usage: npm run create-user -- --email=you@example.com --password=... --role=super_admin|dispatcher --agency_id=...');
  }

  const normalizedRole = String(role).toLowerCase();
  if (!ALLOWED_ROLES.includes(normalizedRole)) {
    console.error(
      `Invalid role "${role}". Must be one of: ${ALLOWED_ROLES.join(", ")}`,
    );
    process.exit(1);
  }

  if (password.length < 8) {
    console.error("Password must be at least 8 characters.");
    process.exit(1);
  }
  if (normalizedRole === "dispatcher" && !agencyId) {
    throw new Error("Dispatcher creation requires --agency_id. Use the invitation API for normal account setup.");
  }

  await seedUser({
    email,
    password,
    role: normalizedRole,
    agencyId,
    name,
    forceReset,
  });

  await mongoose.disconnect();
  process.exit(0);
};

run().catch((err) => {
  console.error("Failed to create/update user:", err.message);
  process.exit(1);
});

