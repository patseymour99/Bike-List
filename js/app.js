/* ============================================================
   THE GARAGE — dashboard app
   Reads BIKES from js/data.js and renders every view.
   No dependencies; all charts are hand-rolled SVG.
   ============================================================ */

(function () {
  "use strict";

  const NOW = new Date().getFullYear();
  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ---------- data prep ---------- */

  const bikes = BIKES.map((b, i) => ({
    ...b,
    seq: i + 1,
    stroke: /2-stroke/i.test(b.engine || "") ? "Two-stroke" : "Four-stroke",
    origin: (typeof MAKE_INFO !== "undefined" && MAKE_INFO[b.make]) || { country: "Elsewhere", flag: "🏁" },
    pw: b.hp && b.kg ? b.hp / b.kg : null,
  }));
  const bySeq = new Map(bikes.map((b) => [b.seq, b]));

  const CATEGORIES = ["Off-road", "Trials", "Road", "Adventure", "Scooter", "Classic", "Mini"];

  // Brand counts; the top 7 marques get the categorical slots (fixed order,
  // never cycled), everything else folds into a grey "Other marques".
  const brandCount = new Map();
  bikes.forEach((b) => brandCount.set(b.make, (brandCount.get(b.make) || 0) + 1));
  const brandsByCount = [...brandCount.keys()].sort((a, b) =>
    brandCount.get(b) - brandCount.get(a) ||
    bikes.findIndex((x) => x.make === a) - bikes.findIndex((x) => x.make === b)
  );
  const topBrands = brandsByCount.slice(0, 7);
  const brandColor = (make) => {
    const idx = topBrands.indexOf(make);
    return idx >= 0 ? `var(--series-${idx + 1})` : "var(--text-muted)";
  };

  const knownYears = bikes.filter((b) => b.year !== null);
  const oldest = knownYears.reduce((a, b) => (b.year < a.year ? b : a));
  const newest = knownYears.reduce((a, b) => (b.year > a.year ? b : a));

  /* ---------- tiny DOM/SVG helpers ---------- */

  const $ = (sel) => document.querySelector(sel);
  function el(tag, attrs, text) {
    const n = document.createElement(tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function svgEl(tag, attrs, text) {
    const n = document.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------- tooltip ---------- */

  const tip = $("#tooltip");
  function showTip(html, evt) {
    tip.innerHTML = html;
    tip.hidden = false;
    const pad = 14;
    let x = evt.clientX + pad;
    let y = evt.clientY + pad;
    const r = tip.getBoundingClientRect();
    if (x + r.width > window.innerWidth - 8) x = evt.clientX - r.width - pad;
    if (y + r.height > window.innerHeight - 8) y = evt.clientY - r.height - pad;
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }
  function hideTip() { tip.hidden = true; }
  function bindTip(node, htmlFn) {
    node.addEventListener("mousemove", (e) => showTip(htmlFn(), e));
    node.addEventListener("mouseleave", hideTip);
  }
  const bikeTip = (b) =>
    `<div class="tt-title">#${b.seq} · ${b.make} ${b.model}</div>
     <div class="tt-sub">${b.year !== null ? b.year + " · " : ""}${b.cc}cc ${b.engine ? b.engine.toLowerCase() : ""} · ${b.category}</div>`;

  /* ---------- linked highlighting ----------
     Every mark that represents one bike (card, timeline dot, spree dot,
     power dot) carries class "linked" + data-seq. Hovering any of them
     spotlights that bike everywhere. */

  function setHighlight(seq) {
    document.querySelectorAll(".linked").forEach((n) => {
      const match = seq !== null && Number(n.dataset.seq) === seq;
      n.classList.toggle("dim", seq !== null && !match);
      n.classList.toggle("hl", match);
    });
  }
  // touch screens fire mouseenter on tap and never mouseleave, which would
  // leave everything else dimmed — spotlight-on-hover is for pointers only
  const canHover = window.matchMedia("(hover: hover)").matches;
  function linkNode(node, b) {
    node.classList.add("linked");
    node.dataset.seq = b.seq;
    if (!canHover) return;
    node.addEventListener("mouseenter", () => setHighlight(b.seq));
    node.addEventListener("mouseleave", () => setHighlight(null));
  }

  /* ---------- theme toggle ---------- */

  const root = document.documentElement;
  const savedTheme = localStorage.getItem("garage-theme");
  if (savedTheme) root.dataset.theme = savedTheme;
  $("#themeToggle").addEventListener("click", () => {
    const dark = root.dataset.theme
      ? root.dataset.theme === "dark"
      : window.matchMedia("(prefers-color-scheme: dark)").matches;
    const next = dark ? "light" : "dark";
    root.dataset.theme = next;
    localStorage.setItem("garage-theme", next);
  });

  if (typeof SAMPLE_DATA !== "undefined" && SAMPLE_DATA) {
    $("#sampleBanner").hidden = false;
  }
  const ownerFirst = (typeof OWNER !== "undefined" ? OWNER : "Andrew").split(" ")[0];
  $("#taglineText").textContent =
    `Every motorbike ${ownerFirst} has owned since ${COLLECTING_SINCE} — all ${bikes.length} of them`;

  /* ---------- owner edits (photos + thoughts) ----------

     Andrew can attach his own photo and his own words to any bike, straight
     from its detail card. Edits live in IndexedDB in this browser — photos
     are resized/compressed on the way in — and can be exported to a JSON
     backup and restored in another browser. A custom photo always beats
     every other image source. */

  const edits = new Map(); // seq -> { seq, thoughts?, photo?: Blob, photoURL? }
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open("andrews-garage", 1);
          req.onupgradeneeded = () => req.result.createObjectStore("edits", { keyPath: "seq" });
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch { resolve(null); } // private mode etc: edits become session-only
      });
    }
    return dbPromise;
  }
  async function dbGetAll() {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      const req = db.transaction("edits", "readonly").objectStore("edits").getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    });
  }
  async function dbWrite(rec, del) {
    const db = await openDb();
    if (!db) return;
    return new Promise((resolve) => {
      const store = db.transaction("edits", "readwrite").objectStore("edits");
      const req = del ? store.delete(rec.seq) : store.put(rec);
      req.onsuccess = resolve;
      req.onerror = resolve;
    });
  }

  async function saveEdit(seq, patch) {
    const cur = edits.get(seq) || { seq };
    const next = { seq, thoughts: cur.thoughts, photo: cur.photo, ...patch };
    if (!next.thoughts) delete next.thoughts;
    if (!next.photo) delete next.photo;
    if (cur.photoURL && next.photo !== cur.photo) URL.revokeObjectURL(cur.photoURL);
    if (!next.thoughts && !next.photo) {
      edits.delete(seq);
      await dbWrite({ seq }, true);
    } else {
      await dbWrite({ seq: next.seq, thoughts: next.thoughts, photo: next.photo });
      if (next.photo) next.photoURL = next.photo === cur.photo ? cur.photoURL : URL.createObjectURL(next.photo);
      edits.set(seq, next);
    }
    updateEditCount();
  }

  async function processPhoto(file) {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d").drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode failed"))), "image/jpeg", 0.85));
  }

  function updateEditCount() {
    const photos = [...edits.values()].filter((e) => e.photo).length;
    const notes = [...edits.values()].filter((e) => e.thoughts).length;
    $("#editCount").textContent = photos || notes
      ? `${photos} photo${photos === 1 ? "" : "s"} and ${notes} note${notes === 1 ? "" : "s"} saved in this browser.`
      : "Photos and thoughts you add are saved in this browser.";
  }

  const blobToDataURL = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });

  $("#exportEdits").addEventListener("click", async () => {
    const out = [];
    for (const e of edits.values()) {
      out.push({ seq: e.seq, thoughts: e.thoughts || "", photo: e.photo ? await blobToDataURL(e.photo) : null });
    }
    const blob = new Blob([JSON.stringify({ garage: typeof OWNER !== "undefined" ? OWNER : "", exported: new Date().toISOString(), edits: out }, null, 2)],
      { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "andrews-garage-backup.json" });
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $("#importEdits").addEventListener("click", () => $("#importFile").click());
  $("#importFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      for (const rec of data.edits || []) {
        const seq = Number(rec.seq);
        if (!bySeq.has(seq)) continue;
        const photo = rec.photo ? await (await fetch(rec.photo)).blob() : null;
        await saveEdit(seq, { thoughts: (rec.thoughts || "").trim(), photo });
      }
      renderGarage();
    } catch {
      alert("Sorry — that didn't look like a garage backup file.");
    }
  });

  /* ---------- KPI row ---------- */

  function renderKpis() {
    const row = $("#kpiRow");
    const years = NOW - COLLECTING_SINCE;
    const biggest = bikes.reduce((a, b) => (b.cc > a.cc ? b : a));
    const totalHp = bikes.reduce((s, b) => s + (b.hp || 0), 0);
    const kpis = [
      { label: "Bikes owned", value: bikes.length, note: `since ${COLLECTING_SINCE}` },
      { label: "Buying rate", value: (bikes.length / years).toFixed(1), note: "bikes a year, every year" },
      { label: "Marques ridden", value: brandsByCount.length, note: `${topBrands[0]} leads with ${brandCount.get(topBrands[0])}` },
      { label: "Vintage span", value: `${newest.year - oldest.year} yrs`, note: `${oldest.year} Bullet to ${newest.year} ${newest.model}` },
      { label: "Biggest engine", value: `${biggest.cc}cc`, note: `${biggest.make} ${biggest.model}` },
      { label: "Combined power", value: `${totalHp.toLocaleString()} hp`, note: "every engine at full noise" },
    ];
    kpis.forEach((k) => {
      const t = el("div", { class: "stat-tile" });
      t.append(
        el("div", { class: "stat-label" }, k.label),
        el("div", { class: "stat-value" }, String(k.value)),
        el("div", { class: "stat-note" }, k.note)
      );
      row.append(t);
    });
  }

  /* ---------- brand legend ---------- */

  function renderLegend() {
    const box = $("#brandLegend");
    [...topBrands, "Other marques"].forEach((m) => {
      const item = el("span", { class: "legend-item" });
      const sw = el("span", { class: "legend-swatch" });
      sw.style.background = m === "Other marques" ? "var(--text-muted)" : brandColor(m);
      item.append(sw, document.createTextNode(m));
      box.append(item);
    });
  }

  /* ---------- vintage timeline (stacked dots per model year) ---------- */

  const vintageDots = new Map(); // seq -> circle, for the replay

  function renderVintage() {
    const padL = 20, padR = 20, padB = 30, padT = 30;
    const W = 1080, dotR = 6, dotGap = 15;
    const y0 = 1950, y1 = NOW + 1;
    const x = (yr) => padL + ((yr - y0) / (y1 - y0)) * (W - padL - padR);

    const byYear = new Map();
    knownYears.forEach((b) => {
      if (!byYear.has(b.year)) byYear.set(b.year, []);
      byYear.get(b.year).push(b);
    });
    const maxStack = Math.max(...[...byYear.values()].map((v) => v.length));
    const H = padT + maxStack * dotGap + padB + 10;
    const baseY = H - padB;

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Bikes by model year" });

    for (let yr = 1950; yr <= y1; yr += 10) {
      svg.append(svgEl("line", { x1: x(yr), y1: padT - 6, x2: x(yr), y2: baseY, class: "gridline" }));
      svg.append(svgEl("text", { x: x(yr), y: baseY + 18, "text-anchor": "middle", class: "axis-label" }, String(yr)));
    }
    svg.append(svgEl("line", { x1: padL, y1: baseY, x2: W - padR, y2: baseY, class: "baseline-line" }));

    byYear.forEach((list, yr) => {
      list.forEach((b, i) => {
        const dot = svgEl("circle", {
          cx: x(yr), cy: baseY - dotR - 1 - i * dotGap, r: dotR,
          fill: brandColor(b.make), stroke: "var(--surface-1)", "stroke-width": 2,
          class: "clickable",
        });
        bindTip(dot, () => bikeTip(b));
        linkNode(dot, b);
        dot.addEventListener("click", () => openModal(b.seq));
        vintageDots.set(b.seq, dot);
        svg.append(dot);
      });
    });

    // selective labels on the two ends of the span, pinned to the top edge
    svg.append(svgEl("text", { x: x(oldest.year), y: 14, "text-anchor": "start", class: "bar-label" },
      `’${String(oldest.year).slice(2)} ${oldest.make} ${oldest.model}`));
    svg.append(svgEl("text", { x: W - padR, y: 14, "text-anchor": "end", class: "bar-label" },
      `’${String(newest.year).slice(2)} ${newest.make} ${newest.model}`));

    $("#vintageChart").append(svg);
    // small screens open on the busy recent decades, not the empty 1950s
    requestAnimationFrame(() => {
      const scroller = $("#vintageChart").closest(".chart-scroll");
      if (scroller && scroller.clientWidth < W) scroller.scrollLeft = scroller.scrollWidth;
    });
    const unknown = bikes.length - knownYears.length;
    $("#vintageNote").textContent =
      `${unknown} bikes without a recorded model year appear in the garage below but not on this axis. Hover any dot for the bike; click it for the full card.`;
  }

  /* ---------- replay the collection ---------- */

  let replayTimer = null;

  function stopReplay(finished) {
    if (replayTimer) { clearInterval(replayTimer); replayTimer = null; }
    vintageDots.forEach((d) => d.classList.remove("dot-pending", "dot-pop"));
    $("#replayBtn").textContent = "▶ Replay the collection";
    if (!finished) $("#replayCaption").hidden = true;
  }

  function startReplay() {
    const caption = $("#replayCaption");
    vintageDots.forEach((d) => d.classList.add("dot-pending"));
    caption.hidden = false;
    $("#replayBtn").textContent = "■ Stop";
    let i = 0, litres = 0;
    const step = () => {
      if (i >= bikes.length) {
        caption.innerHTML = `<strong>${bikes.length} bikes</strong> · ${litres.toFixed(1)} litres of engine, ` +
          `${NOW - COLLECTING_SINCE} years — and counting.`;
        stopReplay(true);
        return;
      }
      const b = bikes[i++];
      litres += b.cc / 1000;
      caption.innerHTML =
        `<span class="replay-n">#${b.seq}/${bikes.length}</span> <strong>${b.make} ${b.model}</strong>` +
        `${b.year !== null ? " · " + b.year : ""} · ${b.cc}cc` +
        ` <span class="replay-total">running total ${litres.toFixed(1)} L</span>`;
      const dot = vintageDots.get(b.seq);
      if (dot) { dot.classList.remove("dot-pending"); dot.classList.add("dot-pop"); }
    };
    step();
    replayTimer = setInterval(step, 260);
  }

  $("#replayBtn").addEventListener("click", () => (replayTimer ? stopReplay(false) : startReplay()));

  /* ---------- bike illustrations (consistent style, authentic liveries) ---------- */

  // Real-world brand colours, used only for the card artwork — the charts keep
  // the validated categorical palette, carried by the brand chip and legend.
  const LIVERY = {
    "Yamaha":        { body: "#1c3faf", accent: "#e8eef8" },
    "KTM":           { body: "#f26a1b", accent: "#1f1f1f" },
    "Honda":         { body: "#c62f2f", accent: "#f0f0ee" },
    "Suzuki":        { body: "#e8b40a", accent: "#20408a" },
    "Husqvarna":     { body: "#e4e6e4", accent: "#243f8f" },
    "Vespa":         { body: "#7cc4ad", accent: "#efeadb" },
    "Kawasaki":      { body: "#3f9f34", accent: "#141414" },
    "Moto Guzzi":    { body: "#8c2430", accent: "#d9cfa8" },
    "MV Agusta":     { body: "#c22539", accent: "#c8ccd2" },
    "Ducati":        { body: "#cc2229", accent: "#f2f2f0" },
    "Aprilia":       { body: "#454a52", accent: "#c22539" },
    "Gas Gas":       { body: "#d1342f", accent: "#f2f2f0" },
    "Ossa":          { body: "#2e7d4f", accent: "#e9e4c8" },
    "Royal Enfield": { body: "#3a5f46", accent: "#d9b45b" },
    "Sherco":        { body: "#2456c4", accent: "#f5d31f" },
    "Simson":        { body: "#66809f", accent: "#e6e2d6" },
    "Indian":        { body: "#3c3c40", accent: "#7d1f24" },
    "Bultaco":       { body: "#c2382e", accent: "#d9d9d9" },
    "Montesa":       { body: "#b3252e", accent: "#f0f0ee" },
  };
  const livery = (make) => LIVERY[make] || { body: "var(--text-muted)", accent: "var(--surface-1)" };

  function silWheels(g, pairs, r, ink) {
    pairs.forEach(([cx, cy]) => {
      g.append(svgEl("circle", { cx, cy, r, "stroke-width": 7 }));
      g.append(svgEl("circle", { cx, cy, r: 7, fill: ink, stroke: "none" }));
    });
  }

  // Body panels get a faint ink outline so light liveries (Husqvarna white,
  // Suzuki yellow) stay crisp on the light surface.
  function bodyPath(d, fill) {
    const p = svgEl("path", { d, fill, stroke: "var(--text-primary)", "stroke-opacity": 0.25, "stroke-width": 1.5 });
    return p;
  }

  function silhouette(b) {
    const { body, accent } = livery(b.make);
    const ink = "var(--text-primary)";
    const svg = svgEl("svg", { viewBox: "0 0 320 200", role: "img", "aria-label": `${b.make} ${b.model} illustration` });
    const g = svgEl("g", { fill: "none", stroke: ink, "stroke-linecap": "round" });
    g.style.opacity = "0.82";
    g.append(svgEl("line", { x1: 20, y1: 188, x2: 300, y2: 188, "stroke-width": 2, class: "baseline-line" }));

    const kind =
      b.cc >= 1500 ? "cruiser" :
      b.category === "Trials" ? "trials" :
      b.category === "Adventure" ? "adventure" :
      b.category === "Scooter" ? "scooter" :
      b.category === "Road" ? "sport" :
      b.category === "Classic" ? "classic" :
      b.category === "Mini" ? "mini" : "offroad";

    if (kind === "offroad") {
      silWheels(g, [[78, 144], [246, 144]], 36, ink);
      g.append(svgEl("path", { d: "M246,144 L214,50 L192,42", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M186,82 Q222,68 258,82", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M64,96 Q120,80 178,86 L180,98 Q120,96 66,106 Z", fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M78,144 L152,92 M196,90 L246,144", "stroke-width": 5 }));
      g.append(svgEl("rect", { x: 140, y: 100, width: 44, height: 28, rx: 8, fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M150,132 L238,118", "stroke-width": 6 }));
      svg.append(g);
      svg.append(bodyPath("M150,78 Q176,62 202,73 Q205,87 190,92 Q163,94 151,90 Z", body));
      svg.append(svgEl("rect", { x: 92, y: 102, width: 26, height: 16, rx: 5, fill: accent, "fill-opacity": 0.9 }));
    } else if (kind === "trials") {
      silWheels(g, [[78, 146], [246, 146]], 34, ink);
      g.append(svgEl("path", { d: "M246,146 L216,54 L194,46", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M184,80 Q220,66 256,80", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M214,62 Q150,74 84,112", "stroke-width": 7 }));
      g.append(svgEl("path", { d: "M78,146 L140,106 M196,96 L246,146", "stroke-width": 5 }));
      g.append(svgEl("rect", { x: 138, y: 104, width: 40, height: 26, rx: 8, fill: ink, stroke: "none" }));
      svg.append(g);
      svg.append(bodyPath("M158,84 Q180,72 200,80 Q202,92 188,96 Q168,96 158,92 Z", body));
      svg.append(svgEl("rect", { x: 100, y: 104, width: 24, height: 15, rx: 5, fill: accent, "fill-opacity": 0.9 }));
    } else if (kind === "adventure") {
      silWheels(g, [[78, 146], [246, 146]], 35, ink);
      g.append(svgEl("path", { d: "M246,146 L218,56 L198,48", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M212,60 L226,34", "stroke-width": 5 }));
      g.append(svgEl("path", { d: "M196,86 Q230,74 258,88", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M64,96 Q118,82 140,86 L142,98 Q118,98 66,106 Z", fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M78,146 L150,94 M198,92 L246,146", "stroke-width": 5 }));
      g.append(svgEl("rect", { x: 142, y: 102, width: 46, height: 28, rx: 8, fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M152,134 L240,122", "stroke-width": 6 }));
      svg.append(g);
      svg.append(bodyPath("M138,76 Q176,56 206,72 Q210,90 192,96 Q156,100 140,94 Z", body));
      svg.append(svgEl("rect", { x: 84, y: 106, width: 30, height: 26, rx: 5, fill: accent, "fill-opacity": 0.9 }));
    } else if (kind === "sport") {
      silWheels(g, [[74, 148], [250, 148]], 34, ink);
      g.append(svgEl("path", { d: "M250,148 L228,72", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M220,70 L238,52", "stroke-width": 5 }));
      g.append(svgEl("path", { d: "M74,148 L140,100 M210,96 L250,148", "stroke-width": 5 }));
      g.append(svgEl("rect", { x: 148, y: 104, width: 48, height: 30, rx: 8, fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M160,140 L246,130", "stroke-width": 6 }));
      svg.append(g);
      svg.append(svgEl("path", { d: "M70,92 Q98,82 124,88 L126,100 Q96,104 72,100 Z", fill: accent, "fill-opacity": 0.9, stroke: ink, "stroke-opacity": 0.25, "stroke-width": 1.5 }));
      svg.append(bodyPath("M118,86 Q170,58 226,72 L244,106 Q196,90 148,100 Q124,98 118,86 Z", body));
    } else if (kind === "cruiser") {
      silWheels(g, [[70, 150], [254, 150]], 34, ink);
      g.append(svgEl("path", { d: "M254,150 L210,70 L184,56", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M78,104 Q102,98 122,102 L122,114 Q96,118 80,114 Z", fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M70,150 L136,110 M200,104 L254,150", "stroke-width": 5 }));
      g.append(svgEl("rect", { x: 136, y: 112, width: 56, height: 30, rx: 8, fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M150,148 L262,144", "stroke-width": 7 }));
      svg.append(g);
      svg.append(bodyPath("M120,96 Q160,82 198,92 Q200,108 184,112 Q144,114 122,108 Z", body));
      svg.append(svgEl("path", { d: "M128,101 L190,101", stroke: accent, "stroke-width": 3, fill: "none", "stroke-linecap": "round" }));
    } else if (kind === "scooter") {
      silWheels(g, [[86, 160], [240, 160]], 24, ink);
      g.append(svgEl("path", { d: "M240,160 L214,60 L190,52", "stroke-width": 6 }));
      g.append(svgEl("path", { d: "M206,66 Q186,74 182,112 Q180,126 172,130", "stroke-width": 7 }));
      g.append(svgEl("path", { d: "M70,90 Q104,82 138,90 L138,102 L72,102 Z", fill: ink, stroke: "none" }));
      svg.append(g);
      svg.append(bodyPath("M54,130 Q52,104 86,100 L148,102 Q170,106 176,124 L148,136 Q92,146 54,130 Z", body));
      svg.append(svgEl("path", { d: "M64,122 Q104,132 150,124", stroke: accent, "stroke-width": 3.5, fill: "none", "stroke-linecap": "round" }));
    } else { // classic & mini
      const gg = svgEl("g", { transform: kind === "mini" ? "translate(50,60) scale(0.68)" : "" });
      const inner = svgEl("g", { fill: "none", stroke: ink, "stroke-linecap": "round" });
      inner.style.opacity = "0.82";
      silWheels(inner, [[72, 148], [252, 148]], 36, ink);
      inner.append(svgEl("path", { d: "M252,148 L226,60 L206,50", "stroke-width": 6 }));
      inner.append(svgEl("path", { d: "M72,148 L128,96 M72,148 L150,128 M210,96 L252,148", "stroke-width": 5 }));
      inner.append(svgEl("rect", { x: 140, y: 100, width: 52, height: 34, rx: 8, fill: ink, stroke: "none" }));
      inner.append(svgEl("path", { d: "M158,138 L246,143", "stroke-width": 6 }));
      inner.append(svgEl("path", { d: "M84,88 Q110,78 130,85 L132,97 Q104,101 84,97 Z", fill: ink, stroke: "none" }));
      gg.append(inner);
      gg.append(bodyPath("M130,84 Q162,64 198,78 Q204,92 190,99 Q152,104 131,97 Z", body));
      gg.append(svgEl("path", { d: "M140,88 Q166,74 192,84", stroke: accent, "stroke-width": 3, fill: "none", "stroke-linecap": "round" }));
      svg.append(g, gg);
    }
    return svg;
  }

  /* ---------- front-on views (the lineup & the opening) ----------
     Same flat livery language as the side profiles, but head-on — the way
     the bikes actually greet you when the garage door goes up. */

  function frontView(b) {
    const { body, accent } = livery(b.make);
    const ink = "var(--text-primary)";
    const svg = svgEl("svg", { viewBox: "0 0 200 270", role: "img", "aria-label": `${b.make} ${b.model}, front view` });
    const kind =
      b.cc >= 1500 ? "cruiser" :
      b.category === "Trials" ? "trials" :
      b.category === "Adventure" ? "adventure" :
      b.category === "Scooter" ? "scooter" :
      b.category === "Road" ? "sport" :
      b.category === "Classic" ? "classic" :
      b.category === "Mini" ? "mini" : "offroad";

    const root = kind === "mini" ? svgEl("g", { transform: "translate(32,82) scale(0.68)" }) : svg;
    svg.append(svgEl("line", { x1: 28, y1: 252, x2: 172, y2: 252, "stroke-width": 2, class: "baseline-line" }));
    // three layers: ink chassis behind, colored bodywork in the middle,
    // fine ink details (mirrors, clip-ons) on top
    const g = svgEl("g", { fill: "none", stroke: ink, "stroke-linecap": "round" });
    g.style.opacity = "0.85";
    const top = svgEl("g", { fill: "none", stroke: ink, "stroke-linecap": "round" });
    top.style.opacity = "0.85";
    root.append(g);

    const wheel = (rx, ry, cy = 210) => {
      g.append(svgEl("ellipse", { cx: 100, cy, rx, ry, "stroke-width": 7 }));
      g.append(svgEl("circle", { cx: 100, cy, r: 6, fill: ink, stroke: "none" }));
    };
    const forks = (spread, yTop, yBot) => {
      g.append(svgEl("line", { x1: 100 - spread, y1: yBot, x2: 100 - spread, y2: yTop, "stroke-width": 6 }));
      g.append(svgEl("line", { x1: 100 + spread, y1: yBot, x2: 100 + spread, y2: yTop, "stroke-width": 6 }));
    };
    const stem = (y, w = 20, h = 24) =>
      g.append(svgEl("rect", { x: 100 - w / 2, y, width: w, height: h, rx: 5, fill: ink, stroke: "none" }));
    const grips = (x1, y1, x2, y2) => {
      [[x1, y1], [x2, y2]].forEach(([gx, gy]) =>
        root.append(svgEl("rect", { x: gx - 8, y: gy - 5, width: 16, height: 10, rx: 5, fill: accent, "fill-opacity": 0.9,
          stroke: ink, "stroke-opacity": 0.25, "stroke-width": 1.5 })));
    };
    const panel = (d, fill = body) =>
      root.append(svgEl("path", { d, fill, stroke: ink, "stroke-opacity": 0.25, "stroke-width": 1.5 }));
    const lamp = (cx, cy, r) =>
      root.append(svgEl("circle", { cx, cy, r, fill: accent, "fill-opacity": 0.9, stroke: ink, "stroke-opacity": 0.3, "stroke-width": 2, class: "fv-lamp" }));

    if (kind === "offroad" || kind === "trials" || kind === "mini") {
      wheel(13, 40);
      forks(17, 112, 162);
      panel("M66,150 Q100,124 134,150 L126,161 Q100,141 74,161 Z");                 // high fender
      panel("M52,146 Q66,142 72,150 L72,190 Q60,194 50,186 Z");                     // shroud L
      panel("M148,146 Q134,142 128,150 L128,190 Q140,194 150,186 Z");               // shroud R
      stem(94, 20, 22);
      g.append(svgEl("path", { d: "M34,102 Q100,84 166,102", "stroke-width": 6 }));
      grips(34, 102, 166, 102);
      // number-board up front instead of a headlight
      panel("M86,106 Q100,102 114,106 L112,136 Q100,141 88,136 Z", accent);
    } else if (kind === "adventure") {
      wheel(15, 40);
      forks(18, 108, 166);
      panel("M84,66 L116,66 L111,98 L89,98 Z", accent);                             // screen
      root.lastChild.setAttribute("fill-opacity", "0.4");
      panel("M70,158 Q100,134 130,158 L122,168 Q100,148 78,168 Z");                 // fender
      panel("M86,140 L114,140 L100,160 Z");                                         // the beak
      panel("M50,148 Q64,144 70,152 L70,196 Q58,200 48,192 Z");                     // tank side L
      panel("M150,148 Q136,144 130,152 L130,196 Q142,200 152,192 Z");               // tank side R
      stem(96, 24, 24);
      g.append(svgEl("path", { d: "M36,104 Q100,88 164,104", "stroke-width": 6 }));
      panel("M30,96 Q22,106 30,116 L40,110 L40,100 Z");                             // handguards
      panel("M170,96 Q178,106 170,116 L160,110 L160,100 Z");
      lamp(92, 116, 7); lamp(108, 116, 7);
    } else if (kind === "sport") {
      wheel(16, 38, 212);
      forks(20, 110, 172);
      panel("M62,172 Q56,122 84,102 L116,102 Q144,122 138,172 Q118,184 100,184 Q82,184 62,172 Z"); // fairing
      panel("M85,80 L115,80 L111,104 L89,104 Z", accent);                           // screen
      root.lastChild.setAttribute("fill-opacity", "0.4");
      root.append(svgEl("path", { d: "M72,134 L92,126 L92,140 L74,144 Z", fill: accent, "fill-opacity": 0.9 })); // slanted lights
      root.append(svgEl("path", { d: "M128,134 L108,126 L108,140 L126,144 Z", fill: accent, "fill-opacity": 0.9 }));
      top.append(svgEl("path", { d: "M58,110 L78,103 M142,110 L122,103", "stroke-width": 6 }));    // clip-ons
      top.append(svgEl("path", { d: "M72,102 L58,80 M128,102 L142,80", "stroke-width": 4 }));      // mirror stalks
      top.append(svgEl("ellipse", { cx: 54, cy: 76, rx: 9, ry: 6, fill: ink, stroke: "none" }));
      top.append(svgEl("ellipse", { cx: 146, cy: 76, rx: 9, ry: 6, fill: ink, stroke: "none" }));
      root.append(svgEl("rect", { x: 94, y: 154, width: 12, height: 16, rx: 4, fill: ink, stroke: "none" }));
    } else if (kind === "cruiser") {
      wheel(20, 42, 208);
      panel("M96,166 Q60,176 56,196 L144,196 Q140,176 104,166 Z");                  // low wide body
      forks(21, 112, 164);
      panel("M62,164 Q100,132 138,164 L129,179 Q100,151 71,179 Z");                 // deep fender
      stem(98, 22, 24);
      g.append(svgEl("path", { d: "M28,94 Q100,122 172,94", "stroke-width": 7 }));  // pulled-back bars
      grips(28, 94, 172, 94);
      lamp(100, 130, 15);
    } else if (kind === "scooter") {
      g.append(svgEl("path", { d: "M74,106 L60,82 M126,106 L140,82", "stroke-width": 4 }));        // mirror stalks
      g.append(svgEl("ellipse", { cx: 57, cy: 78, rx: 8, ry: 6, fill: ink, stroke: "none" }));
      g.append(svgEl("ellipse", { cx: 143, cy: 78, rx: 8, ry: 6, fill: ink, stroke: "none" }));
      g.append(svgEl("path", { d: "M62,106 Q100,96 138,106", "stroke-width": 6 }));
      wheel(13, 26, 228);
      panel("M64,112 Q100,104 136,112 L142,206 Q100,220 58,206 Z");                 // leg shield
      root.append(svgEl("path", { d: "M72,152 Q100,160 128,152", stroke: accent, "stroke-width": 4, fill: "none", "stroke-linecap": "round" }));
      root.append(svgEl("ellipse", { cx: 100, cy: 127, rx: 13, ry: 9, fill: accent, "fill-opacity": 0.9, stroke: ink, "stroke-opacity": 0.3, "stroke-width": 2, class: "fv-lamp" }));
    } else { // classic
      wheel(13, 40);
      forks(16, 112, 164);
      panel("M70,158 Q100,136 130,158 L123,169 Q100,151 77,169 Z", accent);         // chrome-ish fender
      panel("M74,168 Q100,150 126,168 L126,196 Q100,206 74,196 Z");                 // tank behind
      root.append(svgEl("path", { d: "M100,168 L100,198", stroke: accent, "stroke-width": 4, "stroke-linecap": "round" }));
      stem(96, 18, 22);
      g.append(svgEl("path", { d: "M40,100 Q100,88 160,100", "stroke-width": 6 }));
      grips(40, 100, 160, 100);
      lamp(100, 126, 13);
    }

    root.append(top);
    if (kind === "mini") svg.append(root);
    return svg;
  }

  /* ---------- real photos via Wikimedia Commons ----------

     Each unique model asks the Commons API (CORS-enabled) for candidate
     photos, then SCORES them instead of taking the first hit:
       · JPEG/PNG only, minimum size, landscape strongly preferred
       · titles that look like detail shots (engines, logos, dashboards,
         brochures…) are rejected outright
       · resolution and model-name matches earn bonus points
     The winner is cached in localStorage so the lookup happens once per
     browser. Offline, or when a model has no usable photo, the card keeps
     its livery illustration. */

  const IMG_CACHE_KEY = "garage-img-cache-v2";
  let imgCache = {};
  try { imgCache = JSON.parse(localStorage.getItem(IMG_CACHE_KEY) || "{}"); } catch { /* fresh cache */ }
  const photoLookups = new Map();

  const BAD_SUBJECT =
    /logo|badge|emblem|crest|\bengine\b|\bmotor\b|exhaust|silencer|cylinder|carburet|crank|piston|cockpit|dashboard|speedo|instrument|odometer|drawing|diagram|sketch|blueprint|brochure|advert|poster|leaflet|helmet|jacket|glove|boot|patent|toy|die.?cast|scale model|lego|tank\b|\bseat\b|\bwheel\b|\bfork\b|swingarm|sprocket|number plate|licence|license plate/i;

  function scorePhoto(info, title, tokens, index) {
    if (!info || !/^image\/(jpeg|png)$/.test(info.mime || "")) return -Infinity;
    const w = info.width || 0, h = info.height || 0;
    if (w < 500 || h < 350) return -Infinity;           // too small to look good
    if (BAD_SUBJECT.test(title)) return -Infinity;      // detail shot, not a bike
    const aspect = w / h;
    let s = 0;
    s -= Math.min(3, Math.abs(aspect - 1.5) * 2);       // want landscape ≈3:2 (card is 16:10)
    if (aspect < 1) s -= 2.5;                           // portrait crops badly
    if (aspect > 2.4) s -= 2;                           // panoramas crop badly too
    s += Math.min(w, 1600) / 1600;                      // sharper is better
    const t = title.toLowerCase();
    tokens.forEach((tok) => { if (t.includes(tok)) s += 0.7; });
    s -= index * 0.05;                                  // slight nod to search relevance
    return s;
  }

  function commonsSearch(query) {
    const url = "https://commons.wikimedia.org/w/api.php" +
      "?action=query&generator=search" +
      `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=20` +
      "&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1200&format=json&origin=*";
    return fetch(url).then((res) => res.json()).then((json) =>
      (json && json.query && json.query.pages ? Object.values(json.query.pages) : [])
        .sort((a, b) => a.index - b.index)
    );
  }

  function pickBest(pages, tokens) {
    let best = null, bestScore = 0.01; // must beat a small positive floor
    pages.forEach((pg, i) => {
      const info = pg.imageinfo && pg.imageinfo[0];
      const s = scorePhoto(info, pg.title || "", tokens, i) + 3; // rebase: typical scores are ±3
      if (s > bestScore) { bestScore = s; best = { url: info.thumburl || info.url, page: info.descriptionurl, title: pg.title }; }
    });
    return best;
  }

  function resolvePhoto(b) {
    const key = b.search || `${b.make} ${b.model}`;
    if (key in imgCache) return Promise.resolve(imgCache[key]);
    if (photoLookups.has(key)) return photoLookups.get(key);
    const tokens = key.toLowerCase().split(/[\s-]+/).filter((t) => t.length >= 2);
    const p = commonsSearch(`${key} motorcycle`)
      .then((pages) => {
        const best = pickBest(pages, tokens);
        if (best) return best;
        // fall back to a looser query before giving up
        return commonsSearch(`${b.make} ${b.model}`).then((more) => pickBest(more, tokens));
      })
      .then((best) => {
        imgCache[key] = best || null;
        try { localStorage.setItem(IMG_CACHE_KEY, JSON.stringify(imgCache)); } catch { /* storage full */ }
        return imgCache[key];
      })
      .catch(() => undefined); // network error: don't cache, retry next visit
    photoLookups.set(key, p);
    return p;
  }

  function attachPhoto(media, b) {
    // Priority: Andrew's own photo > explicit/local file > web photo > illustration.
    const edit = edits.get(b.seq);
    if (edit && edit.photoURL) {
      const own = el("img", { src: edit.photoURL, alt: `${b.make} ${b.model} — Andrew's photo` });
      own.addEventListener("load", () => {
        media.dataset.src = "own";
        own.classList.add("loaded");
        media.replaceChildren(own);
      });
      return;
    }
    const local = b.image || `images/bike-${String(b.seq).padStart(2, "0")}.jpg`;
    const limg = el("img", { src: local, alt: `${b.make} ${b.model}` });
    limg.addEventListener("load", () => {
      media.dataset.src = "local";
      limg.classList.add("loaded");
      media.replaceChildren(limg);
    });
    resolvePhoto(b).then((hit) => {
      if (!hit || media.dataset.src === "local" || !media.isConnected) return;
      const rimg = el("img", { src: hit.url, alt: `${b.make} ${b.model}` });
      rimg.addEventListener("load", () => {
        if (media.dataset.src === "local") return;
        media.replaceChildren(rimg);
        requestAnimationFrame(() => rimg.classList.add("loaded"));
        const src = el("a", {
          class: "photo-src", href: hit.page, target: "_blank", rel: "noopener",
          title: "Photo via Wikimedia Commons — view source",
        }, "Commons ↗");
        src.addEventListener("click", (e) => e.stopPropagation());
        media.append(src);
      });
    });
  }

  /* ---------- the opening: a garage door rolls up ----------

     Full-screen scene on arrival: the shutter door with Andrew's sign,
     tap (or wait) and it rolls up to reveal bikes standing inside under
     the lamp, then the dashboard fades in. Plays once per browsing
     session; skipped entirely for reduced-motion users. Built wholly in
     JS so a script failure can never hide the page. */

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function buildIntro() {
    let seen = false;
    try { seen = sessionStorage.getItem("garage-intro-seen") === "1"; } catch { /* storage off */ }
    if (seen || reducedMotion) return;

    const wrap = el("div", { class: "garage-intro", role: "dialog", "aria-label": "Opening Andrew Seymour's garage" });
    const svg = svgEl("svg", { viewBox: "0 0 1200 700", preserveAspectRatio: "xMidYMid slice", "aria-hidden": "true" });
    if (window.innerWidth < window.innerHeight) {
      // portrait: frame just the sign + door, letterboxed on the matching dark ground
      svg.setAttribute("viewBox", "235 30 730 640");
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    }

    const defs = svgEl("defs");
    defs.innerHTML = `
      <linearGradient id="giWall" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#1a1712"/><stop offset="1" stop-color="#0c0b08"/>
      </linearGradient>
      <linearGradient id="giSlat" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#3b362c"/><stop offset="0.5" stop-color="#2e2a22"/><stop offset="1" stop-color="#231f18"/>
      </linearGradient>
      <radialGradient id="giGlow" cx="0.5" cy="0.05" r="1">
        <stop offset="0" stop-color="#ffd98f" stop-opacity="0.34"/><stop offset="1" stop-color="#ffd98f" stop-opacity="0"/>
      </radialGradient>
      <clipPath id="giDoorClip"><rect x="287" y="217" width="626" height="426"/></clipPath>`;
    svg.append(defs);

    svg.append(svgEl("rect", { x: 0, y: 0, width: 1200, height: 700, fill: "url(#giWall)" }));

    // the sign
    svg.append(svgEl("rect", { x: 370, y: 58, width: 460, height: 112, rx: 10, fill: "#211d15", stroke: "#3d372a", "stroke-width": 2 }));
    svg.append(svgEl("text", { x: 600, y: 100, "text-anchor": "middle", class: "intro-sign-small" }, "ANDREW SEYMOUR’S"));
    svg.append(svgEl("text", { x: 600, y: 148, "text-anchor": "middle", class: "intro-sign-big" }, "GARAGE"));

    // interior, revealed as the door lifts
    const interior = svgEl("g");
    interior.append(svgEl("rect", { x: 287, y: 217, width: 626, height: 426, fill: "#0b0a08" }));
    interior.append(svgEl("rect", { x: 287, y: 585, width: 626, height: 58, fill: "#131109" }));
    interior.append(svgEl("line", { x1: 287, y1: 585, x2: 913, y2: 585, stroke: "#292418", "stroke-width": 2 }));
    // back-wall dressing: pegboard of tools, a shelf, a tyre stack
    const props = svgEl("g", { class: "intro-props" });
    props.append(svgEl("rect", { x: 330, y: 290, width: 170, height: 115, rx: 4, fill: "#15120d", stroke: "#2a2519", "stroke-width": 2 }));
    [[352, 310], [392, 310], [432, 310], [472, 310]].forEach(([px, py]) => {
      props.append(svgEl("line", { x1: px, y1: py, x2: px, y2: py + 46, stroke: "#3d3628", "stroke-width": 5, "stroke-linecap": "round" }));
      props.append(svgEl("circle", { cx: px, cy: py + 58, r: 6, fill: "none", stroke: "#3d3628", "stroke-width": 4 }));
    });
    props.append(svgEl("rect", { x: 690, y: 305, width: 175, height: 8, rx: 2, fill: "#2a2519" }));
    props.append(svgEl("rect", { x: 706, y: 279, width: 34, height: 26, rx: 3, fill: "#332d1f" }));
    props.append(svgEl("rect", { x: 748, y: 285, width: 44, height: 20, rx: 3, fill: "#2e2818" }));
    props.append(svgEl("circle", { cx: 826, cy: 292, r: 14, fill: "#3a3222" })); // the spare helmet
    [576, 552, 528].forEach((ty, i) => {
      props.append(svgEl("circle", { cx: 330 + i * 2, cy: ty, r: 26, fill: "#12100b", stroke: "#2c2719", "stroke-width": 6 }));
    });
    interior.append(props);
    interior.append(svgEl("rect", { x: 287, y: 217, width: 626, height: 426, fill: "url(#giGlow)", class: "intro-glow" }));
    [30, 3, 51, 43, 27, 49].forEach((seq, i) => {           // Bullet, Adventure, F4, Indian, Vespa, Monkey
      const b = bySeq.get(seq);
      if (!b) return;
      const s = frontView(b);                               // head-on, as the door reveals them
      s.setAttribute("x", 302 + i * 96);
      s.setAttribute("y", 496);
      s.setAttribute("width", 92);
      s.setAttribute("height", 124);
      s.classList.add("intro-bike");
      s.style.transitionDelay = `${0.85 + i * 0.13}s`;
      interior.append(s);
    });
    svg.append(interior);

    // the roller door (clip stays put; the door slides up behind the lintel)
    const doorClipG = svgEl("g", { "clip-path": "url(#giDoorClip)" });
    const door = svgEl("g", { class: "intro-door" });
    for (let i = 0; i < 14; i++) {
      door.append(svgEl("rect", { x: 287, y: 217 + i * 30.5, width: 626, height: 28.5, rx: 2, fill: "url(#giSlat)" }));
    }
    door.append(svgEl("text", { x: 600, y: 447, "text-anchor": "middle", class: "intro-door-text" }, "EST. 2004 · 57 MACHINES"));
    door.append(svgEl("rect", { x: 560, y: 610, width: 80, height: 10, rx: 5, fill: "#4d4638" }));
    doorClipG.append(door);
    svg.append(doorClipG);

    // frame + lamp
    svg.append(svgEl("rect", { x: 268, y: 196, width: 19, height: 455, fill: "#242019" }));
    svg.append(svgEl("rect", { x: 913, y: 196, width: 19, height: 455, fill: "#242019" }));
    svg.append(svgEl("rect", { x: 260, y: 190, width: 680, height: 27, rx: 4, fill: "#282318" }));
    svg.append(svgEl("rect", { x: 260, y: 643, width: 680, height: 10, fill: "#1c1912" }));
    svg.append(svgEl("circle", { cx: 600, cy: 182, r: 7, class: "intro-lamp" }));

    const hint = el("div", { class: "intro-hint" }, "Tap to open up");
    const skip = el("button", { class: "intro-skip ghost-btn" }, "Skip");
    wrap.append(svg, hint, skip);

    const timers = [];
    let opened = false;
    const finish = () => {
      timers.forEach(clearTimeout);
      wrap.remove();
      document.body.classList.remove("intro-lock");
      try { sessionStorage.setItem("garage-intro-seen", "1"); } catch { /* fine */ }
    };
    const open = () => {
      if (opened) return;
      opened = true;
      hint.textContent = "";
      wrap.classList.add("open");
      timers.push(setTimeout(() => wrap.classList.add("done"), 2600));
      timers.push(setTimeout(finish, 3400));
    };
    wrap.addEventListener("click", (e) => {
      if (e.target === skip) { finish(); return; }
      open();
    });
    timers.push(setTimeout(open, 2400)); // opens itself if he just watches
    document.body.classList.add("intro-lock");
    document.body.append(wrap);
  }

  /* ---------- inside the garage: the lineup ---------- */

  function renderScene() {
    const scene = $("#garageScene");
    bikes.forEach((b) => {
      const slot = el("div", {
        class: "bike-slot", role: "listitem", tabindex: "0",
        "aria-label": `${b.make} ${b.model} — open details`,
      });
      const art = frontView(b);
      art.classList.add("slot-art");
      const reflWrap = el("div", { class: "slot-refl-wrap", "aria-hidden": "true" });
      const refl = frontView(b);
      refl.classList.add("slot-reflection");
      reflWrap.append(refl);
      const plate = el("div", { class: "slot-plate" }, `#${b.seq} · ${b.make} ${b.model}`);
      slot.append(art, reflWrap, plate);
      linkNode(slot, b);
      slot.addEventListener("click", () => openModal(b.seq));
      slot.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openModal(b.seq); }
      });
      scene.append(slot);
    });
  }

  /* ---------- scroll polish: reveals, count-ups, section nav ---------- */

  function initReveals() {
    if (reducedMotion || !("IntersectionObserver" in window)) return;
    // threshold 0, not a fraction: a fraction of a very tall panel (the 57-card
    // garage) can never fit the viewport, and the panel would stay invisible
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
    }), { threshold: 0, rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll("main .panel").forEach((p) => { p.classList.add("reveal"); io.observe(p); });
    document.querySelectorAll(".kpi-row .stat-tile").forEach((t, i) => {
      t.classList.add("reveal");
      t.style.transitionDelay = `${(i % 6) * 50}ms`;
      io.observe(t);
    });
  }

  function initCountups() {
    if (reducedMotion || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      io.unobserve(en.target);
      const full = en.target.textContent;
      const m = full.match(/^([\d,]+(?:\.\d+)?)(.*)$/);
      if (!m) return;
      const target = parseFloat(m[1].replace(/,/g, ""));
      const decimals = (m[1].split(".")[1] || "").length;
      const grouped = m[1].includes(",");
      const t0 = performance.now(), dur = 900;
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        let v = (target * eased).toFixed(decimals);
        if (grouped) v = Number(v).toLocaleString();
        en.target.textContent = p < 1 ? v + m[2] : full;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }), { threshold: 0.6 });
    document.querySelectorAll(".stat-tile .stat-value").forEach((v) => io.observe(v));
  }

  function initNav() {
    if (!("IntersectionObserver" in window)) return;
    const links = [...document.querySelectorAll(".section-nav a")];
    const byId = new Map(links.map((a) => [a.getAttribute("href").slice(1), a]));
    const io = new IntersectionObserver((entries) => entries.forEach((en) => {
      if (!en.isIntersecting) return;
      links.forEach((l) => l.classList.remove("active"));
      byId.get(en.target.id)?.classList.add("active");
    }), { rootMargin: "-25% 0px -65% 0px" });
    byId.forEach((_, id) => {
      const s = document.getElementById(id);
      if (s) io.observe(s);
    });
  }

  /* ---------- garage grid ---------- */

  let activeCategory = "All";
  let activeBrand = "All";
  let sortKey = "seq";
  let searchQuery = "";

  function setCategory(cat) {
    activeCategory = cat;
    $("#categoryChips").querySelectorAll(".chip").forEach((ch) =>
      ch.setAttribute("aria-pressed", ch.textContent === cat ? "true" : "false"));
    renderGarage();
  }
  function setBrand(m) {
    activeBrand = m;
    $("#brandSelect").value = m;
    renderGarage();
  }
  function jumpToGarage() {
    $("#garagePanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderFilters() {
    const box = $("#categoryChips");
    ["All", ...CATEGORIES].forEach((cat) => {
      const chip = el("button", { class: "chip", "aria-pressed": cat === activeCategory ? "true" : "false" });
      chip.append(document.createTextNode(cat));
      chip.addEventListener("click", () => setCategory(cat));
      box.append(chip);
    });
    const sel = $("#brandSelect");
    brandsByCount.forEach((m) => {
      sel.append(el("option", { value: m }, `${m} (${brandCount.get(m)})`));
    });
    sel.addEventListener("change", (e) => { activeBrand = e.target.value; renderGarage(); });
    $("#sortSelect").addEventListener("change", (e) => { sortKey = e.target.value; renderGarage(); });
    $("#searchBox").addEventListener("input", (e) => { searchQuery = e.target.value.trim().toLowerCase(); renderGarage(); });
    $("#clearFilters").addEventListener("click", () => {
      searchQuery = ""; $("#searchBox").value = "";
      activeBrand = "All"; $("#brandSelect").value = "All";
      setCategory("All");
    });
  }

  function matchesSearch(b) {
    if (!searchQuery) return true;
    const thoughts = edits.get(b.seq)?.thoughts || "";
    const hay = `${b.make} ${b.model} ${b.engine} ${b.note || ""} ${thoughts} ${b.category} ${b.origin.country} ${b.year || ""}`.toLowerCase();
    return searchQuery.split(/\s+/).every((term) => hay.includes(term));
  }

  function renderGarage() {
    const grid = $("#garageGrid");
    grid.innerHTML = "";
    let list = bikes.filter((b) =>
      (activeCategory === "All" || b.category === activeCategory) &&
      (activeBrand === "All" || b.make === activeBrand) &&
      matchesSearch(b)
    );
    list = [...list].sort((a, b) =>
      sortKey === "seq" ? a.seq - b.seq :
      sortKey === "cc" ? b.cc - a.cc :
      sortKey === "power" ? (b.hp ?? 0) - (a.hp ?? 0) :
      sortKey === "pw" ? (b.pw ?? 0) - (a.pw ?? 0) :
      (a.year ?? 9999) - (b.year ?? 9999)
    );

    const filtered = activeCategory !== "All" || activeBrand !== "All" || searchQuery;
    $("#resultCount").textContent = filtered
      ? `Showing ${list.length} of ${bikes.length} bikes`
      : `All ${bikes.length} bikes`;
    $("#clearFilters").hidden = !filtered;

    list.forEach((b) => {
      const card = el("article", { class: "bike-card clickable", tabindex: "0", role: "button",
        "aria-label": `${b.make} ${b.model} — open details` });
      const media = el("div", { class: "card-media" });
      // Start with the illustration; upgrade to a real photo — a local file
      // (b.image or scripts/fetch_images.mjs output) or a Wikimedia lookup.
      media.append(silhouette(b));
      attachPhoto(media, b);
      const body = el("div", { class: "card-body" });
      const top = el("div", { class: "card-top" });
      const chip = el("span", { class: "brand-chip" });
      const sw = el("span", { class: "legend-swatch" });
      sw.style.background = brandColor(b.make);
      chip.append(sw, document.createTextNode(b.make));
      top.append(chip, el("span", { class: "seq-badge" }, `#${b.seq}`));
      body.append(top, el("h3", null,
        b.model + (b.year !== null ? ` (’${String(b.year).slice(2)})` : "")));
      body.append(el("div", { class: "card-years" },
        b.year !== null ? `${b.year} model` : "model year unrecorded"));
      const specs = el("div", { class: "card-specs" });
      specs.append(el("span", null, `${b.cc}cc`), el("span", null, b.engine), el("span", null, b.category));
      body.append(specs);
      if (b.note) body.append(el("p", { class: "card-story" }, `“${b.note}”`));
      const thoughts = edits.get(b.seq)?.thoughts;
      if (thoughts) {
        const p = el("p", { class: "card-story owner-thought" }, `“${thoughts}”`);
        p.append(el("span", { class: "owner-sig" }, ` — ${ownerFirst}`));
        body.append(p);
      }
      card.append(media, body);
      linkNode(card, b);
      card.addEventListener("click", () => openModal(b.seq));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openModal(b.seq); }
      });
      grid.append(card);
    });
  }

  /* ---------- the buying spree (scatter: arrival order vs cc) ---------- */

  function renderSpree() {
    const W = 520, H = 280, padL = 52, padR = 16, padT = 18, padB = 34;
    const yMax = Math.ceil(Math.max(...bikes.map((b) => b.cc)) / 500) * 500;
    const x = (seq) => padL + ((seq - 1) / (bikes.length - 1)) * (W - padL - padR);
    const y = (cc) => padT + (1 - cc / yMax) * (H - padT - padB);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Engine size by order of arrival" });

    for (let cc = 0; cc <= yMax; cc += 500) {
      svg.append(svgEl("line", { x1: padL, y1: y(cc), x2: W - padR, y2: y(cc), class: cc === 0 ? "baseline-line" : "gridline" }));
      svg.append(svgEl("text", { x: padL - 8, y: y(cc) + 4, "text-anchor": "end", class: "axis-label" }, String(cc)));
    }
    [1, 10, 20, 30, 40, 50, bikes.length].forEach((n) => {
      svg.append(svgEl("text", { x: x(n), y: H - padB + 18, "text-anchor": "middle", class: "axis-label" }, `#${n}`));
    });

    const biggest = bikes.reduce((a, b) => (b.cc > a.cc ? b : a));
    bikes.forEach((b) => {
      const dot = svgEl("circle", {
        cx: x(b.seq), cy: y(b.cc), r: 5,
        fill: brandColor(b.make), stroke: "var(--surface-1)", "stroke-width": 1.5,
        class: "clickable",
      });
      bindTip(dot, () => bikeTip(b));
      linkNode(dot, b);
      dot.addEventListener("click", () => openModal(b.seq));
      svg.append(dot);
    });
    svg.append(svgEl("text", {
      x: x(biggest.seq), y: y(biggest.cc) - 10, "text-anchor": "middle", class: "bar-label",
    }, `${biggest.make} ${biggest.cc}cc`));

    $("#spreeChart").append(svg);
  }

  /* ---------- the lifetime litres (cumulative displacement) ---------- */

  function renderLitres() {
    const W = 520, H = 280, padL = 46, padR = 20, padT = 18, padB = 34;
    const cum = [];
    let running = 0;
    bikes.forEach((b) => { running += b.cc / 1000; cum.push(running); });
    const total = running;
    const yMax = Math.ceil(total / 10) * 10;
    const x = (seq) => padL + ((seq - 1) / (bikes.length - 1)) * (W - padL - padR);
    const y = (litres) => padT + (1 - litres / yMax) * (H - padT - padB);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Cumulative engine displacement by arrival" });

    for (let l = 0; l <= yMax; l += 10) {
      svg.append(svgEl("line", { x1: padL, y1: y(l), x2: W - padR, y2: y(l), class: l === 0 ? "baseline-line" : "gridline" }));
      svg.append(svgEl("text", { x: padL - 8, y: y(l) + 4, "text-anchor": "end", class: "axis-label" }, `${l}L`));
    }
    [1, 10, 20, 30, 40, 50, bikes.length].forEach((n) => {
      svg.append(svgEl("text", { x: x(n), y: H - padB + 18, "text-anchor": "middle", class: "axis-label" }, `#${n}`));
    });

    // step area + line
    let dArea = `M ${x(1)} ${y(0)}`;
    let dLine = "";
    bikes.forEach((b, i) => {
      const px = x(b.seq), py = y(cum[i]);
      dArea += ` L ${px} ${py}`;
      dLine += (i === 0 ? `M ${px} ${py}` : ` L ${px} ${py}`);
    });
    dArea += ` L ${x(bikes.length)} ${y(0)} Z`;
    svg.append(svgEl("path", { d: dArea, fill: "var(--seq-450)", "fill-opacity": 0.14, stroke: "none" }));
    svg.append(svgEl("path", { d: dLine, fill: "none", stroke: "var(--seq-450)", "stroke-width": 2 }));

    // end marker + label
    svg.append(svgEl("circle", { cx: x(bikes.length), cy: y(total), r: 4.5, fill: "var(--seq-450)", stroke: "var(--surface-1)", "stroke-width": 1.5 }));
    svg.append(svgEl("text", { x: x(bikes.length) - 6, y: y(total) - 10, "text-anchor": "end", class: "bar-label" },
      `${total.toFixed(1)} litres`));

    // crosshair hover
    const cross = svgEl("line", { y1: padT, y2: y(0), class: "crosshair", visibility: "hidden" });
    const marker = svgEl("circle", { r: 5, fill: "var(--seq-450)", stroke: "var(--surface-1)", "stroke-width": 1.5, visibility: "hidden" });
    svg.append(cross, marker);
    const overlay = svgEl("rect", { x: padL, y: padT, width: W - padL - padR, height: H - padT - padB, fill: "transparent" });
    overlay.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const sx = (e.clientX - rect.left) * (W / rect.width);
      const seq = Math.max(1, Math.min(bikes.length,
        Math.round((sx - padL) / (W - padL - padR) * (bikes.length - 1)) + 1));
      const b = bySeq.get(seq);
      const px = x(seq), py = y(cum[seq - 1]);
      cross.setAttribute("x1", px); cross.setAttribute("x2", px);
      cross.setAttribute("visibility", "visible");
      marker.setAttribute("cx", px); marker.setAttribute("cy", py);
      marker.setAttribute("visibility", "visible");
      showTip(`${bikeTip(b)}<div class="tt-sub">running total: <strong>${cum[seq - 1].toFixed(1)} L</strong></div>`, e);
    });
    overlay.addEventListener("mouseleave", () => {
      cross.setAttribute("visibility", "hidden");
      marker.setAttribute("visibility", "hidden");
      hideTip();
    });
    svg.append(overlay);

    $("#litresChart").append(svg);
  }

  /* ---------- power vs weight scatter ---------- */

  function renderPower() {
    const W = 520, H = 300, padL = 46, padR = 18, padT = 24, padB = 38;
    const xMax = Math.ceil(Math.max(...bikes.map((b) => b.kg || 0)) / 50) * 50;
    const yMax = Math.ceil(Math.max(...bikes.map((b) => b.hp || 0)) / 30) * 30;
    const x = (kg) => padL + (kg / xMax) * (W - padL - padR);
    const y = (hp) => padT + (1 - hp / yMax) * (H - padT - padB);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Power against weight for every bike" });

    for (let hp = 0; hp <= yMax; hp += 30) {
      svg.append(svgEl("line", { x1: padL, y1: y(hp), x2: W - padR, y2: y(hp), class: hp === 0 ? "baseline-line" : "gridline" }));
      svg.append(svgEl("text", { x: padL - 8, y: y(hp) + 4, "text-anchor": "end", class: "axis-label" }, String(hp)));
    }
    for (let kg = 0; kg <= xMax; kg += 50) {
      svg.append(svgEl("text", { x: x(kg), y: H - padB + 18, "text-anchor": "middle", class: "axis-label" }, String(kg)));
    }
    svg.append(svgEl("text", { x: W - padR, y: H - 6, "text-anchor": "end", class: "axis-label" }, "weight (kg)"));
    svg.append(svgEl("text", { x: padL - 34, y: 14, class: "axis-label" }, "hp"));

    // iso power-to-weight guides
    [0.25, 0.5, 0.75].forEach((ratio) => {
      const kgEnd = Math.min(xMax, yMax / ratio);
      svg.append(svgEl("line", {
        x1: x(0), y1: y(0), x2: x(kgEnd), y2: y(kgEnd * ratio), class: "iso-line",
      }));
      const lx = Math.min(kgEnd, xMax * 0.94);
      svg.append(svgEl("text", { x: x(lx), y: y(lx * ratio) - 5, "text-anchor": "end", class: "iso-label" },
        `${ratio} hp/kg`));
    });

    const bestPw = bikes.reduce((a, b) => ((b.pw ?? 0) > (a.pw ?? 0) ? b : a));
    bikes.forEach((b) => {
      if (b.hp == null || b.kg == null) return;
      const dot = svgEl("circle", {
        cx: x(b.kg), cy: y(b.hp), r: 5,
        fill: brandColor(b.make), stroke: "var(--surface-1)", "stroke-width": 1.5,
        class: "clickable",
      });
      bindTip(dot, () =>
        `${bikeTip(b)}<div class="tt-sub">≈${b.hp} hp · ≈${b.kg} kg · <strong>${b.pw.toFixed(2)} hp/kg</strong></div>`);
      linkNode(dot, b);
      dot.addEventListener("click", () => openModal(b.seq));
      svg.append(dot);
    });
    svg.append(svgEl("text", { x: x(bestPw.kg), y: y(bestPw.hp) - 10, "text-anchor": "middle", class: "bar-label" },
      `${bestPw.make} ${bestPw.model}`));

    $("#powerChart").append(svg);
  }

  /* ---------- category mix (horizontal bars, single hue) ---------- */

  function renderCategoryChart() {
    const counts = CATEGORIES.map((cat) => ({ cat, n: bikes.filter((b) => b.category === cat).length }))
      .sort((a, b) => b.n - a.n);
    const rowH = 34, barH = 18, padL = 92, padR = 40, padT = 6;
    const W = 520, H = padT + counts.length * rowH + 10;
    const maxN = Math.max(...counts.map((c) => c.n));
    const x = (n) => padL + (n / maxN) * (W - padL - padR);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Bikes per category" });
    counts.forEach((c, i) => {
      const yy = padT + i * rowH + (rowH - barH) / 2;
      svg.append(svgEl("text", { x: padL - 10, y: yy + barH / 2 + 4, "text-anchor": "end", class: "bar-label" }, c.cat));
      const bar = svgEl("rect", { x: padL, y: yy, width: x(c.n) - padL, height: barH, rx: 4, fill: "var(--seq-450)",
        class: "clickable", role: "button", tabindex: "0", "aria-label": `Filter garage to ${c.cat}` });
      bindTip(bar, () => {
        const models = bikes.filter((b) => b.category === c.cat).map((b) => `${b.make} ${b.model}`);
        return `<div class="tt-title">${c.cat} · ${c.n}</div><div class="tt-sub">${models.join("<br>")}</div><div class="tt-sub"><em>Click to filter the garage</em></div>`;
      });
      bar.addEventListener("click", () => { setCategory(c.cat); jumpToGarage(); });
      svg.append(bar);
      svg.append(svgEl("text", { x: x(c.n) + 8, y: yy + barH / 2 + 4, class: "bar-label" }, String(c.n)));
    });
    svg.append(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - 8, class: "baseline-line" }));
    $("#categoryChart").append(svg);
  }

  /* ---------- marque tally (all brands, colour follows the marque) ---------- */

  function renderBrandChart() {
    const rowH = 26, barH = 15, padL = 104, padR = 36, padT = 6;
    const W = 520, H = padT + brandsByCount.length * rowH + 10;
    const maxN = brandCount.get(brandsByCount[0]);
    const x = (n) => padL + (n / maxN) * (W - padL - padR);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Bikes owned per marque" });
    brandsByCount.forEach((m, i) => {
      const n = brandCount.get(m);
      const yy = padT + i * rowH + (rowH - barH) / 2;
      svg.append(svgEl("text", { x: padL - 10, y: yy + barH / 2 + 4, "text-anchor": "end", class: "bar-label" }, m));
      const bar = svgEl("rect", { x: padL, y: yy, width: x(n) - padL, height: barH, rx: 4, fill: brandColor(m),
        class: "clickable", role: "button", tabindex: "0", "aria-label": `Filter garage to ${m}` });
      bindTip(bar, () => {
        const models = bikes.filter((b) => b.make === m).map((b) => b.model);
        return `<div class="tt-title">${m}</div><div class="tt-sub">${models.join("<br>")}</div><div class="tt-sub"><em>Click to filter the garage</em></div>`;
      });
      bar.addEventListener("click", () => { setBrand(m); jumpToGarage(); });
      svg.append(bar);
      svg.append(svgEl("text", { x: x(n) + 8, y: yy + barH / 2 + 4, class: "bar-label" }, String(n)));
    });
    svg.append(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - 8, class: "baseline-line" }));
    $("#brandChart").append(svg);
  }

  /* ---------- vintages by decade (columns, single hue) ---------- */

  function renderDecadeChart() {
    const byDecade = new Map();
    knownYears.forEach((b) => {
      const d = Math.floor(b.year / 10) * 10;
      byDecade.set(d, (byDecade.get(d) || 0) + 1);
    });
    const decades = [];
    for (let d = 1950; d <= NOW; d += 10) decades.push({ d, n: byDecade.get(d) || 0 });

    const W = 520, H = 280, padL = 40, padR = 20, padT = 16, padB = 34;
    const maxN = Math.max(...decades.map((c) => c.n));
    const plotW = W - padL - padR;
    const slot = plotW / decades.length;
    const barW = Math.min(48, slot - 12);
    const y = (n) => padT + (1 - n / maxN) * (H - padT - padB);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Bikes by decade of manufacture" });
    svg.append(svgEl("line", { x1: padL, y1: y(0), x2: W - padR, y2: y(0), class: "baseline-line" }));
    decades.forEach((c, i) => {
      const cx = padL + slot * i + slot / 2;
      if (c.n > 0) {
        const bar = svgEl("rect", {
          x: cx - barW / 2, y: y(c.n), width: barW, height: y(0) - y(c.n), rx: 4, fill: "var(--seq-450)",
        });
        bindTip(bar, () => {
          const models = knownYears.filter((b) => Math.floor(b.year / 10) * 10 === c.d).map((b) => `’${String(b.year).slice(2)} ${b.make} ${b.model}`);
          return `<div class="tt-title">${c.d}s · ${c.n}</div><div class="tt-sub">${models.join("<br>")}</div>`;
        });
        svg.append(bar);
        svg.append(svgEl("text", { x: cx, y: y(c.n) - 7, "text-anchor": "middle", class: "bar-label" }, String(c.n)));
      }
      svg.append(svgEl("text", { x: cx, y: H - padB + 18, "text-anchor": "middle", class: "axis-label" }, `${String(c.d).slice(2)}s`));
    });
    $("#decadeChart").append(svg);
    $("#decadeNote").textContent =
      `${bikes.length - knownYears.length} bikes without a recorded model year are not counted here.`;
  }

  /* ---------- nations of the garage ---------- */

  function renderNations() {
    const byCountry = new Map();
    bikes.forEach((b) => {
      const c = b.origin.country;
      if (!byCountry.has(c)) byCountry.set(c, { flag: b.origin.flag, n: 0, makes: new Set() });
      const e = byCountry.get(c);
      e.n++; e.makes.add(b.make);
    });
    const counts = [...byCountry.entries()].sort((a, b) => b[1].n - a[1].n);

    const rowH = 32, barH = 17, padL = 112, padR = 40, padT = 6;
    const W = 520, H = padT + counts.length * rowH + 10;
    const maxN = counts[0][1].n;
    const x = (n) => padL + (n / maxN) * (W - padL - padR);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Bikes per country of marque origin" });
    counts.forEach(([country, e], i) => {
      const yy = padT + i * rowH + (rowH - barH) / 2;
      svg.append(svgEl("text", { x: padL - 10, y: yy + barH / 2 + 4, "text-anchor": "end", class: "bar-label" },
        `${e.flag} ${country}`));
      const bar = svgEl("rect", { x: padL, y: yy, width: x(e.n) - padL, height: barH, rx: 4, fill: "var(--seq-450)" });
      bindTip(bar, () =>
        `<div class="tt-title">${e.flag} ${country} · ${e.n} bikes</div><div class="tt-sub">${[...e.makes].join(", ")}</div>`);
      svg.append(bar);
      svg.append(svgEl("text", { x: x(e.n) + 8, y: yy + barH / 2 + 4, class: "bar-label" }, String(e.n)));
    });
    svg.append(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - 8, class: "baseline-line" }));
    $("#nationsChart").append(svg);
  }

  /* ---------- two-stroke vs four-stroke, by category ---------- */

  const STROKES = ["Two-stroke", "Four-stroke"];
  const strokeColor = (s) => (s === "Two-stroke" ? "var(--series-1)" : "var(--series-2)");

  function renderStroke() {
    const legend = $("#strokeLegend");
    STROKES.forEach((s) => {
      const item = el("span", { class: "legend-item" });
      const sw = el("span", { class: "legend-swatch" });
      sw.style.background = strokeColor(s);
      item.append(sw, document.createTextNode(s));
      legend.append(item);
    });

    const rows = CATEGORIES.map((cat) => {
      const inCat = bikes.filter((b) => b.category === cat);
      return { cat, two: inCat.filter((b) => b.stroke === "Two-stroke").length,
        four: inCat.filter((b) => b.stroke === "Four-stroke").length };
    }).sort((a, b) => (b.two + b.four) - (a.two + a.four));

    const rowH = 34, barH = 18, padL = 92, padR = 40, padT = 6, gap = 2;
    const W = 520, H = padT + rows.length * rowH + 10;
    const maxN = Math.max(...rows.map((r) => r.two + r.four));
    const scale = (n) => (n / maxN) * (W - padL - padR);

    const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Two-stroke and four-stroke bikes per category" });
    rows.forEach((r, i) => {
      const yy = padT + i * rowH + (rowH - barH) / 2;
      svg.append(svgEl("text", { x: padL - 10, y: yy + barH / 2 + 4, "text-anchor": "end", class: "bar-label" }, r.cat));
      let cx = padL;
      [["Two-stroke", r.two], ["Four-stroke", r.four]].forEach(([s, n]) => {
        if (!n) return;
        const w = Math.max(0, scale(n) - (cx > padL ? gap : 0));
        const seg = svgEl("rect", { x: cx + (cx > padL ? gap : 0), y: yy, width: w, height: barH, rx: 4, fill: strokeColor(s) });
        bindTip(seg, () => {
          const models = bikes.filter((b) => b.category === r.cat && b.stroke === s).map((b) => `${b.make} ${b.model}`);
          return `<div class="tt-title">${r.cat} · ${s.toLowerCase()} · ${n}</div><div class="tt-sub">${models.join("<br>")}</div>`;
        });
        svg.append(seg);
        if (w > 18) svg.append(svgEl("text", {
          x: cx + (cx > padL ? gap : 0) + w / 2, y: yy + barH / 2 + 4, "text-anchor": "middle", class: "bar-label-inverse",
        }, String(n)));
        cx += scale(n);
      });
      svg.append(svgEl("text", { x: cx + 8, y: yy + barH / 2 + 4, class: "bar-label" }, String(r.two + r.four)));
    });
    svg.append(svgEl("line", { x1: padL, y1: padT, x2: padL, y2: H - 8, class: "baseline-line" }));
    $("#strokeChart").append(svg);
  }

  /* ---------- bought it again ---------- */

  function renderRepeats() {
    const byModel = new Map();
    bikes.forEach((b) => {
      const key = `${b.make} ${b.model}`;
      if (!byModel.has(key)) byModel.set(key, []);
      byModel.get(key).push(b);
    });
    const repeats = [...byModel.entries()].filter(([, v]) => v.length > 1)
      .sort((a, b) => b[1].length - a[1].length);
    const row = $("#repeatRow");
    repeats.forEach(([name, list]) => {
      const c = el("div", { class: "record-card clickable", tabindex: "0", role: "button" });
      c.append(
        el("div", { class: "rec-label" }, `owned ×${list.length}`),
        el("div", { class: "rec-value" }, name),
        el("div", { class: "rec-note" }, `arrivals #${list.map((b) => b.seq).join(", #")}`)
      );
      c.addEventListener("click", () => openModal(list[0].seq));
      row.append(c);
    });
  }

  /* ---------- records ---------- */

  function renderRecords() {
    const biggest = bikes.reduce((a, b) => (b.cc > a.cc ? b : a));
    const smallest = bikes.reduce((a, b) => (b.cc < a.cc ? b : a));
    const lightest = bikes.reduce((a, b) => ((b.kg ?? 1e9) < (a.kg ?? 1e9) ? b : a));
    const heaviest = bikes.reduce((a, b) => ((b.kg ?? 0) > (a.kg ?? 0) ? b : a));
    const punchiest = bikes.reduce((a, b) => ((b.pw ?? 0) > (a.pw ?? 0) ? b : a));
    const avgCc = Math.round(bikes.reduce((s, b) => s + b.cc, 0) / bikes.length);
    const totalCc = bikes.reduce((s, b) => s + b.cc, 0);
    const records = [
      { label: "The elder", value: `${oldest.make} ${oldest.model}`, note: `${oldest.year} — the oldest machine in the story`, seq: oldest.seq },
      { label: "Box fresh", value: `${newest.make} ${newest.model}`, note: `${newest.year} — the newest`, seq: newest.seq },
      { label: "The monster", value: `${biggest.make} ${biggest.model}`, note: `${biggest.cc}cc — the biggest engine`, seq: biggest.seq },
      { label: "The tiddler", value: `${smallest.make} ${smallest.model}`, note: `${smallest.cc}cc — the smallest`, seq: smallest.seq },
      { label: "The featherweight", value: `${lightest.make} ${lightest.model}`, note: `≈${lightest.kg} kg — barely there`, seq: lightest.seq },
      { label: "The anvil", value: `${heaviest.make} ${heaviest.model}`, note: `≈${heaviest.kg} kg — bring a friend`, seq: heaviest.seq },
      { label: "Pound-for-pound", value: `${punchiest.make} ${punchiest.model}`, note: `≈${punchiest.pw.toFixed(2)} hp/kg — the best power-to-weight`, seq: punchiest.seq },
      { label: "Average engine", value: `${avgCc}cc`, note: `across all ${bikes.length}` },
      { label: "Lifetime displacement", value: `${(totalCc / 1000).toFixed(1)} litres`, note: "all engines combined" },
    ];
    const row = $("#recordsRow");
    records.forEach((r) => {
      const c = el("div", { class: "record-card" + (r.seq ? " clickable" : "") });
      c.append(
        el("div", { class: "rec-label" }, r.label),
        el("div", { class: "rec-value" }, r.value),
        el("div", { class: "rec-note" }, r.note)
      );
      if (r.seq) {
        c.setAttribute("tabindex", "0");
        c.setAttribute("role", "button");
        c.addEventListener("click", () => openModal(r.seq));
      }
      row.append(c);
    });
  }

  /* ---------- table view (sortable, exportable) ---------- */

  const COLUMNS = [
    { key: "seq", label: "#", num: true, get: (b) => b.seq },
    { key: "make", label: "Make", get: (b) => b.make },
    { key: "model", label: "Model", get: (b) => b.model },
    { key: "year", label: "Model year", num: true, get: (b) => b.year, fmt: (v) => (v !== null ? String(v) : "—") },
    { key: "cc", label: "cc", num: true, get: (b) => b.cc },
    { key: "engine", label: "Engine", get: (b) => b.engine },
    { key: "hp", label: "hp ≈", num: true, get: (b) => b.hp },
    { key: "kg", label: "kg ≈", num: true, get: (b) => b.kg },
    { key: "pw", label: "hp/kg", num: true, get: (b) => b.pw, fmt: (v) => (v ? v.toFixed(2) : "—") },
    { key: "category", label: "Category", get: (b) => b.category },
    { key: "country", label: "Origin", get: (b) => b.origin.country, fmt: (v, b) => `${b.origin.flag} ${v}` },
  ];
  let tableSort = { key: "seq", dir: 1 };

  function renderTableBody() {
    const table = $("#bikeTable");
    const old = table.querySelector("tbody");
    if (old) old.remove();
    const col = COLUMNS.find((c) => c.key === tableSort.key);
    const sorted = [...bikes].sort((a, b) => {
      const va = col.get(a), vb = col.get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (typeof va === "number" ? va - vb : String(va).localeCompare(String(vb))) * tableSort.dir;
    });
    const tbody = el("tbody");
    sorted.forEach((b) => {
      const tr = el("tr", { class: "clickable" });
      COLUMNS.forEach((c) => {
        const v = c.get(b);
        tr.append(el("td", { class: c.num ? "num" : "" }, c.fmt ? c.fmt(v, b) : String(v ?? "—")));
      });
      tr.addEventListener("click", () => openModal(b.seq));
      tbody.append(tr);
    });
    table.append(tbody);
    table.querySelectorAll("th").forEach((th) => {
      const active = th.dataset.key === tableSort.key;
      th.setAttribute("aria-sort", active ? (tableSort.dir === 1 ? "ascending" : "descending") : "none");
      th.classList.toggle("sorted", active);
    });
  }

  function renderTable() {
    const table = $("#bikeTable");
    const head = el("tr");
    COLUMNS.forEach((c) => {
      const th = el("th", { class: c.num ? "num" : "", "data-key": c.key, tabindex: "0", role: "button" });
      th.append(document.createTextNode(c.label), el("span", { class: "sort-arrow" }, ""));
      th.addEventListener("click", () => {
        tableSort = { key: c.key, dir: tableSort.key === c.key ? -tableSort.dir : 1 };
        renderTableBody();
      });
      head.append(th);
    });
    const thead = el("thead"); thead.append(head);
    table.append(thead);
    renderTableBody();

    const btn = $("#tableToggle");
    btn.addEventListener("click", () => {
      const panel = $("#tablePanel");
      panel.hidden = !panel.hidden;
      btn.setAttribute("aria-pressed", panel.hidden ? "false" : "true");
      if (!panel.hidden) panel.scrollIntoView({ behavior: "smooth" });
    });

    $("#csvBtn").addEventListener("click", () => {
      const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const lines = [
        ["seq", "make", "model", "year", "cc", "engine", "hp_approx", "kg_approx", "category", "origin", "note", "andrews_thoughts"].join(","),
        ...bikes.map((b) => [b.seq, esc(b.make), esc(b.model), b.year ?? "", b.cc, esc(b.engine),
          b.hp ?? "", b.kg ?? "", esc(b.category), esc(b.origin.country), esc(b.note || ""),
          esc(edits.get(b.seq)?.thoughts || "")].join(",")),
      ];
      const blob = new Blob([lines.join("\n")], { type: "text/csv" });
      const a = el("a", { href: URL.createObjectURL(blob), download: "the-garage.csv" });
      a.click();
      URL.revokeObjectURL(a.href);
    });
  }

  /* ---------- bike detail modal ---------- */

  let modalSeq = null;

  function openModal(seq) {
    const b = bySeq.get(seq);
    if (!b) return;
    modalSeq = seq;
    const backdrop = $("#modalBackdrop");

    const media = $("#modalMedia");
    media.dataset.src = "";
    media.replaceChildren(silhouette(b));
    attachPhoto(media, b);

    $("#modalSeq").textContent = `#${b.seq} of ${bikes.length}`;
    const brand = $("#modalBrand");
    brand.innerHTML = "";
    const sw = el("span", { class: "legend-swatch" });
    sw.style.background = brandColor(b.make);
    brand.append(sw, document.createTextNode(`${b.make} · ${b.origin.flag} ${b.origin.country}`));
    $("#modalTitle").textContent = `${b.make} ${b.model}`;
    $("#modalNote").textContent = b.note ? `“${b.note}”` : "";

    const specs = $("#modalSpecs");
    specs.innerHTML = "";
    const addSpec = (dt, dd) => {
      if (dd == null || dd === "") return;
      specs.append(el("dt", null, dt), el("dd", null, dd));
    };
    addSpec("Model year", b.year !== null ? String(b.year) : "unrecorded");
    addSpec("Displacement", `${b.cc}cc`);
    addSpec("Engine", b.engine);
    addSpec("Type", `${b.category} · ${b.stroke.toLowerCase()}`);
    addSpec("Power", b.hp ? `≈ ${b.hp} hp` : null);
    addSpec("Weight", b.kg ? `≈ ${b.kg} kg` : null);
    addSpec("Power-to-weight", b.pw ? `≈ ${b.pw.toFixed(2)} hp/kg` : null);
    addSpec("Arrived", `#${b.seq} in the collection`);

    // owner's thoughts
    const thoughts = edits.get(seq)?.thoughts || "";
    $("#thoughtsText").textContent = thoughts;
    $("#thoughtsText").hidden = !thoughts;
    $("#thoughtsEdit").textContent = thoughts ? "✎ Edit" : "＋ Add your thoughts";
    $("#thoughtsEditor").hidden = true;

    // photo state + attribution
    const hasOwnPhoto = Boolean(edits.get(seq)?.photo);
    $("#photoRemove").hidden = !hasOwnPhoto;
    const src = $("#modalSource");
    src.innerHTML = "";
    if (hasOwnPhoto) {
      src.textContent = "Andrew’s own photo.";
    } else {
      resolvePhoto(b).then((hit) => {
        if (hit && modalSeq === seq && !edits.get(seq)?.photo) {
          const a = el("a", { href: hit.page, target: "_blank", rel: "noopener" }, "Photo via Wikimedia Commons");
          src.append(a);
        }
      });
    }

    $("#modalCount").textContent = `${b.seq} / ${bikes.length}`;
    $("#modalPrev").disabled = b.seq === 1;
    $("#modalNext").disabled = b.seq === bikes.length;

    backdrop.hidden = false;
    document.body.classList.add("modal-open");
    $("#modalClose").focus();
  }

  function closeModal() {
    modalSeq = null;
    $("#modalBackdrop").hidden = true;
    document.body.classList.remove("modal-open");
  }

  $("#modalClose").addEventListener("click", closeModal);
  $("#modalBackdrop").addEventListener("click", (e) => {
    if (e.target === $("#modalBackdrop")) closeModal();
  });
  $("#modalPrev").addEventListener("click", () => { if (modalSeq > 1) openModal(modalSeq - 1); });
  $("#modalNext").addEventListener("click", () => { if (modalSeq < bikes.length) openModal(modalSeq + 1); });
  document.addEventListener("keydown", (e) => {
    if (modalSeq === null) return;
    const editorOpen = !$("#thoughtsEditor").hidden;
    if (e.key === "Escape") {
      if (editorOpen) closeThoughtsEditor();
      else closeModal();
      return;
    }
    // don't page through bikes while typing
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    if (e.key === "ArrowLeft" && modalSeq > 1) openModal(modalSeq - 1);
    else if (e.key === "ArrowRight" && modalSeq < bikes.length) openModal(modalSeq + 1);
  });

  /* ---------- modal editing: photo + thoughts ---------- */

  $("#photoInput").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || modalSeq === null) return;
    try {
      const photo = await processPhoto(file);
      await saveEdit(modalSeq, { photo });
      openModal(modalSeq); // refresh the modal media + attribution
      renderGarage();      // refresh the card
    } catch {
      alert("Sorry — couldn't read that image. Try a JPEG or PNG.");
    }
  });

  $("#photoRemove").addEventListener("click", async () => {
    if (modalSeq === null) return;
    await saveEdit(modalSeq, { photo: null });
    openModal(modalSeq);
    renderGarage();
  });

  function closeThoughtsEditor() {
    $("#thoughtsEditor").hidden = true;
    $("#thoughtsText").hidden = !$("#thoughtsText").textContent;
    $("#thoughtsEdit").hidden = false;
  }

  $("#thoughtsEdit").addEventListener("click", () => {
    $("#thoughtsInput").value = edits.get(modalSeq)?.thoughts || "";
    $("#thoughtsEditor").hidden = false;
    $("#thoughtsText").hidden = true;
    $("#thoughtsEdit").hidden = true;
    $("#thoughtsInput").focus();
  });
  $("#thoughtsCancel").addEventListener("click", closeThoughtsEditor);
  $("#thoughtsSave").addEventListener("click", async () => {
    if (modalSeq === null) return;
    const text = $("#thoughtsInput").value.trim();
    await saveEdit(modalSeq, { thoughts: text });
    $("#thoughtsText").textContent = text;
    $("#thoughtsEdit").textContent = text ? "✎ Edit" : "＋ Add your thoughts";
    closeThoughtsEditor();
    renderGarage();
  });

  /* ---------- boot ---------- */

  (async function init() {
    buildIntro(); // curtain up first, so it covers the initial paint

    // load Andrew's saved edits before first paint so cards render with them
    (await dbGetAll()).forEach((rec) => {
      if (rec.photo) rec.photoURL = URL.createObjectURL(rec.photo);
      edits.set(rec.seq, rec);
    });
    updateEditCount();

    renderKpis();
    renderScene();
    renderLegend();
    renderVintage();
    renderFilters();
    renderGarage();
    renderSpree();
    renderLitres();
    renderPower();
    renderCategoryChart();
    renderBrandChart();
    renderDecadeChart();
    renderNations();
    renderStroke();
    renderRepeats();
    renderRecords();
    renderTable();
    initReveals();
    initCountups();
    initNav();
  })();
})();
