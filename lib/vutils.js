/* Shared helpers for Aeolune serverless API functions.
   Lives outside /api so Vercel does not expose it as an endpoint. */
"use strict";

const crypto = require("crypto");

const COOKIE_NAME = "aeolune_admin";
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

/* ------------------------------- responses ------------------------------- */

function json(res, status, body, headers) {
  const h = Object.assign(
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    },
    headers || {}
  );
  Object.keys(h).forEach(function (k) {
    res.setHeader(k, h[k]);
  });
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise(function (resolve, reject) {
    let raw = "";
    let size = 0;
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on("end", function () {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function readBody(req, maxBytes) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

/* -------------------------------- cookies ------------------------------- */

function parseCookies(req) {
  const header = req.headers && req.headers.cookie;
  const out = {};
  if (!header) return out;
  header.split(";").forEach(function (part) {
    const idx = part.indexOf("=");
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(val);
  });
  return out;
}

/* ------------------------------- sessions ------------------------------- */

function hmac(payload, secret) {
  return crypto.createHmac("sha256", String(secret)).update(payload).digest("hex");
}

function createSessionToken() {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET is not configured");
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const nonce = crypto.randomBytes(8).toString("hex");
  const payload = exp + "." + nonce;
  return payload + "." + hmac(payload, secret);
}

function verifySessionToken(token) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || !token) return false;
  const parts = String(token).split(".");
  if (parts.length !== 3) return false;
  const exp = parts[0];
  const nonce = parts[1];
  const sig = parts[2];
  if (!/^\d+$/.test(exp) || !/^[0-9a-f]+$/i.test(sig)) return false;
  const payload = exp + "." + nonce;
  const expected = hmac(payload, secret);
  try {
    const a = Buffer.from(sig, "hex");
    const b = Buffer.from(expected, "hex");
    if (a.length !== b.length) return false;
    if (!crypto.timingSafeEqual(a, b)) return false;
  } catch (e) {
    return false;
  }
  return Number(exp) >= Math.floor(Date.now() / 1000);
}

function sessionCookie(token, req) {
  // Only mark Secure over https (or on Vercel, where TLS is always on):
  // a Secure cookie sent over plain http would be silently rejected by the
  // browser, which breaks local testing.
  const proto =
    (req && req.headers && req.headers["x-forwarded-proto"]) || "";
  const secure = proto === "https" || process.env.VERCEL === "1" ? "; Secure" : "";
  return (
    COOKIE_NAME +
    "=" +
    encodeURIComponent(token) +
    "; HttpOnly" +
    secure +
    "; Path=/; Max-Age=" +
    SESSION_TTL_SECONDS +
    "; SameSite=Lax"
  );
}

function clearSessionCookie() {
  return COOKIE_NAME + "=; HttpOnly; Secure; Path=/; Max-Age=0; SameSite=Lax";
}

/** Returns true when the request carries a valid admin session. */
function isAuthenticated(req) {
  const cookies = parseCookies(req);
  return verifySessionToken(cookies[COOKIE_NAME]);
}

/** Guard for admin endpoints: responds 401 and returns false when blocked. */
function requireAuth(req, res) {
  if (isAuthenticated(req)) return true;
  json(res, 401, { ok: false, error: "Not authenticated" });
  return false;
}

/** Timing-safe password check against ADMIN_PASSWORD. */
function checkPassword(password) {
  const expected = process.env.ADMIN_PASSWORD;
  if (typeof expected !== "string" || expected.length === 0) return false;
  const a = crypto.createHash("sha256").update(String(password || "")).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/* --------------------------- chapter storage ---------------------------- */

const CHAPTERS_KEY = "aeolune:chapters";

const DEFAULT_CHAPTERS = [
  {
    id: "en-chapter-1",
    lang: "en",
    title: "The Bronze Mage: Chapter 1 - The Legend",
    description:
      "A young apprentice uncovers a moonlit sigil in the ruins and old magic wakes.",
    order: 1,
    published: true,
    pages: []
  },
  {
    id: "en-chapter-2",
    lang: "en",
    title: "The Bronze Mage: Chapter 2 - The Whispering Ruins",
    description:
      "The trail leads deeper into ruins that remember an older name.",
    order: 2,
    published: true,
    pages: []
  },
  {
    id: "de-chapter-1",
    lang: "de",
    title: "Der Bronzemagier: Kapitel 1 - Die Legende",
    description:
      "Eine junge Lehrlingin entdeckt ein Mondsiegel in den Ruinen und alte Magie erwacht.",
    order: 1,
    published: true,
    pages: []
  },
  {
    id: "de-chapter-2",
    lang: "de",
    title: "Der Bronzemagier: Kapitel 2 - Die flüsternden Ruinen",
    description:
      "Der Weg führt tiefer in Ruinen, die sich an einen älteren Namen erinnern.",
    order: 2,
    published: true,
    pages: []
  }
];

/* Upstash hands out two different URLs:
 *  - the REST endpoint  https://xxx.upstash.io   (what this API needs)
 *  - the connection URL rediss://default:...@... (for Redis clients only)
 * Accept only http(s) endpoints, preferring the explicit REST variable, so a
 * rediss:// value in KV_URL is never passed to fetch(). */
function kvRestUrl() {
  const candidates = [
    process.env.KV_REST_API_URL,
    process.env.KV_URL,
    process.env.REDIS_URL
  ];
  for (const value of candidates) {
    const v = String(value || "").trim();
    if (/^https?:\/\//i.test(v)) return v;
  }
  return "";
}

function kvRestToken() {
  return (
    process.env.KV_REST_API_TOKEN ||
    process.env.KV_TOKEN ||
    process.env.REDIS_TOKEN ||
    ""
  );
}

function kvConfigured() {
  return !!(kvRestUrl() && kvRestToken());
}

/** Explains a KV misconfiguration, or returns null when everything looks right. */
function kvConfigProblem() {
  if (kvConfigured()) return null;
  const hasConnUrl = ["KV_REST_API_URL", "KV_URL", "REDIS_URL"].some(function (name) {
    const v = String(process.env[name] || "").trim();
    return v && /^(rediss?|redis):\/\//i.test(v);
  });
  if (hasConnUrl) {
    return "Upstash is configured with a rediss:// connection URL, but this API needs the REST endpoint. Set KV_REST_API_URL to the https://...upstash.io REST URL (with KV_REST_API_TOKEN).";
  }
  return "Storage is not configured. Set KV_REST_API_URL (https://...upstash.io) and KV_REST_API_TOKEN to store chapters.";
}

/** Run one Upstash Redis REST command. Returns null when KV is not set up. */
async function kv(command, ...args) {
  if (!kvConfigured()) return null;
  const url = kvRestUrl().replace(/\/$/, "");
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + kvRestToken(),
      "Content-Type": "application/json"
    },
    body: JSON.stringify([command, ...args])
  });
  if (!res.ok) {
    const text = await res.text().catch(function () {
      return "";
    });
    throw new Error("KV request failed (" + res.status + "): " + text.slice(0, 200));
  }
  const data = await res.json();
  return data.result;
}

/** List chapters from KV. Without KV the built-in defaults are served;
 *  with KV the store is seeded with the defaults on first access. */
async function listChapters() {
  if (!kvConfigured()) return DEFAULT_CHAPTERS.slice();

  let raw;
  try {
    raw = await kv("GET", CHAPTERS_KEY);
  } catch (e) {
    return DEFAULT_CHAPTERS.slice();
  }

  if (raw == null) {
    // First access: seed the store so the public API has data.
    try {
      await saveChapters(DEFAULT_CHAPTERS);
    } catch (e) {
      /* seeding is best effort */
    }
    return DEFAULT_CHAPTERS.slice();
  }

  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

async function saveChapters(chapters) {
  const problem = kvConfigProblem();
  if (problem) throw new Error(problem);
  await kv("SET", CHAPTERS_KEY, JSON.stringify(chapters));
}

function publicChapter(ch) {
  return {
    id: ch.id,
    lang: ch.lang,
    title: ch.title,
    description: ch.description || "",
    order: typeof ch.order === "number" ? ch.order : 0,
    published: !!ch.published,
    pages: (ch.pages || []).map(function (p, i) {
      return {
        id: p.id,
        order: typeof p.order === "number" ? p.order : i + 1,
        spread: !!p.spread,
        src: p.src || "",
        srcWebp: p.srcWebp || "",
        filename: p.filename || ""
      };
    })
  };
}

function newId(prefix) {
  return (
    (prefix || "id") +
    "-" +
    Date.now().toString(36) +
    "-" +
    crypto.randomBytes(4).toString("hex")
  );
}

function methodNotAllowed(res, allowed) {
  res.setHeader("Allow", allowed.join(", "));
  json(res, 405, { ok: false, error: "Method not allowed" });
}

module.exports = {
  COOKIE_NAME,
  json,
  readJson,
  readBody,
  parseCookies,
  createSessionToken,
  verifySessionToken,
  sessionCookie,
  clearSessionCookie,
  isAuthenticated,
  requireAuth,
  checkPassword,
  kv,
  kvConfigured,
  kvConfigProblem,
  listChapters,
  saveChapters,
  publicChapter,
  newId,
  methodNotAllowed,
  DEFAULT_CHAPTERS
};
