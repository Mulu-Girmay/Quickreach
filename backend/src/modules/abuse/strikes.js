const { AbuseIdentity, AuditLog, User } = require("../../models");
const { getSettings } = require("../agencies/coverage");
const { normalizePhone, hashIdentity } = require("./counters");
const messages = require("../../config/messages");
const { sendPhoneVerificationCode } = require("./phoneVerification");

const recordFalseAlarmStrike = async ({ reporterPhone, incident, dispatcher, reason }) => {
  const digits = normalizePhone(reporterPhone);
  if (!digits) return { strikes: 0, restriction: null };
  const phoneHash = hashIdentity(digits);
  const settings = await getSettings();
  const policy = settings.abuse || {};
  const now = new Date();
  const profile = await AbuseIdentity.findOneAndUpdate(
    { phone_hash: phoneHash },
    { $setOnInsert: { phone_hash: phoneHash, phone_last4: digits.slice(-4) } },
    { upsert: true, new: true },
  );
  const before = { strikes: (profile.strikes || []).length, restriction: profile.restriction || null, needs_review: profile.needs_review };
  const expiryMs = Number(policy.strikeExpiryDays || 90) * 86400000;
  const activeStrikes = (profile.strikes || []).filter((strike) => strike.at && now - new Date(strike.at) < expiryMs);
  activeStrikes.push({ incident_id: incident._id, at: now, reason: String(reason || "").trim(), dispatcher_id: dispatcher?._id || null });
  profile.strikes = activeStrikes;
  const since30Days = activeStrikes.filter((strike) => now - new Date(strike.at) <= 30 * 86400000).length;
  const since90Days = activeStrikes.length;
  let restriction = null;
  let message = null;
  if (since90Days >= Number(policy.reviewAfterStrikes || 5)) {
    const until = new Date(now.getTime() + 30 * 86400000);
    restriction = { level: "form_limited", reason: "Five dispatcher-confirmed false alarms in the review period", until };
    profile.form_restricted_until = until;
    profile.needs_review = true;
    profile.review_reason = restriction.reason;
    message = messages.renderMessage("abuse.review_sms");
  } else if (since30Days >= 3) {
    const until = new Date(now.getTime() + Number(policy.verificationAfterThreeStrikesDays || 7) * 86400000);
    restriction = { level: "phone_verification_required", reason: "Three dispatcher-confirmed false alarms in 30 days", until };
    profile.verification_required_until = until;
    message = messages.renderMessage("abuse.phone_verification_prompt_sms");
  } else if (since30Days >= 2) {
    const until = new Date(now.getTime() + Number(policy.verificationAfterTwoStrikesHours || 24) * 3600000);
    restriction = { level: "verification_required", reason: "Two dispatcher-confirmed false alarms in 30 days", until };
    profile.verification_required_until = until;
    message = messages.renderMessage("abuse.verification_sms");
  } else if (since90Days === 1) {
    message = messages.renderMessage("abuse.strike_warning_sms", { incidentId: String(incident._id) });
  }
  profile.restriction = restriction;
  await profile.save();

  const users = await User.find({ phone_hash: phoneHash });
  if (users.length) {
    profile.user_ids = [...new Set([...(profile.user_ids || []).map(String), ...users.map((user) => String(user._id))])];
    await profile.save();
  }
  for (const user of users) {
    user.strikes = [...(user.strikes || []).filter((strike) => now - new Date(strike.at || strike.created_at || 0) < expiryMs), activeStrikes[activeStrikes.length - 1]];
    if (restriction) user.restriction = { ...restriction, until: restriction.until };
    if (since90Days >= Number(policy.reviewAfterStrikes || 5)) user.needs_review = true;
    if (since30Days >= 3) user.verification_required_until = profile.verification_required_until;
    await user.save();
  }

  await AuditLog.create({
    actor_id: dispatcher?._id || null,
    action: "abuse.false_alarm_strike_added",
    target_type: "AbuseIdentity",
    target_id: String(profile._id),
    before,
    after: { strikes: activeStrikes.length, strikes_30d: since30Days, strikes_90d: since90Days, restriction, needs_review: profile.needs_review },
  });
  if (message) {
    const safeMessage = since30Days >= 3 && since90Days < Number(policy.reviewAfterStrikes || 5)
      ? await sendPhoneVerificationCode(reporterPhone, String(incident._id))
      : message;
    if (typeof safeMessage === "string") {
      const { sendIncidentSms } = require("../../queues/incidentSmsQueue");
      await sendIncidentSms(String(incident._id), `false-alarm-strike-${since90Days}`, { reporter_phone: reporterPhone, message: safeMessage });
    }
  }
  return { profile, strikes: since90Days, strikes30Days: since30Days, restriction, needsReview: profile.needs_review };
};

module.exports = { recordFalseAlarmStrike };
