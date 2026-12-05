/* Page shell: theme switch and "On this page" highlighting. No libraries.
   The saved theme is applied by an inline script in <head> before first paint;
   this file wires up the buttons and keeps state in sync. */
(() => {
  "use strict";

  const root = document.documentElement;
  const STORAGE_KEY = "theme";
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const buttons = [...document.querySelectorAll("[data-theme-choice]")];
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  function stored() {
    try {
      const t = localStorage.getItem(STORAGE_KEY);
      return t === "light" || t === "dark" ? t : "system";
    } catch (e) {
      return "system";
    }
  }

  function apply(choice) {
    if (choice === "system") root.removeAttribute("data-theme");
    else root.setAttribute("data-theme", choice);
    for (const b of buttons) b.setAttribute("aria-pressed", String(b.dataset.themeChoice === choice));
    const resolved = choice === "system" ? (darkQuery.matches ? "dark" : "light") : choice;
    root.dataset.resolvedTheme = resolved;
    if (themeMeta) {
      themeMeta.setAttribute("content", getComputedStyle(root).getPropertyValue("--paper").trim());
    }
    // Let charts or other components react if they ever need to.
    document.dispatchEvent(new CustomEvent("themechange", { detail: { choice, resolved } }));
  }

  for (const b of buttons) {
    b.addEventListener("click", () => {
      const choice = b.dataset.themeChoice;
      try {
        if (choice === "system") localStorage.removeItem(STORAGE_KEY);
        else localStorage.setItem(STORAGE_KEY, choice);
      } catch (e) { /* storage unavailable: still switch for this visit */ }
      apply(choice);
    });
  }
  darkQuery.addEventListener("change", () => { if (stored() === "system") apply("system"); });
  // Another tab changed the theme.
  window.addEventListener("storage", (e) => { if (e.key === STORAGE_KEY) apply(stored()); });
  apply(stored());

  /* ------------------------------------------------ section highlighting */

  const toc = document.querySelector(".toc");
  const links = toc ? [...toc.querySelectorAll('a[href^="#"]')] : [];
  const targets = links
    .map((a) => document.getElementById(a.getAttribute("href").slice(1)))
    .filter(Boolean)
    .map((h) => h.closest("section") || h);
  if (!targets.length || !("IntersectionObserver" in window)) return;

  const list = toc.querySelector("ol");
  function setCurrent(index) {
    links.forEach((a, i) => {
      if (i === index) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
    // On narrow screens the list scrolls sideways; keep the active link visible
    // without moving the page vertically.
    const a = links[index];
    if (a && list.scrollWidth > list.clientWidth) {
      const left = a.offsetLeft - (list.clientWidth - a.offsetWidth) / 2;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      list.scrollTo({ left, behavior: reduce ? "auto" : "smooth" });
    }
  }

  const visible = new Map();
  const observer = new IntersectionObserver((entries) => {
    for (const e of entries) visible.set(e.target, e.isIntersecting);
    const index = targets.findIndex((t) => visible.get(t));
    if (index >= 0) setCurrent(index);
    else if (window.scrollY < targets[0].offsetTop) setCurrent(-1);
  }, { rootMargin: "-30% 0px -60% 0px" });
  targets.forEach((t) => observer.observe(t));
})();
