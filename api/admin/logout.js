"use strict";

const { json, clearSessionCookie } = require("../../lib/vutils");

/* POST /api/admin/logout - clears the admin session cookie. */
module.exports = function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }

  res.setHeader("Set-Cookie", clearSessionCookie());
  return json(res, 200, { ok: true });
};
