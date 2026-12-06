const express = require("express");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { User, Agency } = require("../../models");
const {
  issueTokenPair,
  consumeRefreshToken,
  revokeRefreshToken,
  revokeAllUserRefreshTokens,
  authMiddleware,
  setAuthCookies,
  clearAuthCookies,
  parseCookies,
  REFRESH_COOKIE_NAME,
} = require("../../lib/auth");
const { requireRoles } = require("../../middleware/roles");
const { registerLimiter, loginLimiter, phoneVerificationLimiter } = require("../../middleware/ratelimit");
const { verifyPhoneCode, sendPhoneVerificationCode } = require("../abuse/phoneVerification");
const { hashIdentity, normalizePhone } = require("../abuse/counters");
const {
  normalizeEmail,
  sendVerificationEmail,
  verifyEmail,
  requestResendVerification,
  requestPasswordReset,
  resetPassword,
  activateInvitation,
  getDispatcherInvitePreview,
} = require("./service");
const messages = require("../../config/messages");

const router = express.Router();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const safeUser = (user) => {
  const data = user.toObject ? user.toObject() : { ...user };
  delete data.password;
  delete data.push_subscriptions;
  return data;
};

router.post("/register", registerLimiter, async (req, res) => {
  try {
    const { name, password, skills, credentials, phone, agency_id: agencyId } = req.body;
    const email = normalizeEmail(req.body?.email);
    const role = req.body?.account_type === "citizen" ? "citizen" : "volunteer";

    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: messages.renderMessage("auth.email.required") });
    if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "Password must be at least 8 characters" });
    }
    if (role === "volunteer" && skills !== undefined &&
        (!Array.isArray(skills) || skills.some((skill) => !["health", "fire_safety"].includes(skill)))) {
      return res.status(400).json({ error: "skills must contain health and/or fire_safety" });
    }
    let registrationSkills = role === "volunteer" ? (skills?.length ? skills : ["health"]) : [];
    let agency = null;
    if (role === "volunteer") {
      if (agencyId) {
        if (!mongoose.isValidObjectId(agencyId)) return res.status(400).json({ error: "Choose a valid agency" });
        agency = await Agency.findOne({ _id: agencyId, status: "active", type: { $in: ["health", "fire"] } }).select("_id type");
        if (!agency) return res.status(400).json({ error: "Choose an active agency that accepts volunteer applications" });
      } else {
        const agencyTypes = registrationSkills.map((skill) => skill === "health" ? "health" : "fire");
        const matchingAgencies = await Agency.find({ status: "active", type: { $in: agencyTypes } }).select("_id type").limit(2);
        if (matchingAgencies.length === 1) agency = matchingAgencies[0];
        else if (matchingAgencies.length > 1) return res.status(400).json({ error: "Choose the agency you are applying to" });
        else if (await Agency.exists({ status: "active" })) return res.status(400).json({ error: "No active agency is accepting volunteers with these skills" });
      }
      if (agency) {
        const agencySkill = agency.type === "health" ? "health" : "fire_safety";
        if (!registrationSkills.includes(agencySkill)) {
          return res.status(400).json({ error: "Your selected skills must match the chosen agency" });
        }
        registrationSkills = [agencySkill];
      }
    }

    const user = await User.create({
      name: name || email.split("@")[0],
      email,
      phone: typeof phone === "string" ? phone.trim() : undefined,
      phone_hash: typeof phone === "string" && phone.trim() ? hashIdentity(normalizePhone(phone)) : null,
      password: await bcrypt.hash(password, 10),
      role,
      agency_id: agency?._id || null,
      skills: registrationSkills,
      credentials: role === "volunteer" && Array.isArray(credentials) ? credentials : [],
      approval_status: role === "volunteer" ? "pending" : undefined,
      is_active: true,
      email_verified: false,
      status: "unverified",
    });

    await sendVerificationEmail(user);
    const tokens = await issueTokenPair(user);
    setAuthCookies(req, res, tokens);
    return res.status(201).json({
      ...tokens,
      user: safeUser(user),
      message: messages.renderMessage("auth.email.verification_sent"),
    });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: "Email is already registered" });
    console.error("Register error:", err);
    return res.status(503).json({ error: "Registration could not be completed" });
  }
});

router.post("/send-phone-verification", phoneVerificationLimiter, async (req, res) => {
  const phone = String(req.body?.phone || "").trim();
  if (phone.replace(/\D/g, "").length < 7) return res.status(400).json({ error: "A valid phone number is required" });
  try {
    await sendPhoneVerificationCode(phone);
    return res.json({ message: messages.renderMessage("abuse.phone_code_sent") });
  } catch (error) {
    console.error("Phone verification SMS could not be sent:", error.message);
    return res.status(503).json({ message: messages.renderMessage("abuse.phone_code_sent") });
  }
});

router.post("/verify-phone", phoneVerificationLimiter, async (req, res) => {
  const phone = String(req.body?.phone || "").trim();
  const code = String(req.body?.code || "").trim();
  if (phone.replace(/\D/g, "").length < 7 || !/^\d{6}$/.test(code)) return res.status(400).json({ error: messages.renderMessage("abuse.phone_code_invalid") });
  try {
    const verified = await verifyPhoneCode(phone, code);
    if (!verified) return res.status(400).json({ error: messages.renderMessage("abuse.phone_code_invalid") });
    return res.json({ verified: true, message: "Phone number verified." });
  } catch (error) {
    console.error("Phone verification failed:", error.message);
    return res.status(503).json({ error: "Phone verification is temporarily unavailable" });
  }
});

router.post("/login", loginLimiter, async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const { password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: messages.renderMessage("auth.password.required") });

    const user = await User.findOne({ email });
    if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: messages.renderMessage("auth.credentials.invalid") });
    }
    if (user.is_active === false || user.status === "suspended") {
      return res.status(403).json({ error: "This account is suspended. Contact QuickReach support." });
    }

    const tokens = await issueTokenPair(user);
    setAuthCookies(req, res, tokens);
    return res.json({ ...tokens, user: safeUser(user), volunteer: safeUser(user) });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(503).json({ error: "Login is temporarily unavailable" });
  }
});

router.post("/refresh", async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const refreshToken = req.body?.refreshToken || cookies[REFRESH_COOKIE_NAME];
  if (!refreshToken || typeof refreshToken !== "string") {
    return res.status(400).json({ error: messages.renderMessage("auth.session.refresh_required") });
  }
  try {
    const userId = await consumeRefreshToken(refreshToken);
    if (!userId) {
      clearAuthCookies(req, res);
      return res.status(401).json({ error: "Invalid refresh token" });
    }
    const user = await User.findById(userId);
    if (!user || user.is_active === false || user.status === "suspended") {
      clearAuthCookies(req, res);
      return res.status(401).json({ error: "Invalid refresh token" });
    }
    const nextTokens = await issueTokenPair(user);
    setAuthCookies(req, res, nextTokens);
    return res.json(nextTokens);
  } catch (err) {
    console.error("Refresh token error:", err);
    return res.status(503).json({ error: "Unable to refresh session" });
  }
});

router.post("/logout", async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const refreshToken = req.body?.refreshToken || cookies[REFRESH_COOKIE_NAME];
  if (refreshToken && typeof refreshToken === "string") {
    try {
      await revokeRefreshToken(refreshToken);
    } catch (err) {
      console.error("Refresh token revocation error:", err);
      return res.status(503).json({ error: "Unable to end session" });
    }
  }
  clearAuthCookies(req, res);
  return res.json({ success: true });
});

router.post("/verify-email", async (req, res) => {
  try {
    const user = await verifyEmail(req.body?.token);
    if (!user) return res.status(400).json({ error: messages.renderMessage("auth.token.invalid") });
    return res.json({ success: true, email_verified: true, user: safeUser(user) });
  } catch (err) {
    console.error("Email verification error:", err);
    return res.status(503).json({ error: "Email verification is temporarily unavailable" });
  }
});

router.post("/resend-verification", async (req, res) => {
  try {
    await requestResendVerification(req.body?.email);
    return res.json({ message: messages.renderMessage("auth.email.verification_sent") });
  } catch (err) {
    console.error("Resend verification error:", err);
    return res.json({ message: messages.renderMessage("auth.email.verification_sent") });
  }
});

router.post("/forgot-password", async (req, res) => {
  try {
    await requestPasswordReset(req.body?.email, req.ip);
  } catch (err) {
    console.error("Password reset request error:", err);
  }
  return res.json({ message: messages.renderMessage("auth.password.reset_sent") });
});

router.post("/reset-password", async (req, res) => {
  try {
    const user = await resetPassword(req.body?.token, req.body?.password);
    if (!user) return res.status(400).json({ error: messages.renderMessage("auth.token.invalid") });
    return res.json({ success: true, message: "Password updated. Sign in again." });
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.status ? err.message : "Password reset is temporarily unavailable" });
  }
});

router.post("/activate", async (req, res) => {
  try {
    const user = await activateInvitation(req.body?.token, req.body?.password);
    if (!user) return res.status(400).json({ error: messages.renderMessage("auth.token.invalid") });
    return res.json({ success: true, user: safeUser(user) });
  } catch (err) {
    return res.status(err.status || 503).json({ error: err.status ? err.message : "Account activation is temporarily unavailable" });
  }
});

router.get("/invite-preview", async (req, res) => {
  try {
    const invite = await getDispatcherInvitePreview(req.query?.token);
    if (!invite) return res.status(400).json({ error: messages.renderMessage("auth.token.invalid") });
    return res.json({ invite });
  } catch (err) {
    console.error("Invitation preview error:", err);
    return res.status(503).json({ error: "Invitation details are temporarily unavailable" });
  }
});

router.get("/me", authMiddleware, async (req, res) => {
  return res.json({ user: safeUser(req.user), volunteer: safeUser(req.user) });
});

router.patch("/change-password", authMiddleware, async (req, res) => {
  try {
    const { current_password: currentPassword, new_password: newPassword } = req.body || {};
    if (!currentPassword || typeof newPassword !== "string") {
      return res.status(400).json({ error: "current_password and new_password are required" });
    }
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ error: "New password must be at least 8 characters" });
    }
    if (!req.user.password || !(await bcrypt.compare(currentPassword, req.user.password))) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    await User.findByIdAndUpdate(req.user._id, { password: await bcrypt.hash(newPassword, 10) });
    await revokeAllUserRefreshTokens(req.user._id);
    return res.json({ message: "Password updated. Sign in again." });
  } catch (err) {
    console.error("Change password error:", err);
    return res.status(503).json({ error: "Password update is temporarily unavailable" });
  }
});

router.get("/dispatchers", authMiddleware, requireRoles("super_admin"), async (req, res) => {
  const dispatchers = await User.find({ role: "dispatcher" })
    .select("-password -push_subscriptions")
    .sort({ created_at: -1 });
  return res.json({ dispatchers });
});

module.exports = router;
