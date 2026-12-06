const { createApp } = require("../../src/app");
const { generateToken } = require("../../src/lib/auth");
const { Volunteer } = require("../../src/models");

const buildApp = () => createApp();

const createUser = async (overrides = {}) => {
  const user = await Volunteer.create({
    name: "Test User",
    email: `user-${Date.now()}-${Math.random().toString(36).slice(2)}@example.com`,
    password: "not-used-by-these-tests",
    role: "volunteer",
    approval_status: "approved",
    approved_skills: ["health"],
    skills: ["health"],
    email_verified: true,
    email_verified_at: new Date(),
    status: "active",
    is_active: true,
    ...overrides,
  });
  return { user, token: generateToken(user) };
};

module.exports = { buildApp, createUser };
