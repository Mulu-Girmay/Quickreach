const nodemailer = require("nodemailer");

let transporter;
const testMessages = [];

const getTransporter = () => {
  if (transporter) return transporter;
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST && process.env.NODE_ENV === "test") {
    transporter = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "unix" });
    return transporter;
  }
  if (!SMTP_HOST) throw new Error("Configure SMTP_HOST to send email");
  if (SMTP_USER && !SMTP_PASS) throw new Error("Configure SMTP_PASS for the SMTP_USER account");
  transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT) || 587,
    secure: Number(SMTP_PORT) === 465,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
  });
  return transporter;
};

const sendAccountEmail = async (message) => {
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  if (!from && process.env.NODE_ENV !== "test") {
    throw new Error("Configure SMTP_FROM or SMTP_USER to send email");
  }
  const result = await getTransporter().sendMail({ from: from || "QuickReach <test@quickreach.local>", ...message });
  if (process.env.NODE_ENV === "test" && result.message) {
    testMessages.push({ ...message, message: result.message });
  }
  return result;
};

const getEmailPreviews = () => testMessages.slice();
const clearEmailPreviews = () => testMessages.splice(0, testMessages.length);

module.exports = { sendAccountEmail, getEmailPreviews, clearEmailPreviews };
