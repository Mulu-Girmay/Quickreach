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
};

module.exports.renderMessage = (key, values = {}) => {
  let message = module.exports[key] || key;
  for (const [name, value] of Object.entries(values)) {
    message = message.replaceAll(`{{${name}}}`, String(value ?? ""));
  }
  return message;
};
