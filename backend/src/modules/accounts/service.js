const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { User, Agency } = require("../../models");
const { enqueueEmail } = require("../../queues/emailQueue");
const { putToken, takeToken, getToken, checkWindowLimit } = require("./tokenStore");
const { revokeAllUserRefreshTokens } = require("../../lib/auth");
const messages = require("../../config/messages");

const TOKEN_TTL = { emailverify: 24 * 60 * 60, invite: 48 * 60 * 60, pwreset: 60 * 60 };
const MIN_PASSWORD_LENGTH = 8;
const normalizeEmail = (email) => String(email || "").trim().toLowerCase();
const createToken = () => crypto.randomBytes(32).toString("base64url");
const frontendBaseUrl = () => (process.env.APP_BASE_URL || "http://localhost:5173").replace(/\/$/, "");
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#39;");

const queueTemplateEmail = async ({ to, name, subjectKey, bodyKey, link, agency }) => {
  const text = messages.renderMessage(bodyKey, { name, link, agency });
  const html = `<p>${escapeHtml(text).replaceAll("\n", "<br>")}</p>`;
  await enqueueEmail({ to, subject: messages.renderMessage(subjectKey), text, html });
};

const sendVerificationEmail = async (user) => {
  const token = createToken();
  await putToken("emailverify", token, user._id, TOKEN_TTL.emailverify);
  const link = `${frontendBaseUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  await queueTemplateEmail({
    to: user.email,
    name: user.name,
    subjectKey: "email.verify.subject",
    bodyKey: "email.verify.body",
    link,
  });
};

const verifyEmail = async (token) => {
  const userId = await takeToken("emailverify", token);
  if (!userId) return null;
  return User.findByIdAndUpdate(
    userId,
    { email_verified: true, email_verified_at: new Date(), status: "active" },
    { new: true },
  );
};

const requestResendVerification = async (email) => {
  const normalized = normalizeEmail(email);
  const minuteAllowed = await checkWindowLimit("email-resend-minute", normalized, 1, 60);
  const hourlyAllowed = await checkWindowLimit("email-resend-hour", normalized, 3, 60 * 60);
  if (!normalized || !minuteAllowed || !hourlyAllowed) return false;
  const user = await User.findOne({ email: normalized, email_verified: false, status: { $ne: "suspended" } });
  if (!user) return false;
  await sendVerificationEmail(user);
  return true;
};

const requestPasswordReset = async (email, ipAddress = "unknown") => {
  const normalized = normalizeEmail(email);
  const [emailAllowed, ipAllowed] = await Promise.all([
    checkWindowLimit("pwreset-email-hour", normalized, 3, 60 * 60),
    checkWindowLimit("pwreset-ip-hour", ipAddress, 3, 60 * 60),
  ]);
  if (!normalized || !emailAllowed || !ipAllowed) return false;
  const user = await User.findOne({ email: normalized, email_verified: true, status: { $ne: "suspended" } });
  if (!user) return false;
  const token = createToken();
  await putToken("pwreset", token, user._id, TOKEN_TTL.pwreset);
  const link = `${frontendBaseUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  await queueTemplateEmail({
    to: user.email,
    name: user.name,
    subjectKey: "email.reset.subject",
    bodyKey: "email.reset.body",
    link,
  });
  return true;
};

const resetPassword = async (token, password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    const error = new Error("Password must be at least 8 characters");
    error.status = 400;
    throw error;
  }
  const userId = await takeToken("pwreset", token);
  if (!userId) return null;
  const user = await User.findByIdAndUpdate(
    userId,
    { password: await bcrypt.hash(password, 10) },
    { new: true },
  );
  if (user) await revokeAllUserRefreshTokens(user._id);
  return user;
};

const inviteDispatcher = async ({ name, email, agencyId, createdBy }) => {
  const normalizedEmail = normalizeEmail(email);
  const agency = await Agency.findById(agencyId);
  if (!agency) {
    const error = new Error("A valid agency is required");
    error.status = 400;
    throw error;
  }
  const user = await User.create({
    name: name || normalizedEmail.split("@")[0],
    email: normalizedEmail,
    role: "dispatcher",
    agency_id: agency._id,
    approval_status: "approved",
    email_verified: false,
    status: "unverified",
    is_active: true,
    created_by: createdBy,
  });
  const token = createToken();
  await putToken("invite", token, user._id, TOKEN_TTL.invite);
  const link = `${frontendBaseUrl()}/activate?token=${encodeURIComponent(token)}`;
  await queueTemplateEmail({
    to: user.email,
    name: user.name,
    subjectKey: "email.invite.subject",
    bodyKey: "email.invite.body",
    link,
    agency: agency.name,
  });
  return user;
};

const resendDispatcherInvite = async (user) => {
  if (!user || user.role !== "dispatcher" || user.email_verified || user.status === "suspended") return false;
  const agency = await Agency.findById(user.agency_id);
  if (!agency) return false;
  const token = createToken();
  await putToken("invite", token, user._id, TOKEN_TTL.invite);
  const link = `${frontendBaseUrl()}/activate?token=${encodeURIComponent(token)}`;
  await queueTemplateEmail({
    to: user.email,
    name: user.name,
    subjectKey: "email.invite.subject",
    bodyKey: "email.invite.body",
    link,
    agency: agency.name,
  });
  return true;
};

const getDispatcherInvitePreview = async (rawToken) => {
  const userId = await getToken("invite", rawToken);
  if (!userId) return null;
  const user = await User.findById(userId).select("name email role agency_id email_verified status").lean();
  if (!user || user.role !== "dispatcher" || user.email_verified || user.status === "suspended") return null;
  const agency = await Agency.findById(user.agency_id).select("name").lean();
  return { name: user.name, email: user.email, role: user.role, agency_name: agency?.name || "Assigned agency" };
};

const activateInvitation = async (token, password) => {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    const error = new Error("Password must be at least 8 characters");
    error.status = 400;
    throw error;
  }
  const userId = await takeToken("invite", token);
  if (!userId) return null;
  return User.findByIdAndUpdate(
    userId,
    {
      password: await bcrypt.hash(password, 10),
      email_verified: true,
      email_verified_at: new Date(),
      status: "active",
      must_change_password: false,
    },
    { new: true },
  );
};

module.exports = {
  TOKEN_TTL,
  normalizeEmail,
  sendVerificationEmail,
  verifyEmail,
  requestResendVerification,
  requestPasswordReset,
  resetPassword,
  inviteDispatcher,
  resendDispatcherInvite,
  getDispatcherInvitePreview,
  activateInvitation,
};
