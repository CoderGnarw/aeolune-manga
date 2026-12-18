/* ==========================================================================
   Aeolune - main site script
   Mobile nav, scroll reveal, language switcher, door peek, manga reader,
   dynamic copyright year. Vanilla JS, no dependencies.
   ========================================================================== */
(function () {
  "use strict";

  var REDUCED_MOTION =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Set by initReveal; used when live chapter data swaps DOM nodes.
  var revealObserver = null;
  function observeReveal(el) {
    if (!el) return;
    if (revealObserver) revealObserver.observe(el);
    else el.classList.add("is-visible");
  }

  /* ------------------------------------------------------------------------
     Mobile navigation toggle
     ------------------------------------------------------------------------ */
  function initNav() {
    var header = document.querySelector(".site-header");
    var toggle = document.querySelector(".nav-toggle");
    if (!header || !toggle) return;

    function setOpen(open) {
      header.classList.toggle("nav-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    }

    toggle.addEventListener("click", function () {
      setOpen(!header.classList.contains("nav-open"));
    });

    // Close after choosing a destination.
    Array.prototype.forEach.call(
      header.querySelectorAll(".site-nav a"),
      function (link) {
        link.addEventListener("click", function () {
          setOpen(false);
        });
      }
    );

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && header.classList.contains("nav-open")) {
        setOpen(false);
        toggle.focus();
      }
    });

    // Reset state when resizing back to desktop layout.
    window.addEventListener("resize", function () {
      if (window.innerWidth > 860) setOpen(false);
    });
  }

  /* ------------------------------------------------------------------------
     Scroll reveal animations (.reveal, .reveal-d1 .. .reveal-d3)
     ------------------------------------------------------------------------ */
  function initReveal() {
    var els = document.querySelectorAll(".reveal");
    if (!els.length) return;

    if (!("IntersectionObserver" in window)) {
      Array.prototype.forEach.call(els, function (el) {
        el.classList.add("is-visible");
      });
      return;
    }

    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: "0px 0px -6% 0px" }
    );

    Array.prototype.forEach.call(els, function (el) {
      io.observe(el);
    });
    revealObserver = io;
  }

  /* ------------------------------------------------------------------------
     Language switcher: point EN/DE links at the current page's variant.
     ------------------------------------------------------------------------ */
  function variantPath(pathname, lang) {
    var p = pathname
      .replace(/index\.html$/, "")
      .replace(/404\.html$/, "");
    if (p.charAt(0) !== "/") p = "/" + p;
    if (p.length > 1 && p.charAt(p.length - 1) !== "/") p += "/";

    var isDe = p === "/de/" || p.indexOf("/de/") === 0;

    if (lang === "de") {
      if (isDe) return p;
      return p === "/" ? "/de/" : "/de" + p;
    }
    return isDe ? p.slice(3) : p;
  }

  function initLangSwitch() {
    var links = document.querySelectorAll("[data-lang]");
    if (!links.length) return;

    var suffix = location.search + location.hash;

    Array.prototype.forEach.call(links, function (link) {
      var lang = link.getAttribute("data-lang");
      var target = variantPath(location.pathname, lang);
      link.setAttribute("href", target + suffix);
      link.setAttribute("hreflang", lang);

      var pageLang = (document.documentElement.lang || "en").slice(0, 2);
      if (lang === pageLang) {
        link.setAttribute("aria-current", "true");
        link.classList.add("is-active");
      } else {
        link.removeAttribute("aria-current");
        link.classList.remove("is-active");
      }
    });
  }

  /* ------------------------------------------------------------------------
     Manga reader overlay
     ------------------------------------------------------------------------ */
  function initReader() {
    var root = document.getElementById("reader");
    if (!root) return;

    var dataEl = document.getElementById("reader-data");
    var pages = [];
    var totalPages = 0;

    // Re-parsed on every open so live chapter data that arrives after init
    // (admin edits, uploads) is picked up. Empty data never clobbers.
    function readPages() {
      var next = [];
      if (dataEl) {
        try {
          next = JSON.parse(dataEl.textContent) || [];
        } catch (e) {
          next = [];
        }
      }
      if (!next.length) return;
      pages = next;
      var lastLabel = pages[pages.length - 1].label || String(pages.length);
      var totalMatch = /(\d+)(?:-(\d+))?$/.exec(String(lastLabel).trim());
      totalPages = totalMatch
        ? parseInt(totalMatch[2] || totalMatch[1], 10)
        : pages.length;
    }

    readPages();
    if (!pages.length) return;

    var stage = root.querySelector(".reader__stage");
    var viewport = root.querySelector(".reader__viewport");
    var imgA = root.querySelector(".reader__page");
    var imgB = root.querySelector(".reader__page--incoming");
    var counter = root.querySelector(".reader__counter");
    var btnPrev = root.querySelector(".reader__nav--prev");
    var btnNext = root.querySelector(".reader__nav--next");
    var btnClose = root.querySelector(".reader__close");

    if (!imgA || !imgB || !viewport) return;

    var index = 0;
    var isOpen = false;
    var flipping = false;
    var pending = null;
    var activeImg = imgA;
    var lastFocused = null;
    var flipTimers = [];
    var hideTimer = null;

    function clearTimers() {
      flipTimers.forEach(function (t) {
        clearTimeout(t);
        if (t && t.cancel) t.cancel();
      });
      flipTimers = [];
    }

    function clamp(i) {
      return Math.max(0, Math.min(pages.length - 1, i));
    }

    // The counter speaks in page numbers (spreads count as two pages),
    // e.g. "1 / 20", while navigation still moves one image at a time.
    // totalPages is maintained by readPages().

    function currentPageNumber() {
      var label = (pages[index] && pages[index].label) || String(index + 1);
      var m = /(\d+)/.exec(String(label));
      return m ? parseInt(m[1], 10) : index + 1;
    }

    function updateChrome() {
      if (counter) counter.textContent = currentPageNumber() + " / " + totalPages;
      if (btnPrev) btnPrev.disabled = index <= 0;
      if (btnNext) btnNext.disabled = index >= pages.length - 1;
      root.classList.toggle("is-empty", pages.length === 0);
    }

    function preload(i) {
      [i - 1, i + 1].forEach(function (j) {
        if (j >= 0 && j < pages.length) {
          var pre = new Image();
          pre.src = pages[j].src;
        }
      });
    }

    function finishFlip(outgoing, incoming) {
      outgoing.classList.remove("is-active");
      outgoing.style.transform = "";
      outgoing.style.transformOrigin = "";
      outgoing.style.opacity = "";
      outgoing.style.zIndex = "";
      incoming.style.transform = "";
      incoming.style.transformOrigin = "";
      incoming.style.zIndex = "";
      incoming.style.transition = "";
      incoming.style.opacity = "";
      if (incoming.style.animation) incoming.style.animation = "";
      activeImg = incoming;
      flipping = false;
      if (pending) {
        var next = pending;
        pending = null;
        goTo(next.index, next.dir);
      }
    }

    function flipTo(i, dir) {
      var page = pages[i];
      var incoming = activeImg === imgA ? imgB : imgA;
      var outgoing = activeImg;

      index = i;
      updateChrome();
      preload(i);

      incoming.src = page.src;
      incoming.alt =
        page.alt || (page.label ? "Page " + page.label : "Page " + (i + 1));

      if (REDUCED_MOTION || dir === 0) {
        incoming.classList.add("is-active");
        finishFlip(outgoing, incoming);
        // finishFlip cleared both images; keep the new one visible.
        incoming.classList.add("is-active");
        return;
      }

      flipping = true;
      incoming.classList.add("is-active");
      incoming.style.zIndex = "2";
      outgoing.style.zIndex = "1";

      var fromX = dir > 0 ? "7%" : "-7%";
      var toX = dir > 0 ? "-5%" : "5%";
      var inFrom =
        dir > 0
          ? "rotateY(78deg) translateX(" + fromX + ")"
          : "rotateY(-78deg) translateX(" + fromX + ")";
      var outTo =
        dir > 0
          ? "rotateY(-82deg) translateX(" + toX + ")"
          : "rotateY(82deg) translateX(" + toX + ")";
      var inOrigin = dir > 0 ? "right center" : "left center";
      var outOrigin = dir > 0 ? "left center" : "right center";

      incoming.style.transformOrigin = inOrigin;
      outgoing.style.transformOrigin = outOrigin;

      var inAnim = null;
      var outAnim = null;

      if (incoming.animate) {
        inAnim = incoming.animate(
          [
            { transform: inFrom, opacity: 0.35 },
            { transform: "none", opacity: 1 }
          ],
          {
            duration: 560,
            easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
            fill: "both"
          }
        );
        outAnim = outgoing.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: outTo, opacity: 0 }
          ],
          {
            duration: 500,
            easing: "cubic-bezier(0.5, 0.05, 0.75, 0.2)",
            fill: "both"
          }
        );
      } else {
        // Fallback: CSS transitions when the Web Animations API is missing.
        incoming.style.transition = "none";
        incoming.style.transform = inFrom;
        incoming.style.opacity = "0.35";
        outgoing.style.transition = "transform 0.5s ease, opacity 0.5s ease";
        outgoing.style.transform = outTo;
        outgoing.style.opacity = "0";
        requestAnimationFrame(function () {
          if (!flipping) return;
          incoming.style.transition =
            "transform 0.56s ease, opacity 0.56s ease";
          incoming.style.transform = "none";
          incoming.style.opacity = "1";
        });
      }

      var done = false;
      function complete() {
        if (done) return;
        done = true;
        try {
          if (inAnim) inAnim.cancel();
          if (outAnim) outAnim.cancel();
        } catch (e) {
          /* noop */
        }
        finishFlip(outgoing, incoming);
      }

      if (inAnim && inAnim.finished && inAnim.finished.then) {
        inAnim.finished.then(complete).catch(complete);
      } else {
        flipTimers.push(setTimeout(complete, 620));
      }
      // Safety net in case animation events are dropped.
      flipTimers.push(setTimeout(complete, 900));
    }

    function goTo(i, dir) {
      var target = clamp(i);
      if (flipping) {
        pending = { index: target, dir: dir };
        return;
      }
      if (target === index && dir !== 0) {
        // Bumped against the first/last page: gentle no-op.
        return;
      }
      flipTo(target, dir);
    }

    function step(delta) {
      var target = index + delta;
      if (target < 0 || target >= pages.length) return;
      goTo(target, delta > 0 ? 1 : -1);
    }

    function open(i) {
      // Pick up live page data that arrived since init.
      readPages();
      if (!pages.length) return;
      if (isOpen) {
        goTo(clamp(i), clamp(i) >= index ? 1 : -1);
        return;
      }
      // Cancel a pending close so rapid close/open does not blank the reader.
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      lastFocused = document.activeElement;
      isOpen = true;
      root.hidden = false;
      document.body.classList.add("reader-open");
      // Force reflow so the opacity transition runs.
      void root.offsetHeight;
      root.classList.add("is-open");
      flipTo(clamp(i || 0), 0);
      if (btnClose) btnClose.focus();
      document.addEventListener("keydown", onKeydown, true);
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      root.classList.remove("is-open");
      document.removeEventListener("keydown", onKeydown, true);
      document.body.classList.remove("reader-open");

      var hide = function () {
        hideTimer = null;
        if (isOpen) return; // reopened during the fade-out
        root.hidden = true;
        // Reset page images so reopening starts clean.
        imgA.classList.remove("is-active");
        imgB.classList.remove("is-active");
        activeImg = imgA;
        flipping = false;
        pending = null;
        clearTimers();
      };
      if (REDUCED_MOTION) hide();
      else hideTimer = setTimeout(hide, 320);

      if (lastFocused && lastFocused.focus) lastFocused.focus();
    }

    function focusables() {
      // Scoped to the open reader, so only disabled state matters here.
      return Array.prototype.filter.call(
        root.querySelectorAll("button, [href], input, select, textarea, [tabindex]"),
        function (el) {
          return !el.disabled && !el.hidden;
        }
      );
    }

    function onKeydown(e) {
      if (!isOpen) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
        return;
      }
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
        return;
      }
      if (e.key === "Tab") {
        // Trap focus inside the modal.
        var items = focusables();
        if (!items.length) return;
        var first = items[0];
        var last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        } else if (!root.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    // Open triggers: "Read the pages" buttons and page tiles.
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-open-reader]"),
      function (el) {
        el.addEventListener("click", function (e) {
          e.preventDefault();
          open(0);
        });
      }
    );

    // Delegated, so gallery tiles rebuilt by live chapter data keep working.
    document.addEventListener("click", function (e) {
      var t = e.target;
      var tile = t && t.closest ? t.closest("[data-page-index]") : null;
      if (!tile) return;
      var i = parseInt(tile.getAttribute("data-page-index"), 10) || 0;
      open(i);
    });

    if (btnPrev)
      btnPrev.addEventListener("click", function () {
        step(-1);
      });
    if (btnNext)
      btnNext.addEventListener("click", function () {
        step(1);
      });
    if (btnClose) btnClose.addEventListener("click", close);

    // Click the stage: left half goes back, right half goes forward.
    if (viewport) {
      viewport.addEventListener("click", function (e) {
        if (!isOpen) return;
        var rect = viewport.getBoundingClientRect();
        var mid = rect.left + rect.width / 2;
        if (e.clientX < mid) step(-1);
        else step(1);
      });
    }

    // Click on the dim backdrop of the bar area closes (but not on buttons).
    root.addEventListener("click", function (e) {
      if (e.target === root) close();
    });

    updateChrome();
  }

  /* ------------------------------------------------------------------------
     Dynamic copyright year
     ------------------------------------------------------------------------ */
  function initYear() {
    var year = String(new Date().getFullYear());
    Array.prototype.forEach.call(
      document.querySelectorAll("[data-year]"),
      function (el) {
        el.textContent = year;
      }
    );
  }

  /* ------------------------------------------------------------------------
     Broken image fallback for page tiles (placeholders must always render)
     ------------------------------------------------------------------------ */
  function bindTileImage(img) {
    var mark = function () {
      var tile = img.closest(".page-tile");
      if (tile) tile.classList.add("is-broken");
    };
    img.addEventListener("error", mark);
    if (img.complete && img.naturalWidth === 0) mark();
  }

  function initTileImages() {
    Array.prototype.forEach.call(
      document.querySelectorAll(".page-tile img"),
      bindTileImage
    );
  }

  /* ------------------------------------------------------------------------
     Live chapter data: the public pages fetch /api/chapters so admin edits
     (title, description, publish state, uploaded pages) show up on the site.
     Everything degrades to the static markup when the API is unreachable.
     ------------------------------------------------------------------------ */
  // Visual page numbers walk the chapter: a single image consumes one
  // number, a spread consumes two (01, 02-03, 04 ...), matching the
  // static placeholder labels.
  function buildLabels(pages) {
    var next = 1;
    function pad(x) {
      return x < 10 ? "0" + x : String(x);
    }
    return pages.map(function (p) {
      var start = next;
      if (p.spread) {
        next = start + 2;
        return pad(start) + "-" + pad(start + 1);
      }
      next = start + 1;
      return pad(start);
    });
  }

  function totalPagesOf(labels) {
    if (!labels.length) return 0;
    var m = /(\d+)(?:-(\d+))?$/.exec(String(labels[labels.length - 1]).trim());
    return m ? parseInt(m[2] || m[1], 10) : labels.length;
  }

  function setCard(card, ch, readBase, soonText) {
    var label = card.querySelector(".chapter-card__label");
    var target = card;
    var isLink = card.tagName === "A";

    if (ch && !isLink) {
      var a = document.createElement("a");
      a.className = card.className.replace(
        "chapter-card--soon",
        "chapter-card--live"
      );
      while (card.firstChild) a.appendChild(card.firstChild);
      card.parentNode.replaceChild(a, card);
      target = a;
      observeReveal(a);
    } else if (!ch && isLink) {
      var d = document.createElement("div");
      d.className = card.className.replace(
        "chapter-card--live",
        "chapter-card--soon"
      );
      while (card.firstChild) d.appendChild(card.firstChild);
      card.parentNode.replaceChild(d, card);
      target = d;
      observeReveal(d);
    } else if (ch) {
      target.className = card.className.replace(
        "chapter-card--soon",
        "chapter-card--live"
      );
    } else {
      target.className = card.className.replace(
        "chapter-card--live",
        "chapter-card--soon"
      );
    }

    if (ch) {
      target.setAttribute(
        "href",
        ch.order > 1 ? readBase + ch.order + "/" : readBase
      );
      target.setAttribute("aria-label", ch.title || "");
      if (label) label.textContent = ch.title || "";
    } else {
      target.removeAttribute("href");
      target.removeAttribute("aria-label");
      if (label) label.textContent = soonText;
    }
  }

  function applyGrid(chapters, readBase, soonText) {
    var grid = document.querySelector(".chapter-grid");
    if (!grid) return;
    var cards = Array.prototype.slice.call(grid.children);
    cards.forEach(function (card, i) {
      var order = i + 1;
      var ch = null;
      for (var k = 0; k < chapters.length; k++) {
        if ((chapters[k].order || 0) === order) {
          ch = chapters[k];
          break;
        }
      }
      setCard(card, ch, readBase, soonText);
    });
  }

  function applyChapter(ch) {
    var lang = document.body.getAttribute("data-lang") || "en";
    var title = ch.title || "";
    var short =
      title.indexOf(": ") >= 0 ? title.slice(title.indexOf(": ") + 2) : title;

    var heroTitle = document.querySelector(".hero-title");
    if (heroTitle && title) heroTitle.textContent = title;

    var readerTitle = document.querySelector(".reader__title");
    if (readerTitle && short) readerTitle.textContent = short;

    var lead = document.querySelector(".chapter-hero .lead");
    if (lead) {
      if (ch.description) {
        lead.textContent = ch.description;
        lead.hidden = false;
      } else {
        lead.textContent = "";
        lead.hidden = true;
      }
    }

    // Subtitle badge follows the title ("... - The Legend" -> "The Legend").
    var badges = document.querySelectorAll(".badges li");
    if (badges.length >= 3 && short.indexOf(" - ") >= 0) {
      badges[2].textContent = short.slice(short.lastIndexOf(" - ") + 3);
    }

    var pages = (ch.pages || [])
      .filter(function (p) {
        return !!p.src;
      })
      .sort(function (a, b) {
        return (a.order || 0) - (b.order || 0);
      });
    if (!pages.length) return; // No uploads yet: keep the static gallery.

    var labels = buildLabels(pages);

    if (badges.length >= 2) {
      var total = totalPagesOf(labels);
      if (total) {
        badges[1].textContent =
          total + (lang === "de" ? " Seiten" : " pages");
      }
    }

    var brand = short;
    var eyebrow = document.querySelector(".chapter-hero .eyebrow");
    if (eyebrow && eyebrow.textContent.trim()) {
      brand = eyebrow.textContent.trim();
    }

    var data = pages.map(function (p, i) {
      return { src: p.src, label: labels[i], spread: !!p.spread };
    });

    var dataEl = document.getElementById("reader-data");
    if (dataEl) dataEl.textContent = JSON.stringify(data);

    var grid = document.querySelector(".pages-grid");
    if (grid) {
      while (grid.firstChild) grid.removeChild(grid.firstChild);
      data.forEach(function (pg, i) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "page-tile" + (pg.spread ? " page-tile--spread" : "");
        btn.setAttribute("data-page-index", String(i));
        var alt = brand + " page " + pg.label;
        btn.setAttribute("aria-label", alt);

        var img = document.createElement("img");
        img.src = pg.src;
        img.alt = alt;
        img.setAttribute("loading", "lazy");
        img.width = 800;
        img.height = 1131;
        bindTileImage(img);

        var fb = document.createElement("span");
        fb.className = "page-tile__fallback";
        fb.textContent = pg.label;
        var num = document.createElement("span");
        num.className = "page-tile__num";
        num.textContent = pg.label;

        btn.appendChild(img);
        btn.appendChild(fb);
        btn.appendChild(num);
        grid.appendChild(btn);
      });
    }
  }

  function showChapterUnavailable() {
    var hero = document.querySelector(".chapter-hero");
    var pagesSec = document.getElementById("pages");
    var note = document.getElementById("chapter-unavailable");
    if (hero) hero.hidden = true;
    if (pagesSec) pagesSec.hidden = true;
    if (note) note.hidden = false;
  }

  function initLive() {
    var mode = document.body.getAttribute("data-live");
    if (!mode || typeof fetch !== "function") return;

    if (mode === "grid") {
      var readBase =
        document.body.getAttribute("data-read-base") || "/manga/read/";
      var soonCard = document.querySelector(
        ".chapter-card--soon .chapter-card__label"
      );
      var soonText = soonCard ? soonCard.textContent.trim() : "coming soon.";
      var lang = document.body.getAttribute("data-lang");
      fetch("/api/chapters", { cache: "no-store" })
        .then(function (res) {
          return res.ok ? res.json() : null;
        })
        .then(function (data) {
          if (data && data.ok && Array.isArray(data.chapters)) {
            var list = data.chapters.filter(function (c) {
              return !lang || c.lang === lang;
            });
            applyGrid(list, readBase, soonText);
          }
        })
        .catch(function () {});
      return;
    }

    if (mode === "chapter") {
      var id = document.body.getAttribute("data-chapter-id");
      if (!id) return;
      fetch("/api/chapters/" + encodeURIComponent(id), { cache: "no-store" })
        .then(function (res) {
          if (res.status === 404) {
            return res.json().then(
              function (data) {
                return {
                  unavailable: !!(data && data.code === "chapter_unavailable")
                };
              },
              function () {
                return {};
              }
            );
          }
          if (!res.ok) return {};
          return res.json().then(function (data) {
            return { data: data };
          });
        })
        .then(function (r) {
          r = r || {};
          if (r.unavailable) {
            showChapterUnavailable();
            return;
          }
          if (r.data && r.data.ok && r.data.chapter) {
            applyChapter(r.data.chapter);
          }
        })
        .catch(function () {});
    }
  }

  function init() {
    initNav();
    initReveal();
    initLangSwitch();
    initReader();
    initYear();
    initTileImages();
    initLive();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
