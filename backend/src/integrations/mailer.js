const nodemailer = require("nodemailer");

let transporter;
const previews = [];

const getTransporter = () => {
  if (transporter) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT) || 587,
      secure: Number(SMTP_PORT) === 465,
      auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    });
  } else if (["development", "test"].includes(process.env.NODE_ENV)) {
    // Stream transport is a local test inbox: it never opens a network connection.
    transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
  } else {
    throw new Error("SMTP_HOST must be configured to send email in production");
  }
  return transporter;
};

const sendAccountEmail = async (message) => {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER || "QuickReach <noreply@quickreach.local>";
  const result = await getTransporter().sendMail({ from, ...message });
  if (!process.env.SMTP_HOST && result.message) {
    previews.push({
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      created_at: new Date(),
    });
    if (previews.length > 20) previews.shift();
  }
  return result;
};

const getEmailPreviews = () => previews.slice();
const clearEmailPreviews = () => previews.splice(0, previews.length);

module.exports = { sendAccountEmail, getEmailPreviews, clearEmailPreviews };
