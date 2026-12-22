'use strict';
// Requests come from the app itself, so there is nothing to allow.
module.exports = () => (_req, _res, next) => next();
