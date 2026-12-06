module.exports = {
  "auth.email.required": "A valid email is required.",
  "auth.password.required": "Email and password are required.",
  "auth.credentials.invalid": "Invalid credentials.",
  "auth.email.unverified": "Please verify your email before continuing.",
  "auth.email.verification_sent": "If the account can receive a verification email, one has been sent.",
  "auth.password.reset_sent": "If the account exists, password reset instructions have been sent.",
  "auth.token.invalid": "This link is invalid, expired, or already used.",
  "auth.session.refresh_required": "Refresh token is required.",
  "agency.not_found": "Agency not found.",
  "agency.dispatcher_scope": "This dispatcher can only manage records for their agency.",
  "incident.agency.unavailable": "No active agency covers this incident location.",
  "email.verify.subject": "Verify your QuickReach email address",
  "email.verify.body": "Hello {{name}},\n\nVerify your email address using this link: {{link}}\n\nThe link expires in 24 hours.",
  "email.invite.subject": "Activate your QuickReach dispatcher account",
  "email.invite.body": "Hello {{name}},\n\nYour dispatcher account was created for {{agency}}. Set your password using this link: {{link}}\n\nThe link expires in 48 hours.",
  "email.reset.subject": "Reset your QuickReach password",
  "email.reset.body": "Hello {{name}},\n\nReset your password using this link: {{link}}\n\nThe link expires in 1 hour.",
  "email.dead_letter.subject": "QuickReach email delivery needs attention",
  "email.dead_letter.body": "An email job for {{recipient}} failed after all retry attempts. Job ID: {{jobId}}. Error: {{error}}",
  "abuse.flagged": "We received your alert. A dispatcher may call to confirm details.",
  "abuse.form_limited": "Your alert reached dispatch. The web form is limited for {{minutes}} minutes. Use USSD or SMS fallback, or call the official emergency number {{officialNumber}} if you need more help.",
  "abuse.phone_verification_required": "Your alert reached dispatch. Verify your phone to restore full account access.",
  "abuse.phone_verification_prompt_sms": "QuickReach: Your account needs phone verification. Request a code from the app to verify.",
  "abuse.phone_code_sent": "If this phone can receive messages, a verification code has been sent.",
  "abuse.phone_code_invalid": "The verification code is invalid or expired.",
  "abuse.phone_code_sms": "QuickReach verification code: {{code}}. It expires in 10 minutes.",
  "abuse.strike_warning_sms": "QuickReach: A dispatcher confirmed a false alarm for incident {{incidentId}}. This is a warning. Contact support if you think this is incorrect.",
  "abuse.verification_sms": "QuickReach: Your account needs a callback verification before volunteers are sent to future alerts.",
  "abuse.phone_verification_sms": "QuickReach: Verify your phone using code {{code}}. It expires in 10 minutes.",
  "abuse.review_sms": "QuickReach: Your account has been sent for a safety review. Emergency alerts still reach dispatchers.",
  "sms.incident.acknowledged": "QuickReach: Dispatch has acknowledged your {{type}} emergency. Help is being coordinated.",
  "sms.incident.assigned": "QuickReach: {{name}} is responding to your {{type}} emergency. Stay safe; help is coming.",
  "sms.incident.arrived": "QuickReach: Your responder has arrived for the {{type}} emergency.",
  "sms.incident.resolved": "QuickReach: Your {{type}} emergency has been resolved. We hope you are safe. Thank you for using QuickReach.",
  "sms.incident.escalated": "QuickReach: Your {{type}} emergency is being escalated. Help is being contacted.",
};

module.exports.renderMessage = (key, values = {}) => {
  let message = module.exports[key] || key;
  for (const [name, value] of Object.entries(values)) {
    message = message.replaceAll(`{{${name}}}`, String(value ?? ""));
  }
  return message;
};
