"use strict";

const {
  json,
  readJson,
  requireAuth,
  listChapters,
  saveChapters,
  newId,
  kvConfigured,
  kvConfigProblem,
  methodNotAllowed
} = require("../../lib/vutils");

/* /api/admin/chapters
   GET  - list all chapters (admin)
   POST - create a chapter (admin)
   Chapter fields: id, lang, title, description, order, published, pages[] */
module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return methodNotAllowed(res, ["GET", "POST"]);
  }
  if (!requireAuth(req, res)) return;

  try {
    if (req.method === "GET") {
      const chapters = await listChapters();
      chapters.sort(function (a, b) {
        if (a.order !== b.order) return a.order - b.order;
        return String(a.id).localeCompare(String(b.id));
      });
      return json(res, 200, {
        ok: true,
        kv: kvConfigured(),
        kvError: kvConfigProblem(),
        chapters: chapters
      });
    }

    // POST: create
    const body = await readJson(req);
    const title = String(body.title || "").trim();
    if (!title) {
      return json(res, 400, { ok: false, error: "Title is required" });
    }

    const chapters = await listChapters();
    const chapter = {
      id: newId(body.lang === "en" ? "en-ch" : "de-ch"),
      lang: body.lang === "en" ? "en" : "de",
      title: title,
      description: String(body.description || ""),
      order: typeof body.order === "number" ? body.order : chapters.length + 1,
      published: !!body.published,
      pages: []
    };
    chapters.push(chapter);
    await saveChapters(chapters);
    return json(res, 201, { ok: true, chapter: chapter });
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message || "Server error" });
  }
};
