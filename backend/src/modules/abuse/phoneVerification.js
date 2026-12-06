const crypto = require("crypto");
const { randomInt } = require("crypto");
const { getBoundedRedisConnection } = require("../../lib/redis");
const { AbuseIdentity, User, AuditLog, Incident, IncidentEvent } = require("../../models");
const { getSettings } = require("../agencies/coverage");
const { normalizePhone, hashIdentity } = require("./counters");
const { sendIncidentSms } = require("../../queues/incidentSmsQueue");
const messages = require("../../config/messages");
const { emitIncidentEvent } = require("../../sockets/io");

const fallbackCodes = new Map();
const fallbackCodeSent = new Map();
const phoneCodeKey = (phone) => `abuse:phone-code:${hashIdentity(normalizePhone(phone))}`;
const phoneVerifiedKey = (phone) => `abuse:phone-verified:${hashIdentity(normalizePhone(phone))}`;
const codeDigest = (phone, code) => crypto.createHash("sha256").update(`${normalizePhone(phone)}:${code}`).digest("hex");

const issuePhoneVerificationCode = async (phone) => {
  const settings = await getSettings();
  const ttl = Number(settings.abuse?.verificationCodeSeconds || 600);
  const code = String(randomInt(100000, 1000000));
  const digest = codeDigest(phone, code);
  const key = phoneCodeKey(phone);
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) {
      await redis.set(key, digest, "EX", ttl);
      return code;
    }
  } catch { /* Local fallback is used when Redis is unavailable. */ }
  fallbackCodes.set(key, { digest, expiresAt: Date.now() + ttl * 1000 });
  return code;
};

const verifyPhoneCode = async (phone, code) => {
  const key = phoneCodeKey(phone);
  let expected;
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) {
      expected = await redis.get(key);
      if (expected) await redis.del(key);
    }
  } catch { /* Continue with local fallback. */ }
  const local = fallbackCodes.get(key);
  if (!expected && local && local.expiresAt > Date.now()) expected = local.digest;
  fallbackCodes.delete(key);
  if (!expected || expected !== codeDigest(phone, String(code || ""))) return false;
  await markPhoneVerified(phone);
  return true;
};

const markPhoneVerified = async (phone) => {
  const phoneHash = hashIdentity(normalizePhone(phone));
  const before = await AbuseIdentity.findOne({ phone_hash: phoneHash }).select("phone_verified restriction verification_required_until").lean();
  const settings = await getSettings();
  const ttl = Number(settings.abuse?.phoneVerificationDays || 30) * 86400;
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) await redis.set(phoneVerifiedKey(phone), "1", "EX", ttl);
  } catch { /* Persist verification in MongoDB below. */ }
  const users = await User.find({ phone_hash: phoneHash }).select("_id").lean();
  await AbuseIdentity.findOneAndUpdate(
    { phone_hash: phoneHash },
    { $setOnInsert: { phone_hash: phoneHash }, $set: { phone_verified: true, verification_required_until: null, ...(["verification_required", "phone_verification_required"].includes(before?.restriction?.level) ? { restriction: null } : {}) }, ...(users.length ? { $addToSet: { user_ids: { $each: users.map((user) => user._id) } } } : {}) },
    { upsert: true, new: true },
  );
  await User.updateMany({ phone_hash: phoneHash }, { $set: { phone_verified: true, verification_required_until: null }, ...(["verification_required", "phone_verification_required"].includes(before?.restriction?.level) ? { $unset: { restriction: "" } } : {}) });
  const waiting = await Incident.find({ reporter_phone_hashes: phoneHash, requires_verification: true, status: { $in: ["Pending", "Acknowledged", "Dispatched"] }, abuse_flags: "phone_verification_required" }).select("_id abuse_flags");
  for (const incident of waiting) {
    incident.requires_verification = false;
    incident.abuse_flags = incident.abuse_flags.filter((flag) => flag !== "phone_verification_required");
    incident.updated_at = new Date();
    await incident.save();
    await IncidentEvent.create({ incident_id: incident._id, type: "incident.phone_verified", data: { phone_last4: normalizePhone(phone).slice(-4) } });
    emitIncidentEvent("incident-updated", incident, { incidentId: incident._id });
    emitIncidentEvent("new-incident", incident, { incidentId: incident._id });
  }
  await AuditLog.create({ action: "abuse.phone_verified", target_type: "AbuseIdentity", target_id: phoneHash, before: { phone_verified: before?.phone_verified || false, restriction: before?.restriction || null }, after: { phone_verified: true, restriction: null } });
};

const isPhoneVerified = async (phone) => {
  const phoneHash = hashIdentity(normalizePhone(phone));
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis && await redis.exists(phoneVerifiedKey(phone))) return true;
  } catch { /* Check persistent state. */ }
  const profile = await AbuseIdentity.findOne({ phone_hash: phoneHash }).select("phone_verified").lean();
  return Boolean(profile?.phone_verified);
};

const sendPhoneVerificationSms = async (phone, code, reference = Date.now()) => sendIncidentSms(
  `phone-${hashIdentity(normalizePhone(phone))}-${reference}`,
  "phone-verification",
  { reporter_phone: phone, message: messages.renderMessage("abuse.phone_code_sms", { code }) },
);

const sendPhoneVerificationCode = async (phone, reference = Date.now()) => {
  const key = `abuse:phone-code-sent:${hashIdentity(normalizePhone(phone))}`;
  const settings = await getSettings();
  const ttl = Number(settings.abuse?.verificationCodeSeconds || 600);
  let allowed = false;
  let redisUsed = false;
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) {
      redisUsed = true;
      allowed = (await redis.set(key, "1", "EX", ttl, "NX")) === "OK";
    }
  } catch { /* Use local fallback. */ }
  if (!allowed && !redisUsed) {
    const expiresAt = fallbackCodeSent.get(key) || 0;
    if (expiresAt > Date.now()) return false;
    fallbackCodeSent.set(key, Date.now() + ttl * 1000);
    allowed = true;
  }
  if (!allowed) return false;
  const code = await issuePhoneVerificationCode(phone);
  await sendPhoneVerificationSms(phone, code, reference);
  return true;
};

module.exports = { issuePhoneVerificationCode, verifyPhoneCode, markPhoneVerified, isPhoneVerified, sendPhoneVerificationSms, sendPhoneVerificationCode };
