'use strict';

const { kriscelWaConfigured, sendWhatsAppOtp } = require('./whatsapp-otp');

// SMS/WhatsApp provider configuration comes from environment variables (see .env.example).
// Supports Kriscel WA (WhatsApp OTP), Twilio, Fast2SMS (India), MSG91, or a custom HTTPS webhook.
// Never logs message bodies or OTP codes.
const env = process.env;

function activeProvider() {
  if (kriscelWaConfigured(env)) return 'kriscelwa';
  if (env.SMS_WEBHOOK_URL) return 'webhook';
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) return 'twilio';
  if (env.FAST2SMS_API_KEY) return 'fast2sms';
  if (env.MSG91_AUTH_KEY && env.MSG91_TEMPLATE_ID) return 'msg91';
  if (env.NODE_ENV !== 'production' && typeof globalThis.__KKONNECT_SMS_SENDER__ === 'function') return 'test-hook';
  return null;
}

/** Whether the server can send real SMS messages. */
function smsConfigured() {
  return Boolean(activeProvider());
}

/**
 * Sends an SMS via the configured HTTPS provider. Throws if unconfigured or rejected by the provider.
 * @param {string} to Normalized phone number (e.g. +919876543210 or 9876543210)
 * @param {string} message SMS text body (never logged)
 * @param {{ otp?: string }} [meta] Optional structured OTP value for template-based providers (MSG91/Fast2SMS)
 */
async function sendSms(to, message, meta = {}) {
  const provider = activeProvider();
  if (!provider) {
    throw new Error('SMS provider is not configured on this server.');
  }

  if (provider === 'test-hook') {
    await globalThis.__KKONNECT_SMS_SENDER__(to, message, meta);
    return;
  }

  if (provider === 'kriscelwa' && meta.otp) {
    await sendWhatsAppOtp(to, meta.otp, { env });
    return;
  }

  if (provider === 'webhook') {
    const headers = { 'Content-Type': 'application/json' };
    if (env.SMS_WEBHOOK_TOKEN) headers.Authorization = `Bearer ${env.SMS_WEBHOOK_TOKEN}`;
    const res = await fetch(env.SMS_WEBHOOK_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ to, message })
    });
    if (!res.ok) throw new Error(`SMS webhook returned HTTP ${res.status}`);
    return;
  }

  if (provider === 'twilio') {
    const sid = env.TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${env.TWILIO_AUTH_TOKEN}`).toString('base64');
    const body = new URLSearchParams({
      To: to.startsWith('+') ? to : `+${to}`,
      From: env.TWILIO_FROM_NUMBER,
      Body: message
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body
    });
    if (!res.ok) throw new Error(`Twilio API returned HTTP ${res.status}`);
    return;
  }

  if (provider === 'fast2sms') {
    const digits = to.replace(/\D/g, '').slice(-10);
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: env.FAST2SMS_API_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(
        meta.otp
          ? { route: 'otp', variables_values: meta.otp, numbers: digits }
          : { route: 'q', message, numbers: digits }
      )
    });
    if (!res.ok) throw new Error(`Fast2SMS API returned HTTP ${res.status}`);
    return;
  }

  if (provider === 'msg91') {
    const digits = to.replace(/\D/g, '');
    const res = await fetch('https://control.msg91.com/api/v5/otp', {
      method: 'POST',
      headers: {
        authkey: env.MSG91_AUTH_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        template_id: env.MSG91_TEMPLATE_ID,
        mobile: digits.length === 10 ? `91${digits}` : digits,
        ...(meta.otp ? { otp: meta.otp } : {})
      })
    });
    if (!res.ok) throw new Error(`MSG91 API returned HTTP ${res.status}`);
  }
}

module.exports = { smsConfigured, sendSms };
