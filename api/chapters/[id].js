"use strict";

const { json, listChapters, publicChapter } = require("../../lib/vutils");

/* GET /api/chapters/[id] - public chapter details including the page list
   for the reader. Unpublished or unknown chapters return 404. */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }

  const id = String(req.query.id || "");
  if (!id) {
    return json(res, 400, { ok: false, error: "Missing chapter id" });
  }

  try {
    const chapters = await listChapters();
    const chapter = chapters.find(function (c) {
      return c.id === id && c.published;
    });
    if (!chapter) {
      // code lets the site show the "not available" state (vs. a dead API).
      return json(res, 404, {
        ok: false,
        error: "Chapter not found",
        code: "chapter_unavailable"
      });
    }

    // no-store (see api/chapters.js): fresh data on every page load.
    return json(res, 200, { ok: true, chapter: publicChapter(chapter) });
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message || "Server error" });
  }
};
