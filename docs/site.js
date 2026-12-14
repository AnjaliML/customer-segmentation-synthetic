/* Page shell: theme switch and "On this page" highlighting. No libraries.
   The saved theme is applied by an inline script in <head> before first paint;
   this file wires up the buttons and keeps state in sync. */
(() => {
  "use strict";

  const root = document.documentElement;
  const STORAGE_KEY = "theme";
  const PAPER = { light: "#f7f5ef", dark: "#0e1627" }; // --paper per theme
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const buttons = [...document.querySelectorAll("[data-theme-choice]")];
  const themeMetas = [...document.querySelectorAll('meta[name="theme-color"]')];

  function stored() {
    try {
      const t = localStorage.getItem(STORAGE_KEY);
      return t === "light" || t === "dark" ? t : "system";
    } catch (e) {
      return "system";
    }
  }

  // The live choice is kept in memory, so it still holds when storage is
  // unavailable (private modes, blocked cookies) or the OS theme changes.
  let current = root.hasAttribute("data-theme") ? root.getAttribute("data-theme") : stored();

  function apply(choice) {
    current = choice;
    if (choice === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", choice);
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.themeChoice === choice));
    // Browser UI colour: follow the media-qualified metas for "system",
    // otherwise pin both to the chosen theme.
    for (const m of themeMetas) {
      const media = m.getAttribute("media") || "";
      const own = media.includes("dark") ? PAPER.dark : PAPER.light;
      m.setAttribute("content", choice === "system" ? own : PAPER[choice]);
    }
  }

  for (const b of buttons) {
    b.addEventListener("click", () => {
      const choice = b.dataset.themeChoice;
      try {
        if (choice === "system") localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, choice);
      } catch (e) { /* storage unavailable: the in-memory choice still applies */ }
      apply(choice);
    });
  }
  // Only "system" follows the OS; an explicit choice survives OS changes.
  darkQuery.addEventListener("change", () => { if (current === "system") apply("system"); });
  // Another tab changed the theme, or cleared storage (key === null).
  window.addEventListener("storage", (e) => {
    if (e.key === STORAGE_KEY || e.key === null) apply(stored());
  });
  apply(current);

  /* ------------------------------------------------ section highlighting */

  const toc = document.querySelector(".toc");
  const topbar = document.querySelector(".topbar");
  const links = toc ? [...toc.querySelectorAll('a[href^="#"]')] : [];
  const headings = links
    .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
    .filter(Boolean);
  if (!headings.length) return;

  const list = toc.querySelector("ol");
  const wide = window.matchMedia("(min-width: 1100px)");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let shown = null;

  function setCurrent(index) {
    if (index === shown) return;
    shown = index;
    links.forEach((a, i) => {
      if (i === index) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
    // On narrow screens the list scrolls sideways; keep the active link visible
    // without moving the page vertically.
    const a = links[index];
    if (a && list.scrollWidth > list.clientWidth) {
      const ar = a.getBoundingClientRect(), lr = list.getBoundingClientRect();
      const left = list.scrollLeft + (ar.left - lr.left) - (list.clientWidth - ar.width) / 2;
      list.scrollTo({ left, behavior: reduceMotion.matches ? "auto" : "smooth" });
    }
  }

  // The current section is the last one whose heading has passed a reading
  // line just below the sticky bars (the same place in-page links scroll to).
  // At the bottom of the page the last link wins, so short final sections
  // still become current.
  function update() {
    const bars = Math.max(
      0,
      topbar ? topbar.getBoundingClientRect().bottom : 0,
      !wide.matches && toc ? toc.getBoundingClientRect().bottom : 0,
    );
    const line = bars + Math.min(window.innerHeight * 0.25, 160);
    let index = -1;
    headings.forEach((h, i) => { if (h.getBoundingClientRect().top <= line) index = i; });
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (atBottom && window.scrollY > 0) index = headings.length - 1;
    setCurrent(index);
  }

  let queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; update(); });
  }
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  // Charts and tables render after data loads and change the page height.
  if ("ResizeObserver" in window) new ResizeObserver(schedule).observe(document.body);
  update();
})();
