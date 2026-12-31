'use strict';
/**
 * The Privacy Policy and Terms of Use, and the page for deleting an account. The app shows the policy and terms
 * (GET /api/legal/privacy and /api/legal/terms); the server also serves all three as public web pages (/privacy,
 * /terms, /delete-account), which Google Play links to and which work without the app.
 *
 * Krishna Overseas should review this wording before launch. Change UPDATED whenever the text changes.
 * Contact details come from the Admin Panel's settings (support email and phone).
 */

const COMPANY = 'Krishna Overseas Inc.';
const APP = 'Krishna Konnect';
const UPDATED = '31 December 2026';

/** How to reach us: the support email and phone, or the app's Support & Help when neither is set. */
function contactLine({ email, phone }) {
  const ways = [email && `email ${email}`, phone && `call ${phone}`].filter(Boolean);
  return ways.length ? ways.join(' or ') : 'use Support & Help in the app';
}

/**
 * A document as { title, updated, intro, sections: [{ heading, body }] }. Each body entry is a paragraph (a string)
 * or a bulleted list (an array of strings). publicUrl: the server's web address, for the link to /delete-account.
 */
function legalDocument(kind, { email = '', phone = '', publicUrl = '' } = {}) {
  const contact = contactLine({ email, phone });
  const deleteOnWeb = publicUrl ? `, or on the web at ${publicUrl}/delete-account` : '';

  if (kind === 'privacy') {
    return {
      title: 'Privacy Policy',
      updated: UPDATED,
      intro:
        `${APP} is the buyer app of ${COMPANY} ("we", "us"). Our registered business buyers use it to follow their ` +
        `orders, invoices, payments and shipments, send us enquiries and complaints, and browse our catalog; anyone ` +
        `can browse as a guest. This policy explains what personal data the app and its server handle, why, and ` +
        `your choices. It follows India's Digital Personal Data Protection Act, 2023.`,
      sections: [
        {
          heading: 'What we collect',
          body: [
            [
              `Your buyer details: when your company starts trading with us, we create its buyer record with your name, company, Buyer Code, email, mobile number, address and GST number. The app shows them to you and uses your email to verify you.`,
              `Your app account: your User ID, email and password, and if you turn them on, a 4-digit PIN and biometric sign-in (Face ID, Touch ID or fingerprint). Passwords and PINs are stored only as one-way hashes. Your biometric data never leaves your phone: your device unlocks a key kept locally, and we store only a hash of that key.`,
              `Your profile photo if you add one, and your preferences (date and time format, which notifications you want).`,
              `Your trade records: orders, invoices, payments, credit notes, shipments and containers.`,
              `What you send us: enquiries, complaints, escalations and correction requests, with any photos or documents you attach. The app opens your camera or photos only when you choose to attach a picture.`,
              `Sign-ins: for each device signed in to your account, its model and system, its IP address, and when it signed in and was last used. You can see and end them under Profile > Active sessions.`
            ],
            `Guests have no account, and we collect no personal data from guest browsing. The app does not collect your location, contacts or advertising ID, and it has no advertising and no third-party analytics.`
          ]
        },
        {
          heading: 'How we use it',
          body: [
            [
              'To verify you and keep your account safe: emailed codes, optional WhatsApp one-time verification codes (OTP) sent to your mobile number, limits on wrong passwords, and the list of signed-in devices.',
              'To show you your orders, invoices, payments and shipments, and to answer your enquiries and complaints.',
              'To send you notifications in the app, and the emails you need, such as verification codes and password resets.',
              'To pass escalations you send to our Managing Director.',
              'To keep the business records the law requires.'
            ],
            'We do not sell your data and do not use it for advertising.'
          ]
        },
        {
          heading: 'Who can see it',
          body: [
            [
              `${COMPANY} staff, each only what their work needs: for example, our accounts team sees invoices and payments.`,
              'Companies that run parts of the service for us and only on our instructions: the provider that hosts our server and database, the email service that delivers our emails, and the WhatsApp messaging service used to deliver optional OTP verification codes.',
              'Authorities, when the law requires it.'
            ]
          ]
        },
        {
          heading: 'How we protect it',
          body: [
            'The app talks to our server only over an encrypted connection (HTTPS). Passwords, PINs and codes are stored as one-way hashes. Attachments and profile photos open only through links the app receives after you sign in. A sign-in ends after 12 hours, and you can end any sign-in from Profile > Active sessions.'
          ]
        },
        {
          heading: 'How long we keep it',
          body: [
            [
              'Your app account, profile photo, preferences, notifications and sign-in records: until you delete your account.',
              'Your trade records, and the enquiries and complaints you sent: for as long as Indian tax and company law requires (generally 8 years), because they are also our business records.',
              'Security records of what was done in the app (for example, changes made in the Admin Panel): kept with our business records.'
            ]
          ]
        },
        {
          heading: 'Your rights and choices',
          body: [
            [
              'See and correct your details: Profile shows them; use Profile > Account > Request a correction to change them.',
              `Delete your account: in the app under Profile > Delete account${deleteOnWeb}. This deletes your app account, profile photo, preferences, notifications and sign-in records at once. Your company's buyer record and trade records stay with us as explained above, and your Buyer Code stays valid so you can register again.`,
              'Choose your notifications under Profile > Preferences.',
              `To ask about your data, withdraw consent, ask us to erase data, or complain: ${contact}. We will reply within 30 days. If you are not satisfied, you can complain to the Data Protection Board of India.`
            ]
          ]
        },
        {
          heading: 'Children',
          body: ['The app is for business buyers. It is not meant for anyone under 18.']
        },
        {
          heading: 'Changes to this policy',
          body: ['We will post any change here and update the date above. We will also tell you in the app about important changes.']
        },
        {
          heading: 'Contact us',
          body: [`${COMPANY}: ${contact}.`]
        }
      ]
    };
  }

  if (kind === 'terms') {
    return {
      title: 'Terms of Use',
      updated: UPDATED,
      intro:
        `These terms apply to ${APP}, the buyer app of ${COMPANY} ("we", "us"). By using the app you agree to them. ` +
        `They sit alongside any trade agreement, quotation or invoice between your company and us; where they differ, that agreement applies.`,
      sections: [
        {
          heading: 'Who can use the app',
          body: [
            'Buyer accounts are for buyers to whom we have given a Buyer Code. Give true details and use the app for your company’s business with us. Anyone can browse the catalog as a guest. Staff accounts are for our staff.'
          ]
        },
        {
          heading: 'Your account',
          body: [
            'Keep your password and PIN to yourself, and turn on biometric sign-in (Face ID, Touch ID or fingerprint) only on your own device. You are responsible for what is done with your account. If you think someone else has used it, change your password and end their sign-in under Profile > Active sessions, and tell us.'
          ]
        },
        {
          heading: 'Catalog, prices and orders',
          body: [
            'Product details, pictures and prices in the app are for information and may change. A price, quantity or delivery date binds us only once our team confirms it in a quotation or invoice. Order, invoice, payment and shipment details come from our records; if something looks wrong, tell us.'
          ]
        },
        {
          heading: 'Using the app properly',
          body: [
            'Do not try to reach data that is not yours, interfere with the app or its server, or send anything unlawful or harmful through it.'
          ]
        },
        {
          heading: 'Our content',
          body: [`The app, its design and its content belong to ${COMPANY} or the companies that license them to us.`]
        },
        {
          heading: 'Availability and liability',
          body: [
            'We work to keep the app available and accurate, but cannot promise that it always will be. As far as the law allows, we are not liable for indirect or consequential losses from using the app. Nothing in these terms limits a liability that the law does not allow to be limited.'
          ]
        },
        {
          heading: 'Suspending or closing an account',
          body: [
            'We may suspend or close an account that breaks these terms, or when we stop trading with your company. You can delete your account at any time, as the Privacy Policy explains.'
          ]
        },
        {
          heading: 'Law',
          body: ['These terms are governed by the laws of India.']
        },
        {
          heading: 'Contact us',
          body: [`${COMPANY}: ${contact}.`]
        }
      ]
    };
  }

  return null;
}

const escapeHtml = (text) =>
  String(text ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

const STYLE = `
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #1e293b; background: #f1f5f9; }
  header { background: #0f172a; color: #fff; padding: 20px 16px; }
  header p { margin: 0; font-size: 14px; color: #cbd5e1; }
  header strong { display: block; font-size: 18px; color: #fff; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 48px; }
  article { background: #fff; border-radius: 12px; padding: 24px 20px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.08); }
  h1 { margin: 0 0 4px; font-size: 26px; line-height: 1.25; color: #0f172a; }
  h2 { margin: 28px 0 8px; font-size: 19px; color: #0f172a; }
  .updated { margin: 0 0 16px; color: #64748b; font-size: 14px; }
  ul { padding-left: 22px; }
  li { margin: 6px 0; }
  nav { margin-top: 20px; font-size: 14px; }
  nav a { color: #1d4ed8; margin-right: 16px; }
  label { display: block; margin: 14px 0 4px; font-weight: 600; }
  input[type=text], input[type=password] { width: 100%; padding: 11px 12px; font: inherit; border: 1px solid #cbd5e1; border-radius: 8px; }
  .check { display: flex; gap: 10px; align-items: flex-start; font-weight: 400; }
  .check input { margin-top: 5px; }
  button { margin-top: 18px; padding: 12px 20px; font: inherit; font-weight: 600; color: #fff; background: #b91c1c; border: 0; border-radius: 8px; cursor: pointer; }
  .message { padding: 12px 14px; border-radius: 8px; margin: 16px 0; }
  .error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
  .done { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
`;

function page(title, inner) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | ${APP}</title>
<style>${STYLE}</style>
</head>
<body>
<header><p><strong>${APP}</strong>${COMPANY}</p></header>
<main>
<article>
${inner}
</article>
<nav aria-label="Policies"><a href="privacy">Privacy Policy</a><a href="terms">Terms of Use</a><a href="delete-account">Delete your account</a></nav>
</main>
</body>
</html>`;
}

function renderBody(body) {
  return body
    .map((entry) => (Array.isArray(entry) ? `<ul>${entry.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : `<p>${escapeHtml(entry)}</p>`))
    .join('\n');
}

/** The Privacy Policy or Terms of Use as a web page. */
function legalPage(doc) {
  const sections = doc.sections.map((s) => `<h2>${escapeHtml(s.heading)}</h2>\n${renderBody(s.body)}`).join('\n');
  return page(
    doc.title,
    `<h1>${escapeHtml(doc.title)}</h1>\n<p class="updated">Last updated ${escapeHtml(doc.updated)}</p>\n<p>${escapeHtml(doc.intro)}</p>\n${sections}`
  );
}

/**
 * The account deletion page: how to delete an account in the app, what is deleted and kept, and a form that deletes
 * it here with the Buyer ID or email and password. state: { error, done, identifier }.
 */
function deletionPage({ email = '', phone = '' } = {}, state = {}) {
  const contact = contactLine({ email, phone });
  const message = state.done
    ? `<p class="message done" role="status">Your ${APP} account has been deleted. You have been signed out on every device.</p>`
    : state.error
      ? `<p class="message error" role="alert">${escapeHtml(state.error)}</p>`
      : '';
  const form = state.done
    ? ''
    : `<h2>Delete it here</h2>
<form method="post" action="delete-account">
<label for="identifier">Buyer ID or email</label>
<input id="identifier" name="identifier" type="text" autocomplete="username" required maxlength="200" value="${escapeHtml(state.identifier || '')}">
<label for="password">Password</label>
<input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200">
<label class="check"><input type="checkbox" name="confirm" value="yes" required><span>I understand that my account will be deleted at once and cannot be restored.</span></label>
<button type="submit">Delete my account</button>
</form>`;
  return page(
    'Delete your account',
    `<h1>Delete your ${APP} account</h1>
<p>${APP} is the buyer app of ${COMPANY}. You can delete your account in the app, under <strong>Profile &gt; Delete account</strong>, or on this page.</p>
${message}
<h2>What is deleted</h2>
<ul>
<li>Your app account: your User ID, sign-in with your email or Buyer ID, your password, PIN and biometric sign-in (Face ID, Touch ID or fingerprint).</li>
<li>Your profile photo, preferences, notifications, recently viewed products and the record of your sign-ins.</li>
</ul>
<p>This happens at once, and you are signed out on every device.</p>
<h2>What is kept</h2>
<p>Your company's buyer record and trade records (orders, invoices, payments, credit notes and shipments), and the enquiries and complaints you sent, stay with ${COMPANY}: these are business records that we must keep as Indian tax and company law requires (generally 8 years). Your Buyer Code stays valid, so you can register again later.</p>
${form}
<h2>Need help?</h2>
<p>Forgot your password? Reset it in the app with <strong>Forgot password</strong> on the login screen, or contact us: ${escapeHtml(contact)}. Staff accounts are removed by a Super Admin in the Admin Panel.</p>`
  );
}

module.exports = { legalDocument, legalPage, deletionPage };
