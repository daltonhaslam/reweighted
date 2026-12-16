// Across the country (#country): every hospital with a CMS figure as a dot, its FY2026 case mix index (log scale)
// against CMS's percent change, with this year's fitted line, last year's as a dashed ghost, and the chosen
// hospital as the one magenta dot. Beside it: the national count, rural against urban, and the national dollars.
// Ported from r2.js drawScatter(), caption() and countrySide().
//
// The 3,075 dots depend only on national data and the chart's size, so they are drawn once per size; a hospital
// change redraws only the highlight (#chart g.pick), the chart's label and the side panel.
// Choosing: each dot is a plain circle carrying its CMS number (data-ccn); the search box is the keyboard path. A
// mouse gets a tooltip and a hover ring for the nearest dot within NEAR px, and the ring is the link
// (<a data-go data-ccn>, routed by app.js) with a hit area as wide as NEAR, so a click anywhere in that radius
// chooses the dot. A touch or pen tap never reaches the ring (the pointer stays with the element first touched, and
// lifting the finger hides the ring), so the svg's own click handler aims the ring at the nearest dot within NEAR
// and clicks it, which app.js routes like any other choice. Escape hides the tooltip.
// frame(), fitPath(), plotted() and onChart() are pure (no DOM), so tools/og.html draws the social card with them.
import { esc, fix, cmi, int, pct, usd, share, place, fellOf } from "./fmt.js";
import { hospitals, national } from "./report.js";
import { unchanged, redrawOnResize } from "./parts.js";
import { BASIS } from "./money.js";

const NS = "http://www.w3.org/2000/svg";
/** The plotted range: CMI (log scale) and percent change; hospitals beyond the vertical range sit at its edge. */
const X0 = 0.62, X1 = 5.6, Y0 = -0.035, Y1 = 0.045;
/** A pointer within NEAR px of a dot hovers it. */
const NEAR = 24;

/** On the chart: a hospital record or a Report with a CMS figure and a case mix index to place it by. */
export const onChart = (h) => !!h && h.cmsPct !== null && h.cmi26 > 0;
let onPlot = null;
/** The hospitals on the chart, in file order. Built once. */
export const plotted = () => (onPlot = onPlot || hospitals.filter(onChart));

/**
 * The chart's scales for a W x H drawing with margins m ({l, r, t, b}): sx (CMI, log scale), sy (a percent
 * change, held to the plotted range), z = sy(0), and the plot's right and bottom edges.
 */
export function frame(W, H, m) {
  const right = W - m.r, bottom = H - m.b;
  const sx = (v) => m.l + (Math.log(v) - Math.log(X0)) / (Math.log(X1) - Math.log(X0)) * (right - m.l);
  const sy = (v) => m.t + (Y1 - Math.max(Y0, Math.min(Y1, v))) / (Y1 - Y0) * (bottom - m.t);
  return { sx, sy, z: sy(0), right, bottom };
}

const r1 = (v) => v.toFixed(1);

/** A fitted line (percent = intercept + slope x ln CMI, in percent units) as path data across the plotted CMI range. */
export function fitPath(fit, { sx, sy }) {
  const cmis = plotted().map((h) => h.cmi26);
  const lo = Math.log(Math.min(...cmis)), hi = Math.log(Math.max(...cmis));
  let d = "";
  for (let i = 0; i <= 60; i++) { const v = Math.exp(lo + (i / 60) * (hi - lo)); d += `${i ? "L" : "M"}${r1(sx(v))} ${r1(sy((fit.intercept + fit.slope * Math.log(v)) / 100))}`; }
  return d;
}

let chart = null, side = null, tip = null, current = null, g = null;
/** The svg's page box while the pointer moves over it (cleared on a redraw, a scroll, a resize or a new view). */
let box = null;
/** The dot the tooltip is showing, or null. */
let hovered = null;

function el(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function txt(parent, x, y, s, cls, anchor = "start") {
  const t = el("text", { x, y, class: cls, "text-anchor": anchor }, parent);
  t.textContent = s;
  return t;
}

/** What the chart says to a screen reader, with the chosen hospital's place when it is on the chart. */
function label(r) {
  const T = national.tilt;
  return `Scatter of ${int(plotted().length)} hospitals: FY2026 case mix index, log scale, against CMS's percent change under the FY2027 MS-DRGs. The fitted line crosses zero near CMI ${fix(T.pivot, 2)}; last year's line nearly overlaps it.` +
    (onChart(r) ? ` ${r.name} is at CMI ${fix(r.cmi26, 2)}, ${pct(r.cms.pct)}.` : "");
}

/** Draw the chart at the element's size: axes, washes, the dots and both fitted lines. Everything but the highlight. */
function build() {
  const W = Math.round(chart.clientWidth), H = Math.round(chart.clientHeight);
  if (!W || !H) return false;
  const dots = plotted();
  const N = national, T = N.tilt, narrow = W < 560;
  const m = { l: narrow ? 46 : 58, r: 10, t: 10, b: 46 }, f = frame(W, H, m);
  const { sx, sy, z, right, bottom } = f;
  // data-xlog / data-xpx: the x scale's CMI domain and pixel range, for the tests
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "data-xlog": `${X0} ${X1}`, "data-xpx": `${m.l} ${right}` });
  el("rect", { x: m.l, y: m.t, width: right - m.l, height: z - m.t, class: "wash-up" }, svg);
  el("rect", { x: m.l, y: z, width: right - m.l, height: bottom - z, class: "wash-dn" }, svg);
  const grid = el("g", { class: "grid" }, svg), tick = el("g", { class: "tick" }, svg);
  for (let p = -3; p <= 4; p++) {
    const y = sy(p / 100);
    if (p) el("line", { x1: m.l, x2: right, y1: y, y2: y }, grid);
    txt(tick, m.l - 6, y + 4, p ? pct(p / 100, 0) : "0", "", "end");
  }
  for (const v of narrow ? [0.75, 1, 1.5, 2, 3, 5] : [0.7, 0.8, 1, 1.25, 1.5, 2, 2.5, 3, 4, 5]) {
    const x = sx(v);
    el("line", { x1: x, x2: x, y1: m.t, y2: bottom }, grid);
    txt(tick, x, bottom + 17, String(v), "", "middle");
  }
  el("line", { x1: m.l, x2: right, y1: z, y2: z, class: "zero" }, svg);
  txt(svg, (m.l + right) / 2, H - 6, "FY2026 case mix index (log scale)", "axis-title", "middle");
  txt(svg, 0, 0, "Change in CMI at the reset", "axis-title", "middle").setAttribute("transform", `translate(11 ${(m.t + bottom) / 2}) rotate(-90)`);
  txt(svg, m.l + 10, m.t + 20, `${int(N.rose)} hospitals rose`, "wash-label");
  txt(svg, m.l + 10, bottom - 10, `${int(N.fell)} fell`, "wash-label");
  // the dots: one circle each, with its CMS number
  const rad = narrow ? 1.7 : 2.1, geom = dots.map((h) => [sx(h.cmi26), sy(h.cmsPct), h]);
  const dg = el("g", { class: "dots" }, svg);
  dg.innerHTML = geom.map(([x, y, h]) => `<circle cx="${r1(x)}" cy="${r1(y)}" r="${rad}" data-ccn="${h.ccn}"/>`).join("");
  el("path", { d: fitPath(N.lastYear, f), class: "ghost" }, svg);
  el("path", { d: fitPath(T, f), class: "fit" }, svg);
  const px = sx(T.pivot);
  el("circle", { cx: r1(px), cy: r1(z), r: 4, class: "pivot" }, svg);
  const note = el("text", { class: "note strong halo" }, svg);
  (narrow ? ["Crosses zero", `near CMI ${fix(T.pivot, 2)}`] : ["The fitted line crosses zero", `near CMI ${fix(T.pivot, 2)}`])
    .forEach((s, i) => { el("tspan", { dy: i ? 16 : 0 }, note).textContent = s; });
  const pickG = el("g", { class: "pick" }, svg);
  // the hover ring: a link to the nearest dot, with a hit area as wide as the hover radius
  const hov = el("a", { class: "hov", href: "", "data-go": "", "data-ccn": "", tabindex: "-1", display: "none" }, svg);
  el("circle", { r: NEAR, class: "hit" }, hov);
  el("circle", { r: 5, class: "hover-ring" }, hov);
  chart.replaceChildren(svg);
  g = { W, m, bottom, z, px, sx, sy, svg, note, pickG, hov, geom, narrow };
  box = null;
  placeNote(false);
  wirePointer(svg);
  return true;
}

/** The pivot note in its own place, above and left of the pivot, or (below) below and right of it. */
function placeNote(below) {
  const { note, px, z } = g;
  note.setAttribute("text-anchor", below ? "start" : "end");
  note.setAttribute("y", below ? z + 26 : z - 28);
  for (const t of note.children) t.setAttribute("x", below ? px + 12 : px - 10);
}

/** Draw the chosen hospital: guides to the axes, the magenta dot and its name and percent, clear of the pivot note. */
function pick(r) {
  if (!g) return;
  const { m, bottom, sx, sy, svg, pickG, narrow } = g;
  svg.setAttribute("aria-label", label(r));
  pickG.replaceChildren();
  placeNote(false);   // in case the last pick moved it
  if (!onChart(r)) return;
  const cx = sx(r.cmi26), cy = sy(r.cmsPct);
  el("line", { x1: cx, x2: cx, y1: cy, y2: bottom, class: "pick-guide" }, pickG);
  el("line", { x1: m.l, x2: cx, y1: cy, y2: cy, class: "pick-guide" }, pickG);
  el("circle", { cx: r1(cx), cy: r1(cy), r: 7, class: "pick-ring" }, pickG);
  const name = narrow && r.name.length > 28 ? r.name.slice(0, 26) + "…" : r.name;
  const l1 = txt(pickG, cx + 12, cy - 12, name, "pick-label");
  const l2 = txt(pickG, cx + 12, cy + 6, pct(r.cms.pct), "pick-label mine");
  holdInPlot(l1, l2, cx, cy);
}

const hit = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Keep the chosen hospital's two labels (l1 its name, l2 its percent) inside the plot, clear of the axis ticks and
 * titles around it, and clear of the pivot note, at every width. Both labels go beside the dot on the same side,
 * the side the name has room on (right of the dot, or left past 60% across); a name with room on neither side goes
 * above the dot, or below it at the top edge, with the percent beside the dot. Then the first of these clear of the pivot note: the labels beside the dot,
 * then on its other side, then under it, then over it, each with the note in its own place or below the pivot. A
 * pair that would cross the plot's top or bottom edge is moved inside it. When none is clear, the first is used.
 */
function holdInPlot(l1, l2, cx, cy) {
  const { W, m, bottom, note } = g, lo = m.l + 4, hi = W - m.r;
  /** Which side of the dot a label of width w goes: true for right, false for left, null when neither has room. */
  const sideFor = (w, flip) => {
    const fitsR = cx + 12 + w <= hi, fitsL = cx - 12 - w >= lo;
    if (!fitsR && !fitsL) return null;
    const right = fitsR && (cx <= W * 0.6 || !fitsL);
    return flip && fitsR && fitsL ? !right : right;   // flip: the other side, when that side has room too
  };
  const setSide = (t, right) => {
    t.setAttribute("x", r1(right ? cx + 12 : cx - 12));
    t.setAttribute("text-anchor", right ? "start" : "end");
  };
  /**
   * Both labels on one side, the side the name (the wider) takes; the percent fits wherever the name does. Returns
   * true when the name has room on neither side: it is then centered on the dot, above or below it.
   */
  const sideways = (flip) => {
    const w = l1.getComputedTextLength(), right = sideFor(w, flip);
    if (right !== null) { setSide(l1, right); setSide(l2, right); return false; }
    setSide(l2, sideFor(l2.getComputedTextLength(), flip) ?? true);
    l1.setAttribute("text-anchor", "start");
    l1.setAttribute("x", r1(Math.max(lo, Math.min(hi - w, cx - w / 2))));
    return true;
  };
  const labs = () => {
    const a = l1.getBBox(), b = l2.getBBox(), x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
  };
  /** Set the two baselines, then move the pair inside the plot's top and bottom edges. */
  const put = ([y1, y2]) => {
    l1.setAttribute("y", r1(y1)); l2.setAttribute("y", r1(y2));
    const b = labs(), dy = b.y < m.t ? m.t - b.y : b.y + b.height > bottom ? bottom - b.y - b.height : 0;
    if (dy) { l1.setAttribute("y", r1(y1 + dy)); l2.setAttribute("y", r1(y2 + dy)); }
  };
  const tries = [];
  for (const rows of ["beside", "under", "over"]) for (const flip of [false, true]) for (const below of [false, true]) tries.push([rows, flip, below]);
  const place = ([rows, flip, below]) => {
    placeNote(below);
    const above = sideways(flip);   // the name sits above or below the dot, not beside it
    put(rows === "under" ? [cy + 24, cy + 41] : rows === "over" ? [cy - 30, cy - 13]
      : !above ? [cy - 12, cy + 6] : cy - 28 < m.t ? [cy + 28, cy + 6] : [cy - 14, cy + 6]);
  };
  for (const t of tries) {
    place(t);
    if (!hit(labs(), note.getBBox())) return;
  }
  place(tries[0]);
}

/** Tooltip and hover ring for the nearest dot within NEAR px of the pointer. Choosing is the ring's link (app.js). */
function wirePointer(svg) {
  const nearest = (e) => {
    box = box || svg.getBoundingClientRect();
    const x = e.clientX - box.left, y = e.clientY - box.top;
    let best = null, bd = NEAR * NEAR;
    for (const p of g.geom) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < bd) { bd = d; best = p; } }
    return best;
  };
  /** Point the ring's link at a dot: its place and its hospital. */
  const aim = ([x, y, h]) => {
    const { hov } = g;
    hov.removeAttribute("display");
    hov.setAttribute("href", "?h=" + h.ccn);
    hov.dataset.ccn = h.ccn;
    hov.querySelectorAll("circle").forEach((c) => { c.setAttribute("cx", r1(x)); c.setAttribute("cy", r1(y)); });
  };
  const hover = (e) => {
    const n = nearest(e);
    if (n === hovered) return;   // the same dot, or still none: nothing to redraw
    if (!n) return hide();
    hovered = n;
    aim(n);
    const [x, y, h] = n;
    tip.innerHTML = `<b>${esc(h.name)}</b>${esc(place(h))}<br>CMI ${cmi(h.cmi26)}, change ${pct(h.cmsPct)}<br><span class="quiet">Click or tap to choose</span>`;
    tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(g.W - tip.offsetWidth, x + 12)) + "px";
    tip.style.top = Math.max(0, y - tip.offsetHeight - 10) + "px";
  };
  let pointer = "mouse";   // the kind of pointer last pressed on the chart
  svg.addEventListener("pointerenter", () => { box = null; });
  svg.addEventListener("pointermove", hover);
  svg.addEventListener("pointerdown", (e) => { pointer = e.pointerType; hover(e); });
  svg.addEventListener("pointerleave", hide);
  // a touch or pen tap: its click lands on the dot first touched, not the ring, so aim the ring at the nearest dot
  // and click it; app.js routes that click (data-go). A mouse click, or one that reached the ring, is left alone.
  svg.addEventListener("click", (e) => {
    if (pointer === "mouse" || e.target.closest("a[data-go]")) return;
    const n = nearest(e);
    if (!n) return;
    aim(n);
    g.hov.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
  });
}
function hide() {
  hovered = null;
  if (tip) tip.hidden = true;
  if (g) g.hov.setAttribute("display", "none");
}

/** The legend under the chart. Static. */
const CAPTION =
  `<span class="ck"><svg width="10" height="10" aria-hidden="true" class="dots"><circle cx="5" cy="5" r="3"/></svg>A hospital</span>` +
  `<span class="ck"><svg width="26" height="10" aria-hidden="true"><line x1="0" x2="26" y1="5" y2="5" class="fit"/></svg>Fitted line, this year's reset</span>` +
  `<span class="ck"><svg width="26" height="10" aria-hidden="true"><line x1="0" x2="26" y1="5" y2="5" class="ghost"/></svg>The same fit for last year's reset</span> ` +
  `The two lines nearly overlap: lighter case mixes were marked down two years running. Hospitals beyond the vertical range are drawn at its edge.`;

/** The side panel: where the chosen hospital sits, the national count, rural against urban, the national dollars. */
function sidePanel(r) {
  const N = national, T = N.tilt, LY = N.lastYear, piv = fix(T.pivot, 2);
  const row = (k, grp) => `<tr><th scope="row" class="l">${k}</th><td>${fellOf(grp)}</td><td>${pct(grp.median)}</td></tr>`;
  let mine = "";
  if (onChart(r)) {
    // one pass: the hospitals on its side of the crossing, how many of them went its way, and how many sit lower
    const below = r.cmi26 < T.pivot;
    let sideN = 0, went = 0, lower = 0;
    for (const h of plotted()) {
      if ((h.cmi26 < T.pivot) === below) { sideN++; if (below ? h.cmsPct < 0 : h.cmsPct > 0) went++; }
      if (h.cmsPct < r.cmsPct) lower++;
    }
    mine = `<p class="cty-mine"><b>${esc(r.name)}</b> sits at CMI ${fix(r.cmi26, 2)}, ${below ? "left" : "right"} of the ${piv} crossing; ${int(went)} of the ${int(sideN)} hospitals on that side came out ${below ? "lower" : "higher"}. ${int(lower)} of ${int(N.hospitals)} hospitals have a lower figure than its ${pct(r.cms.pct)}.</p>`;
  } else if (r) mine = `<p class="cty-mine">${esc(r.name)} has no CMS figure, so it is not on the chart.</p>`;
  return `${mine}
    <p>${int(N.fell)} of ${int(N.hospitals)} hospitals came out lower under the FY2027 MS-DRGs; the median change is ${pct(N.median)}. Lighter case mixes fared worse: the fitted line, through the ${int(T.fitted)} hospitals with ${int(T.min_cases)} or more Medicare cases, rises about ${fix(T.per_doubling, 2)} percentage points for each doubling of FY2026 CMI and crosses zero near CMI ${piv}.</p>
    <p>Last October did the same: ${int(LY.fell)} of ${int(LY.n)} hospitals (${share(LY.fell / LY.n)}) came out lower, with the line crossing zero near CMI ${fix(LY.pivot, 2)}.</p>
    <div class="tscroll"><table class="tbl split"><thead><tr><th scope="col" class="l">Hospitals</th><th scope="col">Came out lower</th><th scope="col">Median</th></tr></thead>
      <tbody>${row("All", N.all)}${row("Rural", N.rural)}${row("Urban", N.urban)}</tbody></table></div>
    <p>Priced as CMS pays, on each hospital's transfer-adjusted FY2025 cases and base rate, with the FY2026 side at the rate before CMS's budget-neutrality cut, ${int(N.paidLess)} hospitals would be paid about ${usd(N.dollarsDown)} a year less between them and ${int(N.paidMore)} about ${usd(N.dollarsUp)} a year more. ${BASIS} Maryland, paid outside the IPPS, is left out. CMS sets its cut on total payment (IME, DSH, outliers and the rest), so on base payment alone the reset nets slightly negative. It moves money between hospitals more than it changes the total.</p>`;
}

/** Section render for #country (see the contract in app.js). */
export function render(r, sect) {
  if (unchanged(sect, r)) return;
  current = r;
  if (!chart) {
    chart = sect.querySelector("#chart");
    side = sect.querySelector("#cty-side");
    tip = sect.querySelector("#tip");
    sect.querySelector("#cap").innerHTML = CAPTION;
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
    // a scroll (of the page or any box around the chart) or a window resize moves the svg's page box
    const moved = () => { box = null; };
    addEventListener("scroll", moved, { capture: true, passive: true });
    addEventListener("resize", moved, { passive: true });
    // the dots are laid out for the chart's size, so a size change (a rotated phone, a resized window) redraws them
    redrawOnResize(chart, () => { hide(); if (build()) pick(current); });
  }
  hide();
  box = null;   // a new view redraws sections above the chart, which can move it on the page
  if (g || build()) pick(r);
  side.innerHTML = sidePanel(r);
}
