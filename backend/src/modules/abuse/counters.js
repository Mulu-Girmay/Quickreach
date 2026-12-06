const crypto = require("crypto");
const { getBoundedRedisConnection } = require("../../lib/redis");
const { AbuseIdentity, User, AuditLog } = require("../../models");
const { getSettings } = require("../agencies/coverage");

const fallbackCounters = new Map();
const fallbackLimits = new Map();
const normalizePhone = (phone = "") => String(phone).replace(/^(USSD|WEB|MOBILE)[\s-]+/i, "").replace(/\D/g, "");
const hashIdentity = (value) => crypto.createHmac("sha256", process.env.ABUSE_HASH_SECRET || process.env.JWT_SECRET || "quickreach-local-abuse-key")
  .update(String(value || "").trim().toLowerCase()).digest("hex");

const increment = async (key, ttlSeconds) => {
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) {
      const value = await redis.incr(key);
      if (value === 1) await redis.expire(key, ttlSeconds);
      return value;
    }
  } catch { /* Continue with a bounded in-process fallback when Redis is unavailable. */ }
  const now = Date.now();
  const current = fallbackCounters.get(key);
  if (!current || current.expiresAt <= now) {
    fallbackCounters.set(key, { count: 1, expiresAt: now + ttlSeconds * 1000 });
    return 1;
  }
  current.count += 1;
  return current.count;
};

const setFormLimit = async (phoneHash, seconds) => {
  const key = `abuse:form-limited:${phoneHash}`;
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) { await redis.set(key, "1", "EX", seconds); return; }
  } catch { /* Keep local fallback. */ }
  fallbackLimits.set(key, Date.now() + seconds * 1000);
};

const isFormLimited = async (phoneHash) => {
  const key = `abuse:form-limited:${phoneHash}`;
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) return (await redis.exists(key)) === 1;
  } catch { /* Keep local fallback. */ }
  return Number(fallbackLimits.get(key) || 0) > Date.now();
};

const clearFormLimit = async (phoneHash) => {
  const key = `abuse:form-limited:${phoneHash}`;
  fallbackLimits.delete(key);
  try {
    const redis = getBoundedRedisConnection(500);
    if (redis) await redis.del(key);
  } catch { /* Persistent state is also cleared by admin review. */ }
};

const assessIncidentAbuse = async ({ phone, deviceId, ip, critical = false } = {}) => {
  const settings = await getSettings();
  const config = settings.abuse || {};
  const normalizedPhone = normalizePhone(phone);
  const phoneHash = normalizedPhone ? hashIdentity(normalizedPhone) : null;
  const deviceHash = deviceId ? hashIdentity(deviceId) : null;
  const ipHash = ip ? hashIdentity(ip) : null;
  const identities = [
    ...(phoneHash ? [{ kind: "phone", hash: phoneHash, multiplier: 1 }] : []),
    ...(deviceHash ? [{ kind: "device", hash: deviceHash, multiplier: 1 }] : []),
    ...(ipHash ? [{ kind: "ip", hash: ipHash, multiplier: Number(config.ipThresholdMultiplier || 10) }] : []),
  ];
  const counts = [];
  for (const identity of identities) {
    const prefix = `abuse:${identity.kind}:${identity.hash}`;
    const [short, hourly, daily] = await Promise.all([
      increment(`${prefix}:10m`, Number(config.shortWindowSeconds || 600)),
      increment(`${prefix}:1h`, Number(config.hourlyWindowSeconds || 3600)),
      increment(`${prefix}:24h`, Number(config.dailyWindowSeconds || 86400)),
    ]);
    counts.push({ ...identity, short, hourly, daily });
  }
  let profile = phoneHash ? await AbuseIdentity.findOne({ phone_hash: phoneHash }).lean() : null;
  if (phoneHash) {
    const phoneDigits = normalizePhone(phone);
    const matchingUsers = phoneDigits.length >= 7
      ? await User.find({ phone_hash: phoneHash }).select("_id").lean()
      : [];
    const update = { phone_hash: phoneHash, phone_last4: phoneDigits.slice(-4) };
    profile = await AbuseIdentity.findOneAndUpdate(
      { phone_hash: phoneHash },
      { $setOnInsert: { phone_hash: update.phone_hash, phone_last4: update.phone_last4 }, ...(matchingUsers.length ? { $addToSet: { user_ids: { $each: matchingUsers.map((user) => user._id) } } } : {}) },
      { upsert: true, new: true },
    ).lean();
  }
  const phoneVerified = Boolean(profile?.phone_verified);
  const shortLimit = Number(config.limitAt || 6);
  const hourLimit = Number(config.hourlyLimitAt || 10);
  const verifyAt = Number(config.verifyAt || 4);
  const phoneVerifyAt = Number(config.phoneVerificationAt || 20);
  const verifyRequired = counts.some((entry) => entry.short >= verifyAt * entry.multiplier && entry.short < shortLimit * entry.multiplier);
  const limitTriggered = counts.some((entry) => entry.short >= shortLimit * entry.multiplier || entry.hourly >= hourLimit * entry.multiplier);
  const phoneDaily = counts.find((entry) => entry.kind === "phone")?.daily || 0;
  const deviceDaily = counts.find((entry) => entry.kind === "device")?.daily || 0;
  const persistedVerification = profile?.verification_required_until && new Date(profile.verification_required_until) > new Date();
  const persistedPhoneVerification = Boolean(persistedVerification && profile?.restriction?.level === "phone_verification_required");
  const phoneVerificationRequired = !phoneVerified && (phoneDaily >= phoneVerifyAt || deviceDaily >= phoneVerifyAt || persistedPhoneVerification);
  const dailyReviewRequired = phoneDaily >= phoneVerifyAt || deviceDaily >= phoneVerifyAt;
  const persistedLimit = profile?.form_restricted_until && new Date(profile.form_restricted_until) > new Date();
  const activeLimit = phoneHash ? await isFormLimited(phoneHash) : false;
  const bypassed = Boolean(critical);
  const flags = [];
  if (!bypassed && limitTriggered && phoneHash && !persistedLimit) {
    const until = new Date(Date.now() + Number(config.limitedFormSeconds || 1800) * 1000);
    const before = { restriction: profile?.restriction || null, form_restricted_until: profile?.form_restricted_until || null };
    profile = await AbuseIdentity.findOneAndUpdate(
      { phone_hash: phoneHash },
      { $setOnInsert: { phone_hash: phoneHash, phone_last4: normalizePhone(phone).slice(-4) }, $set: { restriction: { level: "form_limited", reason: "Incident report velocity limit reached", until }, form_restricted_until: until } },
      { upsert: true, new: true },
    ).lean();
    await AuditLog.create({ action: "abuse.form_limited", target_type: "AbuseIdentity", target_id: String(profile._id), before, after: { restriction: profile.restriction, form_restricted_until: profile.form_restricted_until } });
  }
  if (!bypassed && verifyRequired && !phoneVerified) flags.push("verify_by_callback");
  if (!bypassed && (limitTriggered || activeLimit || persistedLimit)) {
    flags.push("form_rate_limited");
    flags.push("dispatcher_callback_required");
  }
  if (!bypassed && phoneVerificationRequired) flags.push("phone_verification_required");
  if (!bypassed && (dailyReviewRequired || profile?.needs_review)) flags.push("super_admin_review");
  if (!bypassed && limitTriggered && phoneHash) await setFormLimit(phoneHash, Number(config.limitedFormSeconds || 1800));
  if (!bypassed && dailyReviewRequired && phoneHash) {
    const reviewUntil = new Date(Date.now() + Number(config.phoneVerificationDays || 30) * 86400000);
    const before = { needs_review: profile?.needs_review || false, restriction: profile?.restriction || null };
    profile = await AbuseIdentity.findOneAndUpdate(
      { phone_hash: phoneHash },
      { $setOnInsert: { phone_hash: phoneHash, phone_last4: normalizePhone(phone).slice(-4) }, $set: { needs_review: true, review_reason: "Twenty or more reports in 24 hours", ...(!phoneVerified ? { verification_required_until: reviewUntil, restriction: { level: "phone_verification_required", reason: "High report volume requires phone verification", until: reviewUntil } } : {}) } },
      { upsert: true, new: true },
    ).lean();
    if (!before.needs_review) await AuditLog.create({ action: "abuse.daily_volume_review", target_type: "AbuseIdentity", target_id: String(profile._id), before, after: { needs_review: true, review_reason: profile.review_reason, restriction: profile.restriction } });
  }
  return {
    phoneHash,
    deviceHash,
    phoneLast4: normalizePhone(phone).slice(-4),
    officialNumbers: settings.official_numbers || {},
    formLimitMinutes: Math.ceil(Number(config.limitedFormSeconds || 1800) / 60),
    counts: counts.map(({ kind, short, hourly, daily }) => ({ kind, short, hourly, daily })),
    flags: [...new Set(flags)],
    requiresVerification: !bypassed && (verifyRequired || limitTriggered || activeLimit || Boolean(persistedLimit) || phoneVerificationRequired || Boolean(persistedVerification)),
    formLimited: !bypassed && (limitTriggered || activeLimit || Boolean(persistedLimit)),
    phoneVerificationRequired: !bypassed && phoneVerificationRequired,
    needsReview: !bypassed && (dailyReviewRequired || Boolean(profile?.needs_review)),
    criticalBypass: bypassed,
    phoneVerified,
  };
};

const clearAbuseCounterFallback = () => { fallbackCounters.clear(); fallbackLimits.clear(); };
module.exports = { assessIncidentAbuse, normalizePhone, hashIdentity, clearFormLimit, clearAbuseCounterFallback };
