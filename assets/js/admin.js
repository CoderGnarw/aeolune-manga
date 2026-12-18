/* ==========================================================================
   Aeolune Admin - panel script
   Login/logout/session, chapter CRUD, page upload/reorder/spread/delete.
   Talks to the serverless API under /api/admin and /api/chapters.
   ========================================================================== */
(function () {
  "use strict";

  var API = {
    session: "/api/admin/session",
    login: "/api/admin/login",
    logout: "/api/admin/logout",
    chapters: "/api/admin/chapters"
  };

  var state = {
    chapters: [],
    current: null, // chapter object being edited (null when creating)
    isNew: false
  };

  var el = {};

  /* ------------------------------------------------------------------------
     Small helpers
     ------------------------------------------------------------------------ */
  function $(id) {
    return document.getElementById(id);
  }

  function show(node) {
    if (node) node.hidden = false;
  }

  function hide(node) {
    if (node) node.hidden = true;
  }

  function setError(node, message) {
    if (!node) return;
    if (message) {
      node.textContent = message;
      node.hidden = false;
    } else {
      node.textContent = "";
      node.hidden = true;
    }
  }

  function api(path, options) {
    if (typeof fetch !== "function") {
      return Promise.reject(new Error("This browser does not support fetch."));
    }
    options = options || {};
    var opts = {
      method: options.method || "GET",
      headers: {},
      credentials: "same-origin"
    };
    if (options.body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(options.body);
    }
    return fetch(path, opts).then(function (res) {
      return res.json().catch(function () {
        return {};
      }).then(function (data) {
        if (!res.ok) {
          // Missing/expired session: return to the login view with a reason
          // instead of silently bouncing.
          if (res.status === 401 && path.indexOf("/api/admin/") === 0 && path !== API.login) {
            showLogin();
            setError(
              el.loginError,
              "Your session was rejected (401). If this happens right after logging in, cookies are blocked for this site. Allow cookies and try again."
            );
          }
          var err = new Error(data.error || data.msg || "Request failed (" + res.status + ")");
          err.status = res.status;
          throw err;
        }
        return data;
      });
    });
  }

  /* ------------------------------------------------------------------------
     Views: login <-> dashboard
     ------------------------------------------------------------------------ */
  function showLogin() {
    show(el.loginView);
    hide(el.dashboardView);
    setError(el.loginError, "");
    var pw = $("password");
    if (pw) pw.value = "";
    if (pw) pw.focus();
  }

  function showDashboard() {
    hide(el.loginView);
    show(el.dashboardView);
    loadChapters();
  }

  /* ------------------------------------------------------------------------
     Login / logout / session
     ------------------------------------------------------------------------ */
  function initAuth() {
    el.loginView = $("login-view");
    el.dashboardView = $("dashboard-view");
    el.loginError = $("login-error");

    $("login-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var pw = $("password");
      var submit = $("login-submit");
      setError(el.loginError, "");
      submit.disabled = true;
      submit.textContent = "Logging in...";

      api(API.login, { method: "POST", body: { password: pw.value } })
        .then(function () {
          // Re-verify: the login response carried the session cookie, so a
          // follow-up request tells us whether the browser actually stored it.
          return api(API.session).then(function (session) {
            submit.disabled = false;
            submit.textContent = "Log in";
            if (session.authenticated) {
              showDashboard();
            } else {
              setError(
                el.loginError,
                "Login accepted, but your browser did not store the session cookie. Cookies appear to be blocked (private window, strict privacy settings, or this page embedded in another site). Allow cookies for this site and try again."
              );
              pw.focus();
            }
          });
        })
        .catch(function (err) {
          submit.disabled = false;
          submit.textContent = "Log in";
          pw.value = "";
          setError(
            el.loginError,
            err.status === 401
              ? "Incorrect password. Please try again."
              : err.message || "Login failed. Please try again."
          );
          pw.focus();
        });
    });

    $("logout-btn").addEventListener("click", function () {
      api(API.logout, { method: "POST" })
        .catch(function () {
          /* session clearing is best effort */
        })
        .then(function () {
          state.current = null;
          state.chapters = [];
          hide(el.editor);
          showLogin();
        });
    });

    // Session check on load.
    api(API.session)
      .then(function (data) {
        if (data.authenticated) showDashboard();
        else showLogin();
      })
      .catch(function () {
        showLogin();
      });
  }

  /* ------------------------------------------------------------------------
     Chapter list
     ------------------------------------------------------------------------ */
  function loadChapters() {
    return api(API.chapters)
      .then(function (data) {
        state.chapters = data.chapters || [];
        state.kvReady = data.kv !== false;
        renderChapterList();
        if (!state.kvReady) {
          setError(
            el.editorError,
            data.kvError ||
              "Storage is not configured. Set KV_REST_API_URL (https://...upstash.io) and KV_REST_API_TOKEN."
          );
        }
        return state.chapters;
      })
      .catch(function (err) {
        renderChapterList();
        setError(el.editorError, err.message);
      });
  }

  function findChapter(id) {
    for (var i = 0; i < state.chapters.length; i++) {
      if (state.chapters[i].id === id) return state.chapters[i];
    }
    return null;
  }

  function renderChapterList() {
    var list = el.chapterList;
    list.innerHTML = "";

    if (!state.chapters.length) {
      show(el.chaptersEmpty);
      return;
    }
    hide(el.chaptersEmpty);

    state.chapters.forEach(function (ch) {
      var li = document.createElement("li");
      li.className = "chapter-row" + (state.current && state.current.id === ch.id ? " is-current" : "");
      li.dataset.id = ch.id;

      var main = document.createElement("button");
      main.type = "button";
      main.className = "chapter-row__main";
      main.innerHTML =
        '<span class="chapter-row__title"></span>' +
        '<span class="chapter-row__meta">' +
        '<span class="tag tag--lang"></span>' +
        '<span class="tag"></span>' +
        '<span class="tag"></span>' +
        '<span class="tag"></span>' +
        "</span>";
      main.querySelector(".chapter-row__title").textContent = ch.title || "(untitled)";
      var tags = main.querySelectorAll(".tag");
      tags[0].textContent = ch.lang === "de" ? "DE" : "EN";
      tags[1].textContent = "Order " + (ch.order != null ? ch.order : 0);
      tags[2].textContent = (ch.pages ? ch.pages.length : 0) + " pages";
      tags[2].className = "tag";
      tags[3].textContent = ch.published ? "Published" : "Draft";
      tags[3].className = "tag " + (ch.published ? "tag--published" : "tag--draft");
      main.addEventListener("click", function () {
        openEditor(ch);
      });

      var actions = document.createElement("div");
      actions.className = "chapter-row__actions";

      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "icon-btn";
      editBtn.setAttribute("aria-label", "Edit " + (ch.title || "chapter"));
      editBtn.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M11.5 1.5l3 3L5 14H2v-3L11.5 1.5z" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
      editBtn.addEventListener("click", function () {
        openEditor(ch);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "icon-btn icon-btn--danger";
      delBtn.setAttribute("aria-label", "Delete " + (ch.title || "chapter"));
      delBtn.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4h10M6 4V2.5h4V4M4.5 4l.6 9.5h5.8L11.5 4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
      delBtn.addEventListener("click", function () {
        deleteChapter(ch);
      });

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      li.appendChild(main);
      li.appendChild(actions);
      list.appendChild(li);
    });
  }

  /* ------------------------------------------------------------------------
     Chapter editor (create / edit)
     ------------------------------------------------------------------------ */
  function openEditor(chapter) {
    state.isNew = !chapter;
    state.current = chapter || null;

    el.editorTitle.textContent = chapter ? "Edit chapter" : "New chapter";
    $("f-lang").value = chapter ? chapter.lang || "de" : "de";
    $("f-title").value = chapter ? chapter.title || "" : "";
    $("f-desc").value = chapter ? chapter.description || "" : "";
    $("f-order").value = chapter && chapter.order != null ? chapter.order : state.chapters.length + 1;
    $("f-published").checked = chapter ? !!chapter.published : true;

    setError(el.editorError, "");
    show(el.editor);
    renderChapterList();

    if (chapter) {
      show(el.pagesBlock);
      show($("editor-delete"));
      renderPages(chapter);
    } else {
      hide(el.pagesBlock);
      hide($("editor-delete"));
    }

    $("f-title").focus();
    el.editor.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function closeEditor() {
    hide(el.editor);
    hide(el.pagesBlock);
    state.current = null;
    state.isNew = false;
    setError(el.editorError, "");
    renderChapterList();
  }

  function collectForm() {
    return {
      lang: $("f-lang").value === "en" ? "en" : "de",
      title: $("f-title").value.trim(),
      description: $("f-desc").value.trim(),
      order: parseInt($("f-order").value, 10) || 0,
      published: $("f-published").checked
    };
  }

  function initEditor() {
    el.editor = $("chapter-editor");
    el.editorTitle = $("editor-title");
    el.editorError = $("editor-error");
    el.pagesBlock = $("pages-block");
    el.pageList = $("page-list");
    el.pagesCount = $("pages-count");
    el.pagesEmpty = $("pages-empty");
    el.pagesError = $("pages-error");
    el.uploadStatus = $("upload-status");

    $("new-chapter-btn").addEventListener("click", function () {
      openEditor(null);
    });

    $("editor-cancel").addEventListener("click", closeEditor);

    $("editor-delete").addEventListener("click", function () {
      if (state.current) deleteChapter(state.current);
    });

    $("chapter-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var payload = collectForm();
      if (!payload.title) {
        setError(el.editorError, "Title is required.");
        return;
      }
      setError(el.editorError, "");
      var saveBtn = $("save-chapter-btn");
      saveBtn.disabled = true;

      var req = state.current
        ? api(API.chapters + "/" + encodeURIComponent(state.current.id), {
            method: "PUT",
            body: payload
          })
        : api(API.chapters, { method: "POST", body: payload });

      req
        .then(function (data) {
          saveBtn.disabled = false;
          state.current = data.chapter;
          state.isNew = false;
          el.editorTitle.textContent = "Edit chapter";
          show(el.pagesBlock);
          show($("editor-delete"));
          renderPages(data.chapter);
          return loadChapters();
        })
        .then(function () {
          var refreshed = findChapter(state.current.id);
          if (refreshed) {
            state.current = refreshed;
            renderPages(refreshed);
          }
          renderChapterList();
        })
        .catch(function (err) {
          saveBtn.disabled = false;
          setError(el.editorError, err.message || "Saving failed.");
        });
    });
  }

  function deleteChapter(chapter) {
    var ok = window.confirm('Delete "' + (chapter.title || chapter.id) + '"? This cannot be undone.');
    if (!ok) return;

    api(API.chapters + "/" + encodeURIComponent(chapter.id), { method: "DELETE" })
      .then(function () {
        if (state.current && state.current.id === chapter.id) closeEditor();
        return loadChapters();
      })
      .catch(function (err) {
        setError(el.editorError, err.message || "Delete failed.");
      });
  }

  /* ------------------------------------------------------------------------
     Pages: render, upload, reorder, spread toggle, delete
     ------------------------------------------------------------------------ */
  function renderPages(chapter) {
    var pages = (chapter && chapter.pages) || [];
    el.pageList.innerHTML = "";
    el.pagesCount.textContent = pages.length + (pages.length === 1 ? " page" : " pages");

    if (!pages.length) {
      show(el.pagesEmpty);
      return;
    }
    hide(el.pagesEmpty);

    pages.forEach(function (page, idx) {
      var li = document.createElement("li");
      li.className = "page-row";
      li.dataset.pageId = page.id;

      var thumb = document.createElement("img");
      thumb.className = "page-row__thumb";
      thumb.src = page.src || "";
      thumb.alt = "";
      thumb.loading = "lazy";
      thumb.addEventListener("error", function () {
        thumb.style.visibility = "hidden";
      });

      var info = document.createElement("div");
      info.className = "page-row__info";
      var order = document.createElement("span");
      order.className = "page-row__order";
      order.textContent = "Page " + (idx + 1) + (page.spread ? " (spread)" : "");
      var fname = document.createElement("span");
      fname.className = "page-row__filename";
      fname.textContent = page.filename || page.src || "";
      info.appendChild(order);
      info.appendChild(fname);

      var spreadLabel = document.createElement("label");
      spreadLabel.className = "page-row__spread";
      var spreadInput = document.createElement("input");
      spreadInput.type = "checkbox";
      spreadInput.checked = !!page.spread;
      spreadInput.setAttribute("aria-label", "Mark page " + (idx + 1) + " as double-page spread");
      spreadLabel.appendChild(spreadInput);
      spreadLabel.appendChild(document.createTextNode("Double-page spread"));
      spreadInput.addEventListener("change", function () {
        toggleSpread(chapter, idx, spreadInput.checked, spreadInput);
      });

      var controls = document.createElement("div");
      controls.className = "page-row__controls";

      var up = makeIconButton("Move up", "M8 12V4M4.5 7.5L8 4l3.5 3.5", function () {
        movePage(chapter, idx, -1);
      });
      var down = makeIconButton("Move down", "M8 4v8M4.5 8.5L8 12l3.5-3.5", function () {
        movePage(chapter, idx, 1);
      });
      var del = makeIconButton("Delete page", "M3 4h10M6 4V2.5h4V4M4.5 4l.6 9.5h5.8L11.5 4", function () {
        deletePage(chapter, page);
      });
      del.classList.add("icon-btn--danger");

      if (idx === 0) up.disabled = true;
      if (idx === pages.length - 1) down.disabled = true;

      controls.appendChild(up);
      controls.appendChild(down);
      controls.appendChild(del);

      li.appendChild(thumb);
      li.appendChild(info);
      li.appendChild(spreadLabel);
      li.appendChild(controls);
      el.pageList.appendChild(li);
    });
  }

  function makeIconButton(label, pathD, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "icon-btn";
    btn.setAttribute("aria-label", label);
    btn.title = label;
    btn.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="' +
      pathD +
      '" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
    btn.addEventListener("click", onClick);
    return btn;
  }

  function savePages(chapter, pages, statusNode) {
    setError(el.pagesError, "");
    return api(API.chapters + "/" + encodeURIComponent(chapter.id), {
      method: "PUT",
      body: { pages: pages }
    })
      .then(function (data) {
        chapter.pages = data.chapter.pages;
        state.current = data.chapter;
        var refreshed = findChapter(chapter.id);
        if (refreshed) refreshed.pages = data.chapter.pages;
        renderPages(chapter);
        if (statusNode) statusNode.textContent = "";
        return data.chapter;
      })
      .catch(function (err) {
        setError(el.pagesError, err.message || "Updating pages failed.");
        throw err;
      });
  }

  function movePage(chapter, idx, delta) {
    var pages = (chapter.pages || []).slice();
    var target = idx + delta;
    if (target < 0 || target >= pages.length) return;
    var tmp = pages[idx];
    pages[idx] = pages[target];
    pages[target] = tmp;
    pages.forEach(function (p, i) {
      p.order = i + 1;
    });
    savePages(chapter, pages);
  }

  function toggleSpread(chapter, idx, checked, input) {
    var pages = (chapter.pages || []).slice();
    if (!pages[idx]) return;
    pages[idx] = Object.assign({}, pages[idx], { spread: checked });
    savePages(chapter, pages).catch(function () {
      input.checked = !checked;
    });
  }

  function deletePage(chapter, page) {
    var ok = window.confirm("Delete this page? This cannot be undone.");
    if (!ok) return;
    api(
      API.chapters + "/" + encodeURIComponent(chapter.id) + "?pageId=" + encodeURIComponent(page.id),
      { method: "DELETE" }
    )
      .then(function (data) {
        chapter.pages = data.chapter.pages;
        state.current = data.chapter;
        var refreshed = findChapter(chapter.id);
        if (refreshed) refreshed.pages = data.chapter.pages;
        renderPages(chapter);
        renderChapterList();
      })
      .catch(function (err) {
        setError(el.pagesError, err.message || "Deleting the page failed.");
      });
  }

  function initUpload() {
    var input = $("page-files");

    input.addEventListener("change", function () {
      var files = Array.prototype.slice.call(input.files || []);
      if (!files.length) return;
      if (!state.current || !state.current.id) {
        setError(el.pagesError, "Save the chapter first, then upload pages.");
        input.value = "";
        return;
      }

      var chapter = state.current;
      var existing = (chapter.pages || []).length;
      var done = 0;
      var failed = 0;
      var firstError = "";

      el.uploadStatus.className = "upload-status is-working";
      setError(el.pagesError, "");
      input.disabled = true;

      // Upload sequentially so order stays predictable.
      var chain = Promise.resolve();
      files.forEach(function (file, i) {
        chain = chain.then(function () {
          el.uploadStatus.textContent =
            "Uploading " + (i + 1) + " of " + files.length + ": " + file.name;
          return uploadPage(chapter, file, existing + i + 1, function (part) {
            el.uploadStatus.textContent =
              "Uploading " +
              (i + 1) +
              " of " +
              files.length +
              ": " +
              file.name +
              part;
          })
            .then(function () {
              done++;
            })
            .catch(function (err) {
              failed++;
              if (!firstError && err && err.message) firstError = err.message;
            });
        });
      });

      chain.then(function () {
        input.disabled = false;
        input.value = "";
        el.uploadStatus.className =
          "upload-status" + (failed ? " is-error" : "");
        el.uploadStatus.textContent = failed
          ? "Uploaded " + done + " of " + files.length + " pages (" + failed + " failed)." +
            (firstError ? " " + firstError : "")
          : "Uploaded " + done + " pages.";
        return refreshCurrentChapter();
      });
    });
  }

  // Vercel rejects request bodies over ~4.5 MB, so anything bigger is
  // sliced into 4 MB chunks and reassembled server-side. The original
  // file bytes are sent unchanged - no client-side recompression.
  var CHUNK_SIZE = 4 * 1024 * 1024;
  var MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

  function makeUploadId() {
    if (window.crypto && window.crypto.randomUUID) {
      try {
        return window.crypto.randomUUID();
      } catch (e) {
        /* fall through */
      }
    }
    return (
      "up-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2, 12)
    );
  }

  function uploadPage(chapter, file, order, progress) {
    if (file.size > MAX_UPLOAD_BYTES) {
      return Promise.reject(
        new Error(file.name + " is larger than the 30 MB limit.")
      );
    }
    var total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE));
    var uploadId = total > 1 ? makeUploadId() : "";
    var chain = Promise.resolve();
    for (var i = 0; i < total; i++) {
      chain = chain.then(
        (function (index) {
          return function () {
            var body =
              total === 1
                ? file
                : file.slice(
                    index * CHUNK_SIZE,
                    Math.min(file.size, (index + 1) * CHUNK_SIZE),
                    file.type || "image/png"
                  );
            if (progress && total > 1) {
              progress(" (part " + (index + 1) + "/" + total + ")");
            }
            return postUpload(chapter, body, file, order, uploadId, index, total);
          };
        })(i)
      );
    }
    return chain;
  }

  function postUpload(chapter, body, file, order, uploadId, index, total) {
    var headers = {
      "Content-Type": file.type || "image/png",
      "X-Chapter-Id": chapter.id,
      "X-Filename": file.name,
      "X-Page-Order": String(order)
    };
    if (uploadId) {
      headers["X-Upload-Id"] = uploadId;
      headers["X-Chunk-Index"] = String(index);
      headers["X-Chunk-Total"] = String(total);
    }
    return fetch("/api/admin/upload", {
      method: "POST",
      headers: headers,
      body: body
    }).then(function (res) {
      return res.json().catch(function () {
        return {};
      }).then(function (data) {
        if (!res.ok) {
          throw new Error(data.error || "Upload failed (" + res.status + ")");
        }
        return data;
      });
    });
  }

  function refreshCurrentChapter() {
    if (!state.current) return Promise.resolve();
    return api(API.chapters + "/" + encodeURIComponent(state.current.id))
      .then(function (data) {
        state.current = data.chapter;
        var inList = findChapter(data.chapter.id);
        if (inList) {
          Object.assign(inList, data.chapter);
        }
        renderPages(data.chapter);
        renderChapterList();
      })
      .catch(function (err) {
        setError(el.pagesError, err.message || "Refreshing pages failed.");
      });
  }

  /* ------------------------------------------------------------------------
     Boot
     ------------------------------------------------------------------------ */
  function init() {
    el.chapterList = $("chapter-list");
    el.chaptersEmpty = $("chapters-empty");
    initAuth();
    initEditor();
    initUpload();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
