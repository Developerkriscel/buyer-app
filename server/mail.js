const nodemailer = require('nodemailer');

// SMTP settings come from the environment (or a .env file next to package.json; see .env.example).
const env = process.env;
const FROM = env.MAIL_FROM || env.SMTP_USER || '';
let transport = null;

/** Whether the server can send real email. */
function mailConfigured() {
  return !!(env.SMTP_HOST && FROM);
}

/**
 * Sends one email over SMTP; rejects when the mail server does not accept it.
 * replyTo: where the recipient's replies go, e.g. the buyer of an escalation.
 */
async function sendMail(to, subject, text, { replyTo } = {}) {
  if (!transport) {
    const port = Number(env.SMTP_PORT) || 587;
    transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      // On other ports, refuse to send the password and the mail unencrypted.
      requireTLS: port !== 465 && env.SMTP_ALLOW_PLAINTEXT !== 'true',
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000
    });
  }
  await transport.sendMail({ from: FROM, to, subject, text, ...(replyTo ? { replyTo } : {}) });
}

module.exports = { mailConfigured, sendMail };
