/* Potter Corpus Explorer — all rendering logic. Vanilla JS, no libraries.
   Reads window.CORPUS produced by extract.py.

   Map of this file:
     shared helpers   — chapter flattening, DOM/SVG builders, tooltip singleton
     theme toggle     — light/dark via CSS custom properties (?theme= to force)
     tabs             — six views, deep-linkable via #hash
     overview         — stat tiles, spell bars, distinctive-word chips
     timeline         — multi-series SVG line chart with fixed color slots
     network          — force-directed canvas graph (repulsion+springs+gravity)
     sentiment        — diverging area chart split at the zero baseline
     dialogue         — speaker bars, signature vocabulary, quote samples
     search           — KWIC concordance + per-chapter trend chart (?q= to share)
*/

const C = window.CORPUS;
const $ = (sel) => document.querySelector(sel);

/* ---------- shared helpers ---------- */

// Flatten chapters to a global index with book boundaries.
const chapterIndex = [];
C.books.forEach((book, b) => {
  book.chapters.forEach((ch, c) => chapterIndex.push({ b, c, title: ch.title }));
});
const bookStart = [];
{
  let acc = 0;
  C.books.forEach((book) => { bookStart.push(acc); acc += book.chapters.length; });
  bookStart.push(acc);
}

const SLOT_VARS = ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6", "--s7", "--s8"];
// short display names (first names alone are ambiguous: "Lord", "Uncle", "Rubeus"...)
const SHORT = {
  harry: "Harry", ron: "Ron", hermione: "Hermione", dumbledore: "Dumbledore",
  snape: "Snape", hagrid: "Hagrid", malfoy: "Malfoy", voldemort: "Voldemort",
  mcgonagall: "McGonagall", neville: "Neville", ginny: "Ginny", fred: "Fred",
  george: "George", dobby: "Dobby", sirius: "Sirius", lupin: "Lupin",
  pettigrew: "Pettigrew", quirrell: "Quirrell", lockhart: "Lockhart",
  moody: "Moody", cedric: "Cedric", krum: "Krum", fleur: "Fleur",
  vernon: "Vernon", dudley: "Dudley",
};
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const fmt = (n) => n.toLocaleString("en-US");

function el(tag, attrs = {}, html) {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  if (html !== undefined) node.innerHTML = html;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
  return node;
}

const tooltip = el("div", { class: "tooltip" });
document.body.appendChild(tooltip);
function showTooltip(html, x, y) {
  tooltip.innerHTML = html;
  tooltip.style.display = "block";
  const w = tooltip.offsetWidth;
  tooltip.style.left = Math.min(x + 14, window.innerWidth - w - 12) + "px";
  tooltip.style.top = y + 14 + "px";
}
function hideTooltip() { tooltip.style.display = "none"; }

/* ---------- theme toggle ---------- */

if (matchMedia("(prefers-color-scheme: dark)").matches) {
  document.documentElement.classList.add("os-dark");
}
// ?theme=light|dark forces a mode (handy for screenshots and sharing)
const forcedTheme = new URLSearchParams(location.search).get("theme");
if (forcedTheme === "light" || forcedTheme === "dark") {
  document.documentElement.dataset.theme = forcedTheme;
}
$("#themeToggle").onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.theme === "dark" ||
    (!root.dataset.theme && root.classList.contains("os-dark"));
  root.dataset.theme = dark ? "light" : "dark";
  renderAll(); // charts read colors from CSS vars
};

/* ---------- tabs ---------- */

document.querySelectorAll("nav#tabs button").forEach((btn) => {
  btn.onclick = () => {
    history.replaceState(null, "", "#" + btn.dataset.tab);
    document.querySelectorAll("nav#tabs button").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    btn.classList.add("active");
    $("#tab-" + btn.dataset.tab).classList.add("active");
    if (btn.dataset.tab === "network") network.start();
  };
});

/* ---------- overview ---------- */

// ease-out count-up for the stat tiles (skipped on re-renders, e.g. theme
// toggle, and entirely when the user prefers reduced motion)
let tilesAnimated = matchMedia("(prefers-reduced-motion: reduce)").matches;

function countUp(node, target) {
  const dur = 900, t0 = performance.now();
  const step = (t) => {
    const p = Math.min((t - t0) / dur, 1);
    node.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function renderOverview() {
  const words = C.stats.reduce((a, s) => a + s.words, 0);
  const casts = C.spells.reduce((a, s) => a + s.total, 0);
  $("#statTiles").innerHTML = "";
  [
    [words, "words across 4 books"],
    [chapterIndex.length, "chapters segmented"],
    [C.dialogue.length, "dialogue lines attributed"],
    [casts, `spell casts (${C.spells.length} incantations)`],
  ].forEach(([num, lbl]) => {
    const tile = el("div", { class: "tile" });
    const numEl = el("div", { class: "num" }, fmt(num));
    tile.append(numEl, el("div", { class: "lbl" }, lbl));
    $("#statTiles").appendChild(tile);
    if (!tilesAnimated) countUp(numEl, num);
  });
  tilesAnimated = true;

  const holder = $("#spellChart");
  holder.innerHTML = "";
  const max = C.spells[0].total;
  C.spells.slice(0, 14).forEach((s) => {
    const row = el("div", { class: "bar-row" });
    row.append(
      el("div", { class: "bar-label" }, s.name),
      el("div", { class: "bar-track" }),
      el("div", { class: "bar-val" }, s.total),
    );
    const fill = el("div", { class: "bar-fill" });
    fill.style.width = (100 * s.total / max) + "%";
    row.children[1].appendChild(fill);
    row.onmousemove = (e) => showTooltip(
      `<div class="t-title">${s.name}</div>` +
      C.bookTitles.map((t, b) => `<div class="row">${t}: ${s.counts[b]}</div>`).join(""),
      e.clientX, e.clientY);
    row.onmouseleave = hideTooltip;
    holder.appendChild(row);
  });

  const dist = $("#distinctive");
  dist.innerHTML = "";
  C.distinctive.forEach((list, b) => {
    const col = el("div");
    col.appendChild(el("h3", {}, C.bookTitles[b]));
    list.slice(0, 10).forEach((w) => {
      col.appendChild(el("span", { class: "wordchip" }, `<b>${w.w}</b> <span>${w.n}</span>`));
    });
    dist.appendChild(col);
  });
}

/* ---------- character timeline ---------- */

const timeline = {
  // fixed slot per character, assigned when toggled on, freed when off
  slots: {},
  on: ["harry", "ron", "hermione", "voldemort"],
  init() {
    this.on.forEach((cid, i) => { this.slots[cid] = i; });
    const chips = $("#charChips");
    const order = Object.entries(C.characters)
      .map(([cid, ch]) => [cid, ch, totalMentions(cid)])
      .sort((a, b) => b[2] - a[2]);
    order.forEach(([cid, ch, total]) => {
      const chip = el("button", { class: "chip", "data-cid": cid },
        `<span class="dot"></span>${SHORT[cid]} <span>${fmt(total)}</span>`);
      chip.onclick = () => this.toggle(cid);
      chips.appendChild(chip);
    });
    this.render();
  },
  toggle(cid) {
    if (this.on.includes(cid)) {
      this.on = this.on.filter((x) => x !== cid);
      delete this.slots[cid];
    } else {
      if (this.on.length >= 8) return; // 8 validated categorical slots
      const used = new Set(Object.values(this.slots));
      this.slots[cid] = [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !used.has(i));
      this.on.push(cid);
    }
    this.render();
  },
  render() {
    document.querySelectorAll("#charChips .chip").forEach((chip) => {
      const cid = chip.dataset.cid;
      const active = this.on.includes(cid);
      chip.classList.toggle("on", active);
      chip.querySelector(".dot").style.background =
        active ? cssVar(SLOT_VARS[this.slots[cid]]) : "";
    });
    drawTimeline($("#timelineChart"), this.on, this.slots);
  },
};

function totalMentions(cid) {
  return C.mentions.flat().reduce((a, ch) => a + (ch[cid] || 0), 0);
}

function mentionsAt(gi, cid) {
  const { b, c } = chapterIndex[gi];
  return C.mentions[b][c][cid] || 0;
}

function drawTimeline(holder, on, slots) {
  holder.innerHTML = "";
  const W = holder.clientWidth || 1060, H = 380;
  const pad = { l: 44, r: 110, t: 26, b: 26 };
  const n = chapterIndex.length;
  const maxY = Math.max(4, ...on.flatMap((cid) =>
    chapterIndex.map((_, gi) => mentionsAt(gi, cid))));
  const x = (gi) => pad.l + gi * (W - pad.l - pad.r) / (n - 1);
  const y = (v) => H - pad.b - v * (H - pad.t - pad.b) / maxY;

  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` });

  // book bands + labels
  for (let b = 0; b < 4; b++) {
    if (b % 2 === 1) {
      svg.appendChild(svgEl("rect", {
        x: x(bookStart[b]), y: pad.t,
        width: x(bookStart[b + 1] - 1) - x(bookStart[b]),
        height: H - pad.t - pad.b, fill: cssVar("--grid"), opacity: 0.35,
      }));
    }
    const lbl = svgEl("text", {
      x: (x(bookStart[b]) + x(bookStart[b + 1] - 1)) / 2, y: pad.t - 9,
      "text-anchor": "middle", "font-size": 11, fill: cssVar("--muted"),
    });
    lbl.textContent = "Book " + (b + 1);
    svg.appendChild(lbl);
  }

  // y grid
  for (let v = 0; v <= maxY; v += Math.ceil(maxY / 4)) {
    svg.appendChild(svgEl("line", {
      x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v),
      stroke: cssVar("--grid"), "stroke-width": 1,
    }));
    const t = svgEl("text", {
      x: pad.l - 7, y: y(v) + 4, "text-anchor": "end",
      "font-size": 11, fill: cssVar("--muted"),
    });
    t.textContent = v;
    svg.appendChild(t);
  }

  const endLabels = [];
  on.forEach((cid) => {
    const color = cssVar(SLOT_VARS[slots[cid]]);
    const d = chapterIndex.map((_, gi) =>
      (gi ? "L" : "M") + x(gi).toFixed(1) + " " + y(mentionsAt(gi, cid)).toFixed(1)).join(" ");
    svg.appendChild(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": 2 }));
    endLabels.push({ y: y(mentionsAt(n - 1, cid)) + 4, color, text: SHORT[cid] });
  });
  // direct labels at line ends, nudged apart so they never overlap:
  // forward pass spreads downward, backward pass lifts the stack off the bottom
  endLabels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < endLabels.length; i++) {
    if (endLabels[i].y - endLabels[i - 1].y < 14) endLabels[i].y = endLabels[i - 1].y + 14;
  }
  for (let i = endLabels.length - 1; i >= 0; i--) {
    const limit = i === endLabels.length - 1 ? H - pad.b : endLabels[i + 1].y - 14;
    endLabels[i].y = Math.min(endLabels[i].y, limit);
  }
  endLabels.forEach((lb) => {
    const t = svgEl("text", {
      x: W - pad.r + 6, y: lb.y,
      "font-size": 12, fill: lb.color, "font-weight": 600,
    });
    t.textContent = lb.text;
    svg.appendChild(t);
  });

  // hover crosshair
  const cross = svgEl("line", {
    y1: pad.t, y2: H - pad.b, stroke: cssVar("--axis"),
    "stroke-width": 1, "stroke-dasharray": "3 3", visibility: "hidden",
  });
  svg.appendChild(cross);
  svg.onmousemove = (e) => {
    const rect = svg.getBoundingClientRect();
    const gi = Math.max(0, Math.min(n - 1,
      Math.round((e.clientX - rect.left - pad.l) / ((W - pad.l - pad.r) / (n - 1)))));
    cross.setAttribute("x1", x(gi));
    cross.setAttribute("x2", x(gi));
    cross.setAttribute("visibility", "visible");
    const info = chapterIndex[gi];
    const rows = on
      .map((cid) => [cid, mentionsAt(gi, cid)])
      .sort((a, b) => b[1] - a[1])
      .map(([cid, v]) =>
        `<div class="row"><span class="dot" style="background:${cssVar(SLOT_VARS[slots[cid]])}"></span>` +
        `${SHORT[cid]}: ${v}</div>`).join("");
    showTooltip(
      `<div class="t-title">Bk ${info.b + 1} &middot; ${info.title}</div>${rows}`,
      e.clientX, e.clientY);
  };
  svg.onmouseleave = () => { cross.setAttribute("visibility", "hidden"); hideTooltip(); };

  holder.appendChild(svg);
}

/* ---------- co-occurrence network ---------- */

const network = {
  nodes: [], running: false, started: false, drag: null, hover: null,
  start() {
    if (this.started) return;
    this.started = true;
    const totals = {};
    Object.keys(C.characters).forEach((cid) => { totals[cid] = totalMentions(cid); });
    const cids = Object.keys(C.characters).filter((cid) =>
      C.edges.some((e) => e.a === cid || e.b === cid));
    const canvas = $("#networkCanvas");
    this.nodes = cids.map((cid, i) => ({
      cid,
      x: canvas.width / 2 + 200 * Math.cos(2 * Math.PI * i / cids.length),
      y: canvas.height / 2 + 160 * Math.sin(2 * Math.PI * i / cids.length),
      vx: 0, vy: 0,
      r: 6 + Math.sqrt(totals[cid]) / 3,
    }));
    this.byId = Object.fromEntries(this.nodes.map((nd) => [nd.cid, nd]));
    this.bindEvents(canvas);
    this.running = true;
    requestAnimationFrame(() => this.tick(0));
  },
  tick(frame) {
    const canvas = $("#networkCanvas");
    const Wt = canvas.width, Ht = canvas.height;
    const maxW = Math.max(...C.edges.map((e) => e.w));
    // simple force layout: repulsion + springs + gravity
    for (const a of this.nodes) {
      for (const b of this.nodes) {
        if (a === b) continue;
        let dx = a.x - b.x, dy = a.y - b.y;
        const d2 = Math.max(dx * dx + dy * dy, 100);
        const f = 2600 / d2;
        const d = Math.sqrt(d2);
        a.vx += f * dx / d; a.vy += f * dy / d;
      }
      a.vx += (Wt / 2 - a.x) * 0.004;
      a.vy += (Ht / 2 - a.y) * 0.004;
    }
    for (const e of C.edges) {
      const a = this.byId[e.a], b = this.byId[e.b];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.max(Math.sqrt(dx * dx + dy * dy), 1);
      const target = 90 + 160 * (1 - e.w / maxW);
      const f = 0.004 * (d - target);
      a.vx += f * dx / d; a.vy += f * dy / d;
      b.vx -= f * dx / d; b.vy -= f * dy / d;
    }
    for (const nd of this.nodes) {
      if (this.drag === nd) continue;
      nd.vx *= 0.85; nd.vy *= 0.85;
      nd.x = Math.max(nd.r + 4, Math.min(Wt - nd.r - 4, nd.x + nd.vx));
      nd.y = Math.max(nd.r + 4, Math.min(Ht - nd.r - 4, nd.y + nd.vy));
    }
    this.draw();
    if (frame < 400 || this.drag) requestAnimationFrame(() => this.tick(frame + 1));
    else this.running = false;
  },
  poke() {
    if (!this.running) { this.running = true; requestAnimationFrame(() => this.tick(320)); }
  },
  draw() {
    const canvas = $("#networkCanvas");
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const maxW = Math.max(...C.edges.map((e) => e.w));
    const focus = this.hover;
    for (const e of C.edges) {
      const a = this.byId[e.a], b = this.byId[e.b];
      const active = !focus || e.a === focus || e.b === focus;
      ctx.strokeStyle = cssVar("--axis");
      ctx.globalAlpha = active ? 0.25 + 0.65 * (e.w / maxW) : 0.05;
      ctx.lineWidth = 1 + 5 * (e.w / maxW);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const nd of this.nodes) {
      const dim = focus && nd.cid !== focus &&
        !C.edges.some((e) => (e.a === focus && e.b === nd.cid) || (e.b === focus && e.a === nd.cid));
      ctx.globalAlpha = dim ? 0.25 : 1;
      ctx.fillStyle = cssVar("--s1");
      ctx.beginPath(); ctx.arc(nd.x, nd.y, nd.r, 0, 7); ctx.fill();
      ctx.strokeStyle = cssVar("--surface");
      ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = cssVar("--ink");
      ctx.font = (nd.cid === focus ? "600 " : "") + "12px system-ui";
      ctx.textAlign = "center";
      ctx.fillText(SHORT[nd.cid], nd.x, nd.y - nd.r - 5);
    }
    ctx.globalAlpha = 1;
  },
  bindEvents(canvas) {
    const pos = (e) => {
      const r = canvas.getBoundingClientRect();
      return {
        x: (e.clientX - r.left) * canvas.width / r.width,
        y: (e.clientY - r.top) * canvas.height / r.height,
      };
    };
    const hit = (p) => this.nodes.find((nd) => (nd.x - p.x) ** 2 + (nd.y - p.y) ** 2 < (nd.r + 6) ** 2);
    canvas.onmousedown = (e) => { this.drag = hit(pos(e)) || null; if (this.drag) this.poke(); };
    canvas.onmouseup = () => { this.drag = null; };
    canvas.onmouseleave = () => { this.drag = null; this.hover = null; hideTooltip(); this.draw(); };
    canvas.onmousemove = (e) => {
      const p = pos(e);
      if (this.drag) { this.drag.x = p.x; this.drag.y = p.y; this.poke(); return; }
      const nd = hit(p);
      const prev = this.hover;
      this.hover = nd ? nd.cid : null;
      canvas.style.cursor = nd ? "pointer" : "grab";
      if (nd) {
        const partners = C.edges
          .filter((ed) => ed.a === nd.cid || ed.b === nd.cid)
          .sort((x, z) => z.w - x.w).slice(0, 5)
          .map((ed) => {
            const other = ed.a === nd.cid ? ed.b : ed.a;
            return `<div class="row">${C.characters[other].name}: ${ed.w} shared paragraphs</div>`;
          }).join("");
        showTooltip(
          `<div class="t-title">${C.characters[nd.cid].name}</div>` +
          `<div class="row">${fmt(totalMentions(nd.cid))} mentions</div>${partners}`,
          e.clientX, e.clientY);
      } else hideTooltip();
      if (this.hover !== prev && !this.running) this.draw();
    };
  },
};

/* ---------- sentiment arc ---------- */

function drawSentiment(holder) {
  holder.innerHTML = "";
  const W = holder.clientWidth || 1060, H = 340;
  const pad = { l: 48, r: 20, t: 26, b: 26 };
  const vals = chapterIndex.map(({ b, c }) => C.sentiment[b][c]);
  const lim = Math.max(...vals.map(Math.abs)) * 1.1;
  const n = vals.length;
  const x = (gi) => pad.l + gi * (W - pad.l - pad.r) / (n - 1);
  const y = (v) => H / 2 + (pad.t - pad.b) / 2 - v * (H - pad.t - pad.b) / (2 * lim);

  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` });

  for (let b = 0; b < 4; b++) {
    if (b % 2 === 1) svg.appendChild(svgEl("rect", {
      x: x(bookStart[b]), y: pad.t,
      width: x(bookStart[b + 1] - 1) - x(bookStart[b]),
      height: H - pad.t - pad.b, fill: cssVar("--grid"), opacity: 0.35,
    }));
    const lbl = svgEl("text", {
      x: (x(bookStart[b]) + x(bookStart[b + 1] - 1)) / 2, y: pad.t - 9,
      "text-anchor": "middle", "font-size": 11, fill: cssVar("--muted"),
    });
    lbl.textContent = "Book " + (b + 1);
    svg.appendChild(lbl);
  }

  // filled area split at the zero baseline: blue above, red below
  const areaPath = vals.map((v, gi) => (gi ? "L" : "M") + x(gi).toFixed(1) + " " + y(v).toFixed(1))
    .join(" ") + ` L ${x(n - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;
  ["pos", "neg"].forEach((side) => {
    const clip = svgEl("clipPath", { id: "clip-" + side });
    clip.appendChild(svgEl("rect", {
      x: 0, y: side === "pos" ? 0 : y(0), width: W,
      height: side === "pos" ? y(0) : H - y(0),
    }));
    svg.appendChild(clip);
    svg.appendChild(svgEl("path", {
      d: areaPath, fill: cssVar("--" + side), opacity: 0.35,
      "clip-path": `url(#clip-${side})`,
    }));
  });
  svg.appendChild(svgEl("line", {
    x1: pad.l, x2: W - pad.r, y1: y(0), y2: y(0),
    stroke: cssVar("--axis"), "stroke-width": 1,
  }));
  const lineD = vals.map((v, gi) => (gi ? "L" : "M") + x(gi).toFixed(1) + " " + y(v).toFixed(1)).join(" ");
  svg.appendChild(svgEl("path", { d: lineD, fill: "none", stroke: cssVar("--ink-2"), "stroke-width": 1.5 }));

  // annotate extremes
  const iMax = vals.indexOf(Math.max(...vals)), iMin = vals.indexOf(Math.min(...vals));
  [[iMax, "pos", -8], [iMin, "neg", 16]].forEach(([i, side, dy]) => {
    svg.appendChild(svgEl("circle", { cx: x(i), cy: y(vals[i]), r: 4, fill: cssVar("--" + side) }));
    const t = svgEl("text", {
      x: Math.min(x(i), W - 190), y: y(vals[i]) + dy,
      "font-size": 11.5, fill: cssVar("--ink-2"), "font-weight": 600,
    });
    t.textContent = `"${chapterIndex[i].title}"`;
    svg.appendChild(t);
  });

  svg.onmousemove = (e) => {
    const rect = svg.getBoundingClientRect();
    const gi = Math.max(0, Math.min(n - 1,
      Math.round((e.clientX - rect.left - pad.l) / ((W - pad.l - pad.r) / (n - 1)))));
    const info = chapterIndex[gi];
    showTooltip(
      `<div class="t-title">Bk ${info.b + 1} &middot; ${info.title}</div>` +
      `<div class="row">score: ${vals[gi] > 0 ? "+" : ""}${vals[gi]}</div>`,
      e.clientX, e.clientY);
  };
  svg.onmouseleave = hideTooltip;

  holder.appendChild(svg);
}

/* ---------- dialogue ---------- */

const dialogue = {
  selected: "harry",
  counts: null,
  init() {
    this.counts = {};
    C.dialogue.forEach((d) => { this.counts[d.s] = (this.counts[d.s] || 0) + 1; });
    this.render();
  },
  render() {
    const holder = $("#dialogueChart");
    holder.innerHTML = "";
    const top = Object.entries(this.counts).sort((a, b) => b[1] - a[1]).slice(0, 14);
    const max = top[0][1];
    top.forEach(([cid, count]) => {
      const row = el("div", { class: "bar-row clickable" + (cid === this.selected ? " selected" : "") });
      row.append(
        el("div", { class: "bar-label" }, C.characters[cid].name),
        el("div", { class: "bar-track" }),
        el("div", { class: "bar-val" }, fmt(count)),
      );
      const fill = el("div", { class: "bar-fill" });
      fill.style.width = (100 * count / max) + "%";
      row.children[1].appendChild(fill);
      row.onclick = () => { this.selected = cid; this.render(); };
      holder.appendChild(row);
    });
    // signature vocabulary: what this character says far more than others do
    const voice = C.voices[this.selected] || [];
    const vp = $("#voicePanel");
    vp.innerHTML = voice.length
      ? `<p class="hint" style="margin-top:14px">Signature vocabulary of ${C.characters[this.selected].name} ` +
        `(vs. everyone else's dialogue):</p>` +
        voice.map((w) => `<span class="wordchip"><b>${w.w}</b> <span>&times;${w.n}</span></span>`).join("")
      : "";
    const list = $("#quoteList");
    list.innerHTML = `<p class="hint" style="margin-top:14px">Sample lines by ${C.characters[this.selected].name}:</p>`;
    C.dialogue.filter((d) => d.s === this.selected && d.t.length > 25)
      .filter((d, i, arr) => i % Math.ceil(arr.length / 30) === 0) // spread over the corpus
      .slice(0, 30)
      .forEach((d) => {
        const ch = C.books[d.b].chapters[d.c];
        list.appendChild(el("div", { class: "quote" },
          `&ldquo;${d.t}&rdquo;<span class="src">&mdash; Bk ${d.b + 1}, ${ch ? ch.title : ""}</span>`));
      });
  },
};

/* ---------- concordance search ---------- */

function runSearch(q) {
  const out = $("#searchResults");
  const counter = $("#searchCount");
  out.innerHTML = "";
  $("#searchTrend").innerHTML = "";
  if (!q || q.length < 2) { counter.textContent = ""; return; }
  // whole-word mode wraps the query in \b anchors; otherwise plain substring
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rx = new RegExp($("#wholeWord").checked ? `\\b${escaped}\\b` : escaped, "gi");
  let total = 0;
  const perBook = [0, 0, 0, 0];
  const perChapter = new Array(chapterIndex.length).fill(0);
  const rows = [];
  let gi = 0;
  C.books.forEach((book, b) => {
    book.chapters.forEach((ch) => {
      ch.paragraphs.forEach((p) => {
        for (const m of p.matchAll(rx)) {
          const i = m.index;
          total++; perBook[b]++; perChapter[gi]++;
          if (rows.length < 120) {
            const pre = p.slice(Math.max(0, i - 90), i);
            const post = p.slice(i + q.length, i + q.length + 90);
            rows.push(
              `<div class="kwic">&hellip;${pre}<mark>${p.slice(i, i + q.length)}</mark>${post}&hellip;` +
              `<div class="src">Book ${b + 1} &middot; ${ch.title}</div></div>`);
          }
        }
      });
      gi++;
    });
  });
  counter.textContent = total
    ? `${fmt(total)} occurrences  (${perBook.map((n, b) => `Bk${b + 1}: ${n}`).join("  ")})` +
      (total > 120 ? " — showing first 120" : "")
    : "no matches — not even Accio finds that one";
  if (total) drawTrend($("#searchTrend"), perChapter, q);
  out.innerHTML = rows.join("");
}

// mini area chart: occurrences of the search term per chapter
function drawTrend(holder, counts, q) {
  const W = holder.clientWidth || 1060, H = 110;
  const pad = { l: 8, r: 8, t: 18, b: 6 };
  const n = counts.length;
  const max = Math.max(...counts, 1);
  const x = (gi) => pad.l + gi * (W - pad.l - pad.r) / (n - 1);
  const y = (v) => H - pad.b - v * (H - pad.t - pad.b) / max;
  const svg = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}` });

  for (let b = 0; b < 4; b++) {
    if (b % 2 === 1) svg.appendChild(svgEl("rect", {
      x: x(bookStart[b]), y: pad.t,
      width: x(bookStart[b + 1] - 1) - x(bookStart[b]),
      height: H - pad.t - pad.b, fill: cssVar("--grid"), opacity: 0.35,
    }));
    const lbl = svgEl("text", {
      x: (x(bookStart[b]) + x(bookStart[b + 1] - 1)) / 2, y: pad.t - 6,
      "text-anchor": "middle", "font-size": 10, fill: cssVar("--muted"),
    });
    lbl.textContent = "Bk " + (b + 1);
    svg.appendChild(lbl);
  }
  const area = counts.map((v, gi) => (gi ? "L" : "M") + x(gi).toFixed(1) + " " + y(v).toFixed(1))
    .join(" ") + ` L ${x(n - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;
  svg.appendChild(svgEl("path", { d: area, fill: cssVar("--s1"), opacity: 0.4 }));
  svg.appendChild(svgEl("path", {
    d: counts.map((v, gi) => (gi ? "L" : "M") + x(gi).toFixed(1) + " " + y(v).toFixed(1)).join(" "),
    fill: "none", stroke: cssVar("--s1"), "stroke-width": 1.5,
  }));

  svg.onmousemove = (e) => {
    const rect = svg.getBoundingClientRect();
    const gi = Math.max(0, Math.min(n - 1,
      Math.round((e.clientX - rect.left - pad.l) / ((W - pad.l - pad.r) / (n - 1)))));
    const info = chapterIndex[gi];
    showTooltip(
      `<div class="t-title">Bk ${info.b + 1} &middot; ${info.title}</div>` +
      `<div class="row">"${q}" &times; ${counts[gi]}</div>`, e.clientX, e.clientY);
  };
  svg.onmouseleave = hideTooltip;
  holder.appendChild(svg);
}
let searchTimer = null;
$("#searchBox").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(e.target.value.trim()), 200);
});
$("#wholeWord").addEventListener("change", () => runSearch($("#searchBox").value.trim()));

/* ---------- boot ---------- */

function renderAll() {
  renderOverview();
  timeline.render();
  drawSentiment($("#sentimentChart"));
  dialogue.render();
  if (network.started) network.draw();
  runSearch($("#searchBox").value.trim());
}

renderOverview();
timeline.init();
drawSentiment($("#sentimentChart"));
dialogue.init();
// deep-linking: #timeline, #network, ... opens that tab; ?q=wand pre-runs a search
const startTab = document.querySelector(`nav#tabs button[data-tab="${location.hash.slice(1)}"]`);
if (startTab) startTab.click();
const preQuery = new URLSearchParams(location.search).get("q");
if (preQuery) { $("#searchBox").value = preQuery; runSearch(preQuery); }
window.addEventListener("resize", () => { drawTimeline($("#timelineChart"), timeline.on, timeline.slots); drawSentiment($("#sentimentChart")); });
