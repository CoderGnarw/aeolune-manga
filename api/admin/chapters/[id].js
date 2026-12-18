"use strict";

const {
  json,
  readJson,
  requireAuth,
  listChapters,
  saveChapters,
  methodNotAllowed
} = require("../../../lib/vutils");

function findIndex(chapters, id) {
  for (let i = 0; i < chapters.length; i++) {
    if (chapters[i].id === id) return i;
  }
  return -1;
}

function sanitizePages(pages) {
  if (!Array.isArray(pages)) return null;
  return pages.map(function (p, i) {
    return {
      id: p.id || "pg-" + i,
      chapterId: p.chapterId || "",
      filename: p.filename || "",
      order: typeof p.order === "number" ? p.order : i + 1,
      spread: !!p.spread,
      src: p.src || "",
      srcWebp: p.srcWebp || "",
      createdAt: p.createdAt || Date.now()
    };
  });
}

/* /api/admin/chapters/[id]
   GET   - single chapter (admin)
   PUT   - update fields and/or page order/spread flags (admin)
   DELETE- delete chapter, or a single page when ?pageId= is given (admin) */
module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "PUT" && req.method !== "DELETE") {
    return methodNotAllowed(res, ["GET", "PUT", "DELETE"]);
  }
  if (!requireAuth(req, res)) return;

  const id = String(req.query.id || "");
  if (!id) {
    return json(res, 400, { ok: false, error: "Missing chapter id" });
  }

  try {
    const chapters = await listChapters();
    const idx = findIndex(chapters, id);
    if (idx === -1) {
      return json(res, 404, { ok: false, error: "Chapter not found" });
    }
    const chapter = chapters[idx];

    if (req.method === "GET") {
      return json(res, 200, { ok: true, chapter: chapter });
    }

    if (req.method === "PUT") {
      const body = await readJson(req);

      if (body.title !== undefined) {
        const title = String(body.title).trim();
        if (!title) return json(res, 400, { ok: false, error: "Title is required" });
        chapter.title = title;
      }
      if (body.lang !== undefined) {
        chapter.lang = body.lang === "en" ? "en" : "de";
      }
      if (body.description !== undefined) {
        chapter.description = String(body.description);
      }
      if (body.order !== undefined) {
        chapter.order = typeof body.order === "number" ? body.order : parseInt(body.order, 10) || 0;
      }
      if (body.published !== undefined) {
        chapter.published = !!body.published;
      }
      if (body.pages !== undefined) {
        const pages = sanitizePages(body.pages);
        if (pages) {
          pages.forEach(function (p, i) {
            p.chapterId = chapter.id;
            p.order = i + 1;
          });
          chapter.pages = pages;
        }
      }

      chapters[idx] = chapter;
      await saveChapters(chapters);
      return json(res, 200, { ok: true, chapter: chapter });
    }

    // DELETE: ?pageId= removes one page, otherwise removes the chapter.
    const pageId = req.query.pageId ? String(req.query.pageId) : null;
    if (pageId) {
      const before = (chapter.pages || []).length;
      chapter.pages = (chapter.pages || []).filter(function (p) {
        return p.id !== pageId;
      });
      if (chapter.pages.length === before) {
        return json(res, 404, { ok: false, error: "Page not found" });
      }
      chapter.pages.forEach(function (p, i) {
        p.order = i + 1;
      });
      chapters[idx] = chapter;
      await saveChapters(chapters);
      return json(res, 200, { ok: true, chapter: chapter });
    }

    chapters.splice(idx, 1);
    await saveChapters(chapters);
    return json(res, 200, { ok: true, deleted: id });
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message || "Server error" });
  }
};
