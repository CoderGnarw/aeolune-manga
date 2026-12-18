"use strict";

const {
  json,
  readJson,
  checkPassword,
  createSessionToken,
  sessionCookie
} = require("../../lib/vutils");

/* POST /api/admin/login
   Body: { password }
   Compares against ADMIN_PASSWORD (timing-safe) and sets the HMAC-signed
   aeolune_admin session cookie (7 day TTL, signed with SESSION_SECRET). */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }

  if (!process.env.ADMIN_PASSWORD) {
    return json(res, 500, {
      ok: false,
      error: "ADMIN_PASSWORD is not configured on this deployment"
    });
  }
  if (!process.env.SESSION_SECRET) {
    return json(res, 500, {
      ok: false,
      error: "SESSION_SECRET is not configured on this deployment"
    });
  }

  let body;
  try {
    body = await readJson(req);
  } catch (e) {
    return json(res, 400, { ok: false, error: e.message });
  }

  if (!checkPassword(body.password)) {
    return json(res, 401, { ok: false, error: "Incorrect password" });
  }

  let token;
  try {
    token = createSessionToken();
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message });
  }

  res.setHeader("Set-Cookie", sessionCookie(token, req));
  return json(res, 200, { ok: true });
};
