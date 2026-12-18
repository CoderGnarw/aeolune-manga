/* Aeolune - early load script.
   Runs in <head> before CSS finishes rendering:
   - Sets the dark bronze background immediately (no white flash on load).
   - Marks the document as themed so no flash of unstyled bronze content occurs. */
(function () {
  "use strict";

  var root = document.documentElement;

  // Deepest bronze background, applied before the stylesheet can paint.
  root.style.backgroundColor = "#0a0806";
  root.style.colorScheme = "dark";

  // Flag that early theme is active (used as a progressive-enhancement hook).
  root.className += (root.className ? " " : "") + "early-theme";

  // Remember the theme choice for future visits (bronze dark is the only theme).
  try {
    localStorage.setItem("aeolune-theme", "bronze-dark");
  } catch (e) {
    /* storage unavailable: ignore */
  }
})();
