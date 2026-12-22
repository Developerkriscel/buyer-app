'use strict';
/** The offline app has no mail server: server/mail.js reports mail as not configured and never sends. */
module.exports = {
  createTransport() {
    throw new Error('Email is not available offline');
  }
};
