/* Customer segmentation page. Vanilla JS + inline SVG, no libraries.
   All numbers come from data/segments.json (built by scripts/build_site_data.py). */
(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const nf = (digits) => new Intl.NumberFormat("en-GB", {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  });
  const nfAuto = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });
  const $ = (id) => document.getElementById(id);

  function el(tag, attrs = {}, children = []) {
    const node = tag.startsWith("svg:")
      ? document.createElementNS(SVG_NS, tag.slice(4))
      : document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === "text") node.textContent = value;
      else if (key === "style") node.setAttribute("style", value);
      else node.setAttribute(key, value === true ? "" : value);
    }
    for (const child of [].concat(children)) {
      if (child) node.append(child);
    }
    return node;
  }

  const segColour = (id) => `var(--s${id})`;

  function formatValue(feature, value) {
    if (feature.unit === "USD") return `USD ${nf(2).format(value)}`;
    return `${nfAuto.format(value)} ${feature.unit}`;
  }

  function niceTicks(min, max, count) {
    const span = max - min || 1;
    const raw = span / count;
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
    const start = Math.floor(min / step) * step;
    const ticks = [];
    // Always end on a tick at or above the maximum so no point sits above the grid.
    for (let t = start; ; t += step) {
      ticks.push(+t.toFixed(10));
      if (t >= max - 1e-12) break;
    }
    return ticks;
  }

  /* ---------------------------------------------------------------- k charts */

  function lineChart(svg, rows, key, opts) {
    const W = 360, H = 220, m = { l: 52, r: 14, t: 22, b: 34 };
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.replaceChildren();
    const ks = rows.map((r) => r.k);
    const vals = rows.map((r) => r[key]);
    const ticks = niceTicks(Math.min(...vals), Math.max(...vals), 4);
    const y0 = ticks[0], y1 = ticks[ticks.length - 1];
    const x = (k) => m.l + ((k - ks[0]) / (ks[ks.length - 1] - ks[0])) * (W - m.l - m.r);
    const y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);

    for (const t of ticks) {
      svg.append(el("svg:line", { class: "grid", x1: m.l, x2: W - m.r, y1: y(t), y2: y(t) }));
      svg.append(el("svg:text", {
        x: m.l - 8, y: y(t) + 4, "text-anchor": "end", text: opts.tick(t),
      }));
    }
    svg.append(el("svg:line", { class: "axis", x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b }));
    for (const k of ks) {
      svg.append(el("svg:text", { x: x(k), y: H - m.b + 16, "text-anchor": "middle", text: k }));
    }
    svg.append(el("svg:text", {
      x: (m.l + W - m.r) / 2, y: H - 2, "text-anchor": "middle", text: "Number of clusters (k)",
    }));

    // Chosen k marker.
    svg.append(el("svg:line", {
      class: "guide", x1: x(opts.chosen), x2: x(opts.chosen), y1: m.t - 6, y2: H - m.b,
    }));
    svg.append(el("svg:text", {
      class: "chosen-label", x: x(opts.chosen), y: m.t - 10, "text-anchor": "middle",
      text: `chosen k = ${opts.chosen}`,
    }));

    svg.append(el("svg:path", {
      class: "series",
      d: rows.map((r, i) => `${i ? "L" : "M"}${x(r.k)},${y(r[key])}`).join(""),
    }));
    const dots = new Map();
    for (const r of rows) {
      const dot = el("svg:circle", { class: "dot", cx: x(r.k), cy: y(r[key]), r: 4 });
      dots.set(r.k, dot);
      svg.append(dot);
    }
    const sel = el("svg:line", { class: "guide", y1: m.t, y2: H - m.b, style: "opacity:0.6" });
    svg.insertBefore(sel, svg.firstChild);

    return {
      kFromClientX(clientX) {
        const rect = svg.getBoundingClientRect();
        const px = ((clientX - rect.left) / rect.width) * W;
        let best = ks[0];
        for (const k of ks) if (Math.abs(x(k) - px) < Math.abs(x(best) - px)) best = k;
        return best;
      },
      select(k) {
        for (const [dk, dot] of dots) {
          dot.classList.toggle("selected", dk === k);
          dot.setAttribute("r", dk === k ? 6 : 4);
        }
        sel.setAttribute("x1", x(k));
        sel.setAttribute("x2", x(k));
      },
    };
  }

  function initK(data) {
    const rows = data.k_sweep;
    const chosen = data.chosen_k;
    const best = rows.reduce((a, b) => (b.silhouette > a.silhouette ? b : a));
    const charts = [
      lineChart($("inertia-chart"), rows, "inertia", {
        chosen, tick: (t) => `${nfAuto.format(t / 1000)}k`,
      }),
      lineChart($("silhouette-chart"), rows, "silhouette", {
        chosen, tick: (t) => nf(2).format(t),
      }),
    ];
    const buttons = new Map();
    let pinned = chosen;

    function show(k) {
      const r = rows.find((row) => row.k === k);
      const i = rows.indexOf(r);
      charts.forEach((c) => c.select(k));
      const drop = i > 0
        ? ` Going from k = ${k - 1} to ${k} lowers inertia by ${nf(1).format(100 * (1 - r.inertia / rows[i - 1].inertia))}%.`
        : "";
      const note = [
        k === chosen ? "This is the default view for comparing segment profiles." : "",
        k === best.k ? "Highest sampled silhouette among the tested values of k." : "",
      ].filter(Boolean).map((sentence) => ` ${sentence}`).join("");
      const readout = $("k-readout");
      readout.replaceChildren(
        el("strong", { text: `k = ${k}` }),
        document.createTextNode(
          ` · inertia ${nf(2).format(r.inertia)} · silhouette ${nf(4).format(r.silhouette)}.${drop}${note}`,
        ),
      );
    }

    function pin(k) {
      pinned = k;
      for (const [bk, b] of buttons) b.setAttribute("aria-pressed", String(bk === k));
      show(k);
    }

    const group = $("k-buttons");
    for (const r of rows) {
      const b = el("button", {
        type: "button", class: "k-button", "aria-pressed": "false",
        "aria-label": `k = ${r.k}${r.k === chosen ? " (chosen)" : ""}`, text: r.k,
      });
      b.addEventListener("click", () => pin(r.k));
      buttons.set(r.k, b);
      group.append(b);
    }
    group.addEventListener("keydown", (e) => {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      const ks = rows.map((r) => r.k);
      const next = ks[Math.min(ks.length - 1, Math.max(0, ks.indexOf(pinned) + (e.key === "ArrowRight" ? 1 : -1)))];
      pin(next);
      buttons.get(next).focus();
      e.preventDefault();
    });

    ["inertia-chart", "silhouette-chart"].forEach((id, i) => {
      const svg = $(id);
      svg.addEventListener("pointermove", (e) => show(charts[i].kFromClientX(e.clientX)));
      svg.addEventListener("pointerleave", () => show(pinned));
      svg.addEventListener("click", (e) => pin(charts[i].kFromClientX(e.clientX)));
    });
    pin(chosen);
  }

  /* ------------------------------------------------------- segment explorer */

  function initSegments(data) {
    const feats = data.features;
    const segs = data.segments;
    const overall = data.overall_median;
    const scaleMax = Object.fromEntries(feats.map((f) => [
      f.key, Math.max(overall[f.key], ...segs.map((s) => s.median[f.key])) * 1.05,
    ]));
    const tabs = $("segment-tabs");
    const panel = $("segment-panel");
    const tabButtons = [];

    function render(seg) {
      tabButtons.forEach((b, i) => {
        const on = i === seg.id;
        b.setAttribute("aria-selected", String(on));
        b.tabIndex = on ? 0 : -1;
      });
      panel.setAttribute("aria-labelledby", `seg-tab-${seg.id}`);
      panel.style.setProperty("--c", segColour(seg.id));

      const head = el("div", { class: "segment-head" }, [
        el("h3", {}, [
          el("span", { class: "swatch", style: `--c:${segColour(seg.id)}`, "aria-hidden": "true" }),
          document.createTextNode(`Cluster ${seg.id} · ${seg.name}`),
        ]),
        el("span", {
          class: "size",
          text: `${nf(0).format(seg.customers)} customers · ${nf(2).format(seg.percent)}% of all`,
        }),
      ]);
      const share = el("div", {
        class: "share-track", role: "img",
        "aria-label": `${nf(2).format(seg.percent)}% of all customers`,
      }, el("div", { class: "share-fill", style: `width:${seg.percent}%;--c:${segColour(seg.id)}` }));

      const key = el("div", { class: "key", "aria-hidden": "true" }, [
        el("span", {}, [el("i", { style: `--c:${segColour(seg.id)}` }), document.createTextNode(`Cluster ${seg.id} median`)]),
        el("span", {}, [el("i", { style: "--c:var(--neutral-bar)" }), document.createTextNode("All-customer median")]),
      ]);

      const profile = el("div", { class: "profile" });
      for (const f of feats) {
        const segVal = seg.median[f.key];
        const allVal = overall[f.key];
        const bar = (value, colour, label) => el("div", { class: "bar" }, [
          el("div", { class: "track" }, el("div", {
            class: "fill", style: `width:${(100 * value) / scaleMax[f.key]}%;--c:${colour}`,
          })),
          el("span", { class: "value" }, [
            document.createTextNode(`${label} `),
            el("b", { text: formatValue(f, value) }),
          ]),
        ]);
        profile.append(el("div", { class: "profile-row" }, [
          el("div", { class: "label" }, [
            document.createTextNode(f.label),
            el("small", {
              text: `Mean ${nfAuto.format(seg.mean[f.key])} ± ${nfAuto.format(seg.std[f.key])} (sd)`,
            }),
          ]),
          el("div", { class: "bars", title: f.help }, [
            bar(segVal, segColour(seg.id), "Segment"),
            bar(allVal, "var(--neutral-bar)", "All"),
          ]),
        ]));
      }
      const desc = el("p", { text: seg.description });
      const recencyNote = el("p", {
        class: "status",
        text: "Recency counts days since the last order, so a shorter bar means a more recent customer.",
      });
      panel.replaceChildren(head, share, key, profile, desc, recencyNote);
    }

    segs.forEach((seg, i) => {
      const b = el("button", {
        type: "button", role: "tab", id: `seg-tab-${seg.id}`,
        "aria-controls": "segment-panel", "aria-selected": "false", tabindex: "-1",
      }, [
        el("span", { class: "swatch", style: `--c:${segColour(seg.id)}`, "aria-hidden": "true" }),
        document.createTextNode(`${seg.id} ${seg.name}`),
      ]);
      b.addEventListener("click", () => render(seg));
      b.addEventListener("keydown", (e) => {
        const dir = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        let target = null;
        if (dir) target = (i + dir + segs.length) % segs.length;
        if (e.key === "Home") target = 0;
        if (e.key === "End") target = segs.length - 1;
        if (target === null) return;
        e.preventDefault();
        render(segs[target]);
        tabButtons[target].focus();
      });
      tabButtons.push(b);
      tabs.append(b);
    });
    render(segs[0]);

    // Table view of all medians.
    const head = el("tr", {}, [el("th", { scope: "col", text: "Segment" }),
      el("th", { scope: "col", text: "Customers" }), el("th", { scope: "col", text: "Share" }),
      ...feats.map((f) => el("th", { scope: "col", text: `${f.label} (${f.unit})` }))]);
    const body = segs.map((s) => el("tr", {}, [
      el("th", { scope: "row", text: `${s.id} ${s.name}` }),
      el("td", { text: nf(0).format(s.customers) }),
      el("td", { text: `${nf(2).format(s.percent)}%` }),
      ...feats.map((f) => el("td", { text: nfAuto.format(s.median[f.key]) })),
    ]));
    body.push(el("tr", {}, [
      el("th", { scope: "row", text: "All customers" }),
      el("td", { text: nf(0).format(data.meta.customers) }), el("td", { text: "100%" }),
      ...feats.map((f) => el("td", { text: nfAuto.format(overall[f.key]) })),
    ]));
    $("segment-table").append(el("table", {}, [el("thead", {}, head), el("tbody", {}, body)]));
  }

  /* ---------------------------------------------------------------- overlap */

  // Marker shapes give each segment a second, non-colour cue.
  function shapePath(id, x, y, r) {
    switch (id % 5) {
      case 0: return `M${x - r},${y}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0`;
      case 1: return `M${x - r},${y - r}h${2 * r}v${2 * r}h${-2 * r}z`;
      case 2: return `M${x},${y - r * 1.2}L${x + r * 1.1},${y + r * 0.8}H${x - r * 1.1}z`;
      case 3: return `M${x},${y - r * 1.3}L${x + r * 1.3},${y}L${x},${y + r * 1.3}L${x - r * 1.3},${y}z`;
      default: {
        const a = r * 0.45;
        return `M${x - a},${y - r}h${2 * a}v${r - a}h${r - a}v${2 * a}h${a - r}v${r - a}h${-2 * a}v${a - r}h${a - r}v${-2 * a}h${r - a}z`;
      }
    }
  }

  function initOverlap(data) {
    const host = $("overlap-body");
    const proj = data.projection;
    // If there are no projection coordinates, show an empty-state note.
    if (!proj || !proj.pca || !proj.tsne) {
      host.textContent = "Projection data is unavailable.";
      return;
    }

    const segs = data.segments;
    const visible = new Set(segs.map((s) => s.id));
    let view = "pca";
    const W = 600, H = 420, pad = 16;

    const toggle = el("div", { class: "button-row", role: "group", "aria-label": "Projection" });
    const viewButtons = {};
    for (const [key, label] of [["pca", "PCA"], ["tsne", "t-SNE"]]) {
      const b = el("button", { type: "button", "aria-pressed": String(key === view), text: label });
      b.addEventListener("click", () => {
        view = key;
        Object.entries(viewButtons).forEach(([k, btn]) => btn.setAttribute("aria-pressed", String(k === key)));
        draw();
      });
      viewButtons[key] = b;
      toggle.append(b);
    }

    const legend = el("div", { class: "button-row legend", role: "group", "aria-label": "Show or hide segments" });
    for (const s of segs) {
      const b = el("button", { type: "button", "aria-pressed": "true" }, [
        el("span", { class: "swatch", style: `--c:${segColour(s.id)}`, "aria-hidden": "true" }),
        document.createTextNode(`${s.id} ${s.name}`),
      ]);
      b.addEventListener("click", () => {
        if (visible.has(s.id)) visible.delete(s.id); else visible.add(s.id);
        b.setAttribute("aria-pressed", String(visible.has(s.id)));
        draw();
      });
      legend.append(b);
    }

    const svg = el("svg:svg", {
      class: "chart", viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": "Scatter of synthetic customers coloured by segment",
    });
    const tip = el("div", { class: "tooltip", hidden: true });
    const wrap = el("div", { class: "scatter-wrap" }, [svg, tip]);
    const caption = el("figcaption", { class: "status" });
    const card = el("figure", { class: "card scatter-card" }, [wrap, caption]);
    host.append(toggle, legend, card);

    let placed = [];
    // Deterministic shuffle (seeded mulberry32 + Fisher-Yates): the same draw
    // order on every load, independent of segment id. PCA and t-SNE share it.
    const drawOrder = (() => {
      let seed = 42;
      const rand = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const order = proj.pca.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    })();
    // Keep markers at least 3 px in radius on screen so the shapes stay
    // distinguishable on narrow screens; wide charts keep the 2.6 default.
    function markerRadius() {
      const w = svg.getBoundingClientRect().width;
      return w > 0 ? Math.max(2.6, (3 * W) / w) : 2.6;
    }
    function draw() {
      const r = markerRadius();
      const pts = proj[view];
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
      const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
      const sx = (v) => pad + ((v - x0) / (x1 - x0 || 1)) * (W - 2 * pad);
      const sy = (v) => H - pad - ((v - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
      svg.replaceChildren(el("svg:rect", {
        x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 10, fill: "none", class: "axis",
      }));
      placed = [];
      // One element per customer, drawn in a fixed shuffled order so no segment
      // is systematically buried under later ones. Opaque fills keep each colour
      // at its validated contrast; each marker's surface-coloured outline
      // (painted under the fill, see styles.css) separates it from neighbours.
      const layer = document.createDocumentFragment();
      for (const i of drawOrder) {
        const p = pts[i];
        if (!visible.has(p[2])) continue;
        const px = sx(p[0]), py = sy(p[1]);
        layer.append(el("svg:path", { class: "pt", d: shapePath(p[2], px, py, r), fill: segColour(p[2]) }));
        placed.push([px, py, p[2]]);
      }
      svg.append(layer);
      const label = view === "pca"
        ? `PCA view: PC1 ${nf(2).format(100 * data.pca.variance[0])}% and PC2 ${nf(2).format(100 * data.pca.variance[1])}% of the variance.`
        : `t-SNE view, perplexity ${proj.perplexity}. Axes and between-group distances have no direct meaning.`;
      caption.textContent = `${label} ${nf(0).format(proj.sample_size)} customers; each marker shape matches one segment.`;
      tip.hidden = true;
    }

    function nearest(e) {
      const rect = svg.getBoundingClientRect();
      const k = W / rect.width;
      const px = (e.clientX - rect.left) * k, py = (e.clientY - rect.top) * k;
      let best = null, bestD = (14 * k) ** 2;
      for (const p of placed) {
        const d = (p[0] - px) ** 2 + (p[1] - py) ** 2;
        if (d < bestD) { bestD = d; best = p; }
      }
      return { best, rect, k };
    }
    function showTip(e) {
      const { best, rect, k } = nearest(e);
      if (!best) { tip.hidden = true; return; }
      const s = segs[best[2]];
      tip.textContent = `Cluster ${s.id} · ${s.name}`;
      tip.hidden = false;
      const left = best[0] / k, top = best[1] / k;
      tip.style.left = `${Math.min(Math.max(left - tip.offsetWidth / 2, 0), rect.width - tip.offsetWidth)}px`;
      tip.style.top = `${Math.max(top - tip.offsetHeight - 10, 0)}px`;
    }
    svg.addEventListener("pointermove", showTip);
    svg.addEventListener("pointerdown", showTip);
    svg.addEventListener("pointerleave", () => { tip.hidden = true; });
    let resizeTimer;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(draw, 150);
    });
    draw();
  }

  function initLoadings(data) {
    const rows = data.features.map((f) => el("tr", {}, [
      el("th", { scope: "row", text: f.label }),
      ...data.pca.loadings[f.key].map((v) => el("td", { text: nf(3).format(v) })),
    ]));
    $("loadings-table").append(el("table", {}, [
      el("thead", {}, el("tr", {}, [
        el("th", { scope: "col", text: "Feature" }),
        el("th", { scope: "col", text: `PC1 (${nf(2).format(100 * data.pca.variance[0])}%)` }),
        el("th", { scope: "col", text: `PC2 (${nf(2).format(100 * data.pca.variance[1])}%)` }),
      ])),
      el("tbody", {}, rows),
    ]));
  }

  /* ------------------------------------------------------------------- boot */

  fetch("data/segments.json?v=synthetic-1")
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then((data) => {
      initK(data);
      initSegments(data);
      initOverlap(data);
      initLoadings(data);
      $("customer-count").textContent = nf(0).format(data.meta.customers);
      $("segment-count").textContent = nf(0).format(data.chosen_k);
      const best = data.k_sweep.reduce((a, b) => a.silhouette >= b.silhouette ? a : b);
      $("best-silhouette").textContent = `The highest sampled silhouette is ${nf(3).format(best.silhouette)} at k = ${best.k}.`;
      $("chosen-score").textContent = nf(3).format(data.k_sweep.find((row) => row.k === data.chosen_k).silhouette);
    })
    .catch((err) => {
      const box = $("load-error");
      box.hidden = false;
      box.textContent = `The chart data could not be loaded (${err.message}). Serve the docs/ folder over HTTP, for example with python3 -m http.server.`;
    });
})();
