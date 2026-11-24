// Pieces the section modules share. Not a section: sections import this file (with fmt.js and report.js), never
// each other and never app.js. This file reads no data module: everything it draws comes in as an argument (a
// Report, rows, a family). The markup helpers return HTML strings; their arguments are data unless a comment says
// an argument is HTML. Nothing here touches the DOM at a module's top level: the node tests import the sections,
// and so this file.
import { esc, pct, pts, dir, fix, int, usd0, delta, estSides, est, EST_KEY } from "./fmt.js";

/**
 * The public file every DRG panel draws on, and the floor CMS applies to it, as the panels name them (one place
 * to edit at the annual refresh): "From CMS's CY2024 public file, DRGs with 11 or more cases only".
 */
export const PUB_FILE = "CMS's CY2024 public file";
export const PUB_FLOOR = "DRGs with 11 or more cases";

/**
 * What a DRG panel shows when the hospital has no public-file mix, or null when it has one (draw the panel then).
 * - The mix download failed (r.mixError): `failed`, a whole sentence saying what did not load, e.g. "This
 *   hospital's DRG detail did not load.", then a Try again button. `failed` is HTML: escape any name in it.
 *   app.js routes the button (button[data-retry][data-ccn]): it redraws the same hospital, refetching the mix.
 * - CMS lists no DRGs for the hospital: with `full` (the first-screen movers panel, #movers), the reason in full;
 *   in every other panel, a short pointer to it.
 */
export function noDetail(r, failed, full = false) {
  if (r.pub) return null;
  if (r.mixError) {
    return `<div class="retry"><p class="note">${failed} Check the connection and try again.</p>
      <button type="button" class="btn-line" data-retry data-ccn="${esc(r.ccn)}">Try again</button></div>`;
  }
  if (!full) return `<p class="note">No DRG detail for this hospital; <a href="#movers">see why</a>.</p>`;
  return `<p class="note">${PUB_FILE} lists no ${PUB_FLOOR} for this hospital, so there is no DRG detail to show.${r.cms ? " CMS's figure in the headline covers all its FY2025 Medicare claims." : ""}</p>`;
}

/**
 * The warning drawn when the public-file DRGs point the other way from CMS's figure (r.grade.opposite).
 * `short`: true for the first-screen panel's shorter close.
 */
export function warnBox(r, short) {
  return `<p class="warn" role="note"><b>This list points the other way from CMS's figure.</b> The public-file DRGs ${r.pub.points < 0 ? "lower" : "raise"} the case mix index (${pct(r.pub.pct)}); CMS's figure on all its FY2025 Medicare claims ${r.cms.points < 0 ? "lowers" : "raises"} it (${pct(r.cms.pct)}).${short ? " Read these DRGs as leads, not the reason for the headline." : " The public file is a year older and leaves out DRGs billed 10 or fewer times, so read these rows as leads, not the explanation."}</p>`;
}

/** The largest |dCmi| across any number of row lists: the full-length bar for bar(). Never zero. */
export const peak = (...rowsets) => Math.max(1e-9, ...rowsets.flat().map((r) => Math.abs(r.dCmi)));

/**
 * One table cell holding a row's share of the CMI change as a bar, `max` (from peak) being full length. A bar is
 * never shorter than 4%, so the smallest row still shows one. Its color is its direction's class (CSS td.bar i.up/.dn).
 */
export const bar = (r, max) =>
  `<td class="bar"><i class="${dir(r.dCmi)}" style="width:${Math.max(4, Math.abs(r.dCmi) / max * 100).toFixed(1)}%"></i></td>`;

/** A row's weights, FY2026 to FY2027, with ≈ on each one CMS did not publish (an estimate; fmt.estSides). */
export const weights = (r) => { const [e26, e27] = estSides(r.est); return `${est(e26, fix(r.w26, 4))} to ${est(e27, fix(r.w27, 4))}`; };

function moverTable(rows, title, unit, max, cls) {
  if (!rows.length) return `<div><h3>${title}</h3><p class="quiet">None in this mix.</p></div>`;
  return `<div><h3>${title}</h3><div class="tscroll"><table class="tbl mvtab${cls ? " " + cls : ""}"><thead><tr><th scope="col" class="l">DRG</th><th scope="col" class="l">Title</th><th scope="col">${unit}</th><th scope="col">Weight, FY2026 to FY2027</th><th scope="col" class="chg">CMI points</th><th scope="col" class="bar"><span class="vh">Size of the pull</span></th></tr></thead><tbody>${rows.map((r) => {
    const w = weights(r);
    return `<tr><td class="l code">${r.code}</td><td class="l">${esc(r.title)}<small class="mw">Weight ${w}</small></td><td>${int(r.n)}</td><td class="wt">${w}</td><td class="chg b">${pts(r.dCmi)}</td>${bar(r, max)}</tr>`;
  }).join("")}</tbody></table></div></div>`;
}

/**
 * The full movers tables, "Pulled it down" and "Pushed it up", for a mix with a Report's `movers` (a hospital,
 * nationalMix() or a pasted mix): the first n rows each way, bars on one scale. `unit` heads the count column.
 * When a row shown carries ≈, the key (fmt.EST_KEY) follows the tables. `cls` is an extra class for both tables
 * ("nat": the national mix, whose six-figure counts sit under a wrapping head; see site.css).
 */
export function moverColumns(movers, unit, n, cls = "") {
  const down = movers.down.slice(0, n), up = movers.up.slice(0, n), max = peak(down, up);
  const key = down.concat(up).some((r) => r.est) ? `<p class="quiet">${EST_KEY}</p>` : "";
  return `<div class="mvcols">${moverTable(down, "Pulled it down", unit, max, cls)}${moverTable(up, "Pushed it up", unit, max, cls)}</div>${key}`;
}

/** Disclosure targets drawn empty, by id: the function that draws each one's content when it first opens. */
const drawOnOpen = new Map();

/**
 * Open or close a disclosure. Draw it as
 *   <button type="button" data-toggle aria-controls="ID" aria-expanded="false" data-closed="how" data-open="hide">how</button>
 * with its target `<… id="ID" hidden>`; app.js calls this for every click on button[aria-controls][data-toggle],
 * so a section wires nothing. data-open / data-closed are optional labels for the two states. A target drawn
 * empty is filled the first time it opens (ladderGrid's hidden families).
 */
export function disclose(btn) {
  const id = btn.getAttribute("aria-controls"), target = document.getElementById(id);
  if (!target) return;
  if (target.hidden && drawOnOpen.has(id)) { target.innerHTML = drawOnOpen.get(id)(); drawOnOpen.delete(id); }
  target.hidden = !target.hidden;
  btn.setAttribute("aria-expanded", String(!target.hidden));
  const label = target.hidden ? btn.dataset.closed : btn.dataset.open;
  if (label) btn.textContent = label;
}

/**
 * For a section whose output depends only on national data and on which hospital is chosen (not on its mix):
 * true when `el` already shows the view for report `r`, so its render can return without redrawing. The view key
 * is r?.ccn ?? null. The first call for a new key records it and returns false.
 *   export function render(r, el) { if (unchanged(el, r)) return; el.innerHTML = …; }
 */
export function unchanged(el, r) {
  const key = String(r?.ccn ?? null);
  if (el.dataset.view === key) return true;
  el.dataset.view = key;
  return false;
}

/**
 * For a drawing laid out for its element's width (the timeline, the scatter): call draw() again when the
 * element's width, rounded to the pixel, changes (a rotated phone, a resized window), at most once a frame. The
 * width at this call counts as drawn. The scatter's height follows the same breakpoints as its width.
 */
export function redrawOnResize(el, draw) {
  let drawn = Math.round(el.clientWidth), frame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const w = Math.round(el.clientWidth);
      if (w === drawn) return;
      drawn = w;
      draw();
    });
  }).observe(el);
}

/* ---------- severity ladders: the ladders section, and later the paste result and the DRG table ---------- */

/** Pixels per unit of weight, shared by every ladder so their gaps compare; a ladder taller than MAX_H is drawn smaller. */
const K = 132, MAX_H = 330, LW = 360;
/** Push label positions apart so each is at least `gap` below the one above. */
const spread = (ys, gap) => { const o = ys.slice(); for (let i = 1; i < o.length; i++) o[i] = Math.max(o[i], o[i - 1] + gap); return o; };
const r1 = (v) => Math.round(v * 10) / 10;
/** "689 and 690", "291, 292 and 293". */
const codeList = (c) => c.length < 3 ? c.join(" and ") : c.slice(0, -1).join(", ") + " and " + c[c.length - 1];

/**
 * How a figure moved, by d, its change as printed (so it never reads "up from" the figure it shows): "up from
 * $2,414", "down from 0.3508" or "unchanged". `was` is the old figure as printed.
 */
export const moved = (d, was) => (d ? `${d > 0 ? "up" : "down"} from ${was}` : "unchanged");

/**
 * A step's labels and direction: [what it is worth now, how it moved, dir class]. In dollars per case when `perCase`
 * (the move by the whole dollars as printed), else in weight; the box's color uses the same move, so they agree.
 */
function stepSay(st, perCase) {
  const [now, was, d] = perCase ? [usd0(st.usd27), usd0(st.usd26), delta(st.usd26, st.usd27, 0)] : [fix(st.w27, 4), fix(st.w26, 4), st.change];
  return [`${now} ${perCase ? "a case" : "weight"}`, moved(d, was), dir(d)];
}

/** The ladder's drawing: each FY2027 rung at its weight, the gaps (steps) colored by direction, FY2026's ladder beside it. */
function ladderSvg(fam, { perCase, casesWord, publicFile }) {
  const m = fam.members;
  const w27 = m.map((x) => x.w27), w26 = m.map((x) => x.w26);
  const hi = Math.max(...w27, ...w26), lo = Math.min(...w27, ...w26);
  const k = (hi - lo) * K > MAX_H ? MAX_H / (hi - lo) : K;
  const top = 30, y = (w) => r1(top + (hi - w) * k);
  const X26 = [146, 160], X27 = [172, 210], LX = 224;
  const rungY = w27.map(y), rungL = spread(rungY.map((v) => v + 2), 36);
  const stepY = fam.steps.map((_, i) => (rungY[i] + rungY[i + 1]) / 2), stepL = spread(stepY, 54);
  const height = Math.max(y(lo) + 22, rungL[rungL.length - 1] + 26, (stepL[stepL.length - 1] || 0) + 32);
  const say = fam.steps.map((st) => stepSay(st, perCase));
  const label = fam.name + ". " + fam.steps.map((st, i) => `${st.name}: ${say[i][0]}, ${say[i][1]}`).join("; ") + ".";
  let s = `<svg viewBox="0 0 ${LW} ${Math.ceil(height)}" role="img" aria-label="${esc(label)}">` +
    `<text class="t-h" x="${(X26[0] + X26[1]) / 2}" y="12" text-anchor="middle">FY26</text><text class="t-h" x="${(X27[0] + X27[1]) / 2}" y="12" text-anchor="middle">FY27</text>`;
  // FY2026: the same ladder, pale
  for (let i = 0; i + 1 < m.length; i++) s += `<rect x="${X26[0]}" y="${y(w26[i])}" width="${X26[1] - X26[0]}" height="${Math.max(0, r1(y(w26[i + 1]) - y(w26[i])))}" class="lg-ghost"/>`;
  const g26a = y(Math.max(...w26)), g26b = y(Math.min(...w26));
  for (const x of X26) s += `<line x1="${x}" x2="${x}" y1="${g26a}" y2="${g26b}" class="lg-side"/>`;
  for (const w of w26) s += `<line x1="${X26[0] - 2}" x2="${X26[1] + 2}" y1="${y(w)}" y2="${y(w)}" class="lg-rung26"/>`;
  // FY2027: each step a box between its rungs, colored by how the step moved
  fam.steps.forEach((st, i) => { s += `<rect x="${X27[0]}" y="${rungY[i]}" width="${X27[1] - X27[0]}" height="${Math.max(0, r1(rungY[i + 1] - rungY[i]))}" class="lg-step ${say[i][2]}"/>`; });
  for (const x of X27) s += `<line x1="${x}" x2="${x}" y1="${rungY[0]}" y2="${rungY[rungY.length - 1]}" class="lg-rail"/>`;
  for (const v of rungY) s += `<line x1="${X27[0] - 4}" x2="${X27[1] + 4}" y1="${v}" y2="${v}" class="lg-rung"/>`;
  // rungs: the DRG, its weight and its cases (the public file lists no DRG with 10 or fewer: "≤10")
  m.forEach((x, i) => {
    const ly = rungL[i], n = fam.cases ? fam.cases[i] : null;
    const cases = n === null ? "" : `, ${n || !publicFile ? int(n) : "≤10"} ${casesWord}`;
    if (Math.abs(ly - 2 - rungY[i]) > 3) s += `<path d="M138 ${ly - 4} L143 ${rungY[i]}" class="lg-lead"/>`;
    s += `<text text-anchor="end" x="136" y="${ly - 2}" class="t-r">${x.code} ${esc(x.label.replace("without", "w/o"))}</text>` +
      `<text text-anchor="end" x="136" y="${ly + 13}" class="t-c">${fix(w27[i], 4)}${cases}</text>`;
  });
  // steps: name, worth now, how it moved
  fam.steps.forEach((st, i) => {
    const ly = stepL[i];
    if (Math.abs(ly - stepY[i]) > 3) s += `<path d="M${X27[1] + 3} ${stepY[i]} L${LX - 4} ${ly}" class="lg-lead"/>`;
    s += `<text x="${LX}" y="${ly - 14}" class="t-s">${esc(st.name)}</text><text x="${LX}" y="${ly + 4}" class="t-v">${say[i][0]}</text>` +
      `<text x="${LX}" y="${ly + 20}" class="t-s">${say[i][1]}</text>`;
  });
  return { svg: s + "</svg>", scaled: k < K };
}

/**
 * One severity family as a ladder card: an <article class="lad"> with the family's name, a sub line and the drawing.
 * `fam` is a family from a Report's or nationalMix()'s `families` (or report.families(), which has no cases).
 * perCase: label steps in dollars per case (needs usd26 / usd27), else in weight. casesWord: what follows a rung's
 * case count ("here", "cases"). publicFile: the counts are CMS's public file, which leaves out DRGs with 10 or fewer
 * cases, so a 0 prints "≤10". sub: the start of the sub line (plain text); the DRG numbers follow it.
 */
export function ladder(fam, { perCase = false, casesWord = "here", publicFile = false, sub = "" } = {}) {
  const l = ladderSvg(fam, { perCase, casesWord, publicFile });
  const line = `${sub ? sub + ", " : ""}DRGs ${codeList(fam.members.map((x) => x.code))}${l.scaled ? ". Drawn at a smaller scale than the others" : ""}`;
  return `<article class="lad"><h3>${esc(fam.name)}</h3><p class="sub">${esc(line)}</p>${l.svg}</article>`;
}

const KEY = `<div class="key" aria-hidden="true"><span><i class="k-grew"></i>The step grew under FY2027</span>` +
  `<span><i class="k-shrank"></i>The step shrank</span><span><i class="k-ghost"></i>The same ladder under FY2026</span></div>`;

/**
 * Severity families as ladder cards under the color key: the first `shown` drawn, the rest behind a "Show all N
 * families" disclosure whose target has id `id` (unique on the page; app.js routes the button) and is drawn the
 * first time it opens. opts(fam) gives each ladder()'s options. small: the paste result's narrower cards.
 * Insert the HTML before the next ladderGrid() call with the same id.
 */
export function ladderGrid(fams, opts, { shown = 6, id, small = false }) {
  const draw = (list) => list.map((fa) => ladder(fa, opts(fa))).join("");
  const rest = fams.slice(shown), cls = small ? "ladders small" : "ladders";
  const all = `Show all ${int(fams.length)} families`;
  if (!rest.length) { drawOnOpen.delete(id); return KEY + `<div class="${cls}">${draw(fams)}</div>`; }
  drawOnOpen.set(id, () => draw(rest));
  return KEY + `<div class="${cls}">${draw(fams.slice(0, shown))}</div>` +
    `<div class="more-row"><button type="button" class="btn-line" data-toggle aria-controls="${id}" aria-expanded="false" data-closed="${all}" data-open="Show the busiest ${shown} only">${all}</button></div>
      <div class="${cls} lad-rest" id="${id}" hidden></div>`;
}
