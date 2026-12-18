"use strict";

const { json, listChapters, publicChapter } = require("../lib/vutils");

/* GET /api/chapters - public list of published chapters for the manga grid.
   No auth required. Falls back to built-in defaults when KV is not set up. */
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return json(res, 405, { ok: false, error: "Method not allowed" });
  }

  try {
    const chapters = await listChapters();
    const published = chapters
      .filter(function (c) {
        return c.published;
      })
      .sort(function (a, b) {
        return (a.order || 0) - (b.order || 0);
      })
      .map(publicChapter);

    // json() sends Cache-Control: no-store - admin edits show up on the
    // next page load, no CDN staleness. The dataset is tiny.
    return json(res, 200, { ok: true, chapters: published });
  } catch (e) {
    return json(res, 500, { ok: false, error: e.message || "Server error" });
  }
};
