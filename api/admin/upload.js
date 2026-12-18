"use strict";

const {
  json,
  readBody,
  requireAuth,
  listChapters,
  saveChapters,
  newId
} = require("../../lib/vutils");

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;
// Vercel caps each request body at ~4.5 MB, so larger files arrive as
// 4 MB chunks that are stashed in Vercel Blob and reassembled on the
// final chunk. The original bytes are preserved exactly.
const CHUNK_SIZE = 4 * 1024 * 1024;
const MAX_CHUNK_BYTES = CHUNK_SIZE + 64 * 1024;
const MAX_CHUNKS = Math.ceil(MAX_UPLOAD_BYTES / CHUNK_SIZE);

function loadSharp() {
  try {
    return require("sharp");
  } catch (e) {
    return null;
  }
}

async function putBlob(pathname, data, contentType) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    const err = new Error("BLOB_READ_WRITE_TOKEN is not configured");
    err.code = "NO_BLOB";
    throw err;
  }
  const blob = await import("@vercel/blob");
  const result = await blob.put(pathname, data, {
    access: "public",
    token: token,
    contentType: contentType,
    allowOverwrite: true
  });
  return result.url;
}

function sanitizeFilename(name) {
  const base = String(name || "page.png")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(-80);
  return base || "page.png";
}

function sanitizeUploadId(raw) {
  const id = String(raw || "")
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 64);
  return id.length >= 8 ? id : "";
}

function partName(index) {
  return String(index).padStart(6, "0");
}

async function listPartUrls(uploadId) {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) {
    const err = new Error("BLOB_READ_WRITE_TOKEN is not configured");
    err.code = "NO_BLOB";
    throw err;
  }
  const blob = await import("@vercel/blob");
  const prefix = "tmp/uploads/" + uploadId + "/";
  const listed = await blob.list({ prefix: prefix, token: token, limit: 1000 });
  const urls = {};
  listed.blobs.forEach(function (b) {
    const name = String(b.pathname || "").slice(prefix.length);
    urls[name] = b.url;
  });
  return urls;
}

async function assembleParts(uploadId, total) {
  const urls = await listPartUrls(uploadId);
  const parts = [];
  for (let i = 0; i < total; i++) {
    const url = urls[partName(i)];
    if (!url) {
      throw new Error("Upload is incomplete (missing part " + (i + 1) + " of " + total + ")");
    }
    const r = await fetch(url);
    if (!r.ok) {
      throw new Error("Could not download upload part " + (i + 1));
    }
    parts.push(Buffer.from(await r.arrayBuffer()));
  }
  const out = Buffer.concat(parts);
  if (!out.length) throw new Error("Empty upload body");
  if (out.length > MAX_UPLOAD_BYTES) {
    throw new Error("Upload exceeds the 30 MB limit");
  }
  return out;
}

async function cleanupParts(uploadId) {
  try {
    const token = process.env.BLOB_READ_WRITE_TOKEN;
    if (!token) return;
    const urls = await listPartUrls(uploadId);
    const all = Object.keys(urls).map(function (k) {
      return urls[k];
    });
    if (!all.length) return;
    const blob = await import("@vercel/blob");
    await blob.del(all, { token: token });
  } catch (e) {
    /* best effort: temp parts are small and inert */
  }
}

/* POST /api/admin/upload
   Raw PNG body with headers:
     X-Chapter-Id : target chapter
     X-Filename   : original file name
     X-Page-Order : position in reading order
   Converts PNG to JPG + WebP (sharp), stores both in Vercel Blob and appends
   page metadata to the chapter in Upstash Redis. */
module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }
  if (!requireAuth(req, res)) return;

  const chapterId = String(req.headers["x-chapter-id"] || req.query.chapterId || "");
  if (!chapterId) {
    return json(res, 400, { ok: false, error: "Missing X-Chapter-Id header" });
  }

  const uploadId = sanitizeUploadId(req.headers["x-upload-id"]);
  const rawTotal = parseInt(req.headers["x-chunk-total"], 10);
  const rawIndex = parseInt(req.headers["x-chunk-index"], 10);
  const chunked =
    !!uploadId && Number.isFinite(rawTotal) && rawTotal > 1;

  if ((req.headers["x-upload-id"] || req.headers["x-chunk-total"]) && !chunked) {
    return json(res, 400, { ok: false, error: "Invalid chunk headers" });
  }
  if (
    chunked &&
    (!Number.isFinite(rawIndex) ||
      rawIndex < 0 ||
      rawIndex >= rawTotal ||
      rawTotal > MAX_CHUNKS)
  ) {
    return json(res, 400, { ok: false, error: "Invalid chunk headers" });
  }

  let buffer;
  try {
    buffer = await readBody(req, chunked ? MAX_CHUNK_BYTES : MAX_UPLOAD_BYTES);
  } catch (e) {
    return json(res, 400, { ok: false, error: e.message });
  }
  if (!buffer || !buffer.length) {
    return json(res, 400, { ok: false, error: "Empty upload body" });
  }

  if (chunked) {
    // Stash this part in Blob storage (works across serverless instances).
    try {
      await putBlob(
        "tmp/uploads/" + uploadId + "/" + partName(rawIndex),
        buffer,
        "application/octet-stream"
      );
    } catch (e) {
      if (e && e.code === "NO_BLOB") {
        return json(res, 500, {
          ok: false,
          error:
            "BLOB_READ_WRITE_TOKEN is not configured. Set it in the Vercel project settings to enable page uploads."
        });
      }
      return json(res, 500, { ok: false, error: e.message || "Upload failed" });
    }
    if (rawIndex < rawTotal - 1) {
      return json(res, 200, {
        ok: true,
        done: false,
        chunk: rawIndex + 1,
        total: rawTotal
      });
    }
    // Final chunk: pull every part back and reassemble.
    try {
      buffer = await assembleParts(uploadId, rawTotal);
    } catch (e) {
      await cleanupParts(uploadId);
      return json(res, 500, {
        ok: false,
        error: e.message || "Reassembling the upload failed"
      });
    }
  }

  try {
    const chapters = await listChapters();
    const idx = chapters.findIndex(function (c) {
      return c.id === chapterId;
    });
    if (idx === -1) {
      return json(res, 404, { ok: false, error: "Chapter not found" });
    }
    const chapter = chapters[idx];
    if (!Array.isArray(chapter.pages)) chapter.pages = [];

    const originalName = sanitizeFilename(req.headers["x-filename"]);
    const baseName = originalName.replace(/\.[^.]+$/, "") || "page";
    const stamp = Date.now().toString(36);
    const pageId = newId("pg");
    const requestedOrder = parseInt(req.headers["x-page-order"], 10);
    const order = Number.isFinite(requestedOrder) && requestedOrder > 0
      ? requestedOrder
      : chapter.pages.length + 1;

    const sharp = loadSharp();
    let jpgBuffer = buffer;
    let webpBuffer = null;
    let converted = false;

    if (sharp) {
      try {
        jpgBuffer = await sharp(buffer)
          .flatten({ background: "#0a0806" })
          .jpeg({ quality: 84, mozjpeg: true })
          .toBuffer();
        webpBuffer = await sharp(buffer)
          .flatten({ background: "#0a0806" })
          .webp({ quality: 82 })
          .toBuffer();
        converted = true;
      } catch (e) {
        // Fall back to storing the original bytes.
        jpgBuffer = buffer;
        webpBuffer = null;
        converted = false;
      }
    }

    const folder = "manga/" + chapterId + "/";
    const jpgPath = folder + baseName + "-" + stamp + ".jpg";
    const jpgUrl = await putBlob(jpgPath, jpgBuffer, converted ? "image/jpeg" : "image/png");

    let webpUrl = "";
    if (webpBuffer) {
      const webpPath = folder + baseName + "-" + stamp + ".webp";
      webpUrl = await putBlob(webpPath, webpBuffer, "image/webp");
    }

    const page = {
      id: pageId,
      chapterId: chapter.id,
      filename: originalName,
      order: order,
      spread: false,
      src: jpgUrl,
      srcWebp: webpUrl,
      converted: converted,
      createdAt: Date.now()
    };

    chapter.pages.push(page);
    chapter.pages.sort(function (a, b) {
      return a.order - b.order;
    });
    chapter.pages.forEach(function (p, i) {
      p.order = i + 1;
    });

    chapters[idx] = chapter;
    await saveChapters(chapters);

    if (chunked) await cleanupParts(uploadId);
    return json(res, 201, { ok: true, page: page, chapter: chapter, converted: converted });
  } catch (e) {
    if (chunked) await cleanupParts(uploadId);
    if (e && e.code === "NO_BLOB") {
      return json(res, 500, {
        ok: false,
        error: "BLOB_READ_WRITE_TOKEN is not configured. Set it in the Vercel project settings to enable page uploads."
      });
    }
    return json(res, 500, { ok: false, error: e.message || "Upload failed" });
  }
};
