"use strict";

const { json, isAuthenticated } = require("../../lib/vutils");

/* GET /api/admin/session
   Verifies the HMAC signature and expiry of the aeolune_admin cookie. */
module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }

  return json(res, 200, { authenticated: isAuthenticated(req) });
};
