// October after October (#timeline): the chosen hospital's billed case mix index for 2024 and 2025, and at each
// October reset CMS's own measure of the new table on the same claims (last October: FY2024 claims, FY2025 to
// FY2026 tables, report.lastReset; this October: report.cms), with the national share lower at each. Pale blue
// bands mark the Octobers. A horizontal timeline where its labels fit, a vertical one below that (phones). The
// landing state draws the national CMI across this October. Ported from r2.js october() and its tl* helpers.
import { esc, fix, cmi, pct, share, fellOf, delta, idxPts, int } from "./fmt.js";
import { national } from "./report.js";
import { unchanged, redrawOnResize } from "./parts.js";

const NONE = "Not in CMS's data";
/** The timeline's columns: fiscal years ("c") and the October resets between them ("b"). */
const SEG = [["FY2024", "c", "Oct 2023 to Sept 2024"], ["Oct 2024", "b", "FY2025 table"], ["FY2025", "c", "Oct 2024 to Sept 2025"],
  ["Oct 2025", "b", "FY2026 table"], ["FY2026", "c", "Oct 2025 to Sept 2026"], ["Oct 2026", "b", "FY2027 table"], ["FY2027", "c", "Oct 2026 to Sept 2027"]];
/** Horizontal layout's margins and band widths; a year column narrower than COL_MIN cannot hold the band's labels. */
const ML = 118, MR = 8, NARROW_BAND = 40, BAND = 112, COL_MIN = 170;

/** A national group (report.national) as a band prints it: the median hospital's change and the share lower. */
const nat = (g) => ({ nat: g.median, share: share(g.fell / g.n) });

/** What the drawing shows: the billed points and, per October, the claims priced under both tables and the effects. */
function model(r) {
  const N = national, LY = N.lastYear;
  const billed = r && r.billed ? [{ seg: 0, v: r.billed.y2024, sub: "billed, 2024" }, { seg: 2, v: r.billed.y2025, sub: "billed, 2025" }] : [];
  const lr = r && r.lastReset, c = r && r.cms;
  const own25 = lr ? { a: lr.cmi25, b: lr.cmi26, claims: "FY2024 claims" } : null;
  const own26 = c ? { a: c.cmi26, b: c.cmi27, claims: "FY2025 claims" } : null;
  const nat26 = { a: N.cmi26, b: N.cmi27, claims: "FY2025 claims", nat: true };
  return {
    billed,
    bands: {
      "Oct 2024": null,
      "Oct 2025": { pair: own25, own: lr ? lr.pct : null, ...nat(LY) },
      "Oct 2026": { pair: r ? own26 : nat26, own: c ? c.pct : null, ...nat(N.all) },
    },
  };
}

/** A linear CMI scale onto [a, b] with some air around the values; a flat line at the middle when there are none. */
function cmiScale(vs, a, b) {
  if (!vs.length) return () => (a + b) / 2;
  let lo = Math.min(...vs), hi = Math.max(...vs);
  const span = Math.max(hi - lo, hi * 0.02), pad = span * 0.18, c = (lo + hi) / 2;
  lo = c - span / 2 - pad; hi = c + span / 2 + pad;
  return (v) => a + ((v - lo) / (hi - lo)) * (b - a);
}
const cmiValues = (m) => [...m.billed.map((p) => p.v), ...Object.values(m.bands).flatMap((e) => (e && e.pair ? [e.pair.a, e.pair.b] : []))];

/** The drawing in words, for its <title>. */
function title(m, r) {
  const parts = m.billed.map((p) => `${SEG[p.seg][0]}, ${p.sub}: ${cmi(p.v)}`);
  for (const [name, e] of Object.entries(m.bands)) {
    if (!e) continue;
    const pair = e.pair ? `${e.pair.nat ? "national CMI" : "this hospital"} ${cmi(e.pair.a)} to ${cmi(e.pair.b)} on ${e.pair.claims}${e.own !== null ? `, ${pct(e.own)}` : ""}; ` : "";
    const none = r && e.own === null ? `this hospital ${NONE.charAt(0).toLowerCase() + NONE.slice(1)}; ` : "";
    parts.push(`${name} reset: ${pair}${none}median hospital ${pct(e.nat)}, ${e.share} of hospitals lower`);
  }
  return parts.join(". ") + ".";
}

/** Lay the columns end to end along one axis: band widths from bandLen(name), year columns colLen each. */
function layout(bandLen, colLen, start) {
  const out = [];
  let p = start;
  for (const [name, kind, sub] of SEG) {
    const l = kind === "b" ? bandLen(name) : colLen;
    out.push({ a: p, b: p + l, mid: p + l / 2, name, kind, sub });
    p += l;
  }
  return out;
}

const open = (W, H, m, r, layoutName) =>
  `<svg viewBox="0 0 ${W} ${Math.ceil(H)}" role="img" aria-labelledby="tlt" data-layout="${layoutName}"><title id="tlt">${esc(title(m, r))}</title>`;

/** One reset's claims under the outgoing table (hollow dot) and the incoming one (filled), joined. */
const pairMarks = (P, xa, ya, xb, yb) => {
  const k = P.nat ? "nat" : "mine";
  return `<line x1="${xa}" y1="${ya}" x2="${xb}" y2="${yb}" class="tl-pair ${k}"/><circle cx="${xa}" cy="${ya}" r="5.5" class="tl-from ${k}"/><circle cx="${xb}" cy="${yb}" r="6" class="tl-to ${k}"/>`;
};
/**
 * An October band: the pale fill and an edge at each end of `g` (a layout segment). It spans lo to hi the other
 * way: across the drawing's height in the horizontal layout, across its width in the vertical one (`rows`).
 */
const band = (g, lo, hi, rows) => rows
  ? `<rect x="${lo}" y="${g.a}" width="${hi - lo}" height="${g.b - g.a}" class="tl-band"/>` +
    [g.a, g.b].map((v) => `<line x1="${lo}" x2="${hi}" y1="${v}" y2="${v}" class="tl-band-edge"/>`).join("")
  : `<rect x="${g.a}" y="${lo}" width="${g.b - g.a}" height="${hi - lo}" class="tl-band"/>` +
    [g.a, g.b].map((v) => `<line x1="${v}" x2="${v}" y1="${lo}" y2="${hi}" class="tl-band-edge"/>`).join("");
const noFigure = (x, y) => `<text class="none" x="${x}" y="${y}">No figure in this data</text>`;

/**
 * A reset's figures as lines of text from (x, y) down: this hospital's (or "Not in CMS's data" when a hospital is
 * chosen), then the median hospital and the share lower. own: the big figure's and its caption's offsets from y.
 */
function figLines(e, r, x, y, own) {
  let s = "";
  if (e.own !== null) { s += `<text class="big mine" x="${x}" y="${y + own[0]}">${pct(e.own)}</text><text class="sub" x="${x}" y="${y + own[1]}">this hospital, CMS's figure</text>`; y += 42; }
  else if (r) { s += `<text class="none" x="${x}" y="${y}">${NONE}</text>`; y += 20; }
  return s + `<text class="nat" x="${x}" y="${y}">Median hospital ${pct(e.nat)}</text><text class="nat" x="${x}" y="${y + 16}">${e.share} of hospitals lower</text>`;
}

const billedLine = (m, x, y) => {
  if (m.billed.length !== 2) return "";
  const [p, q] = m.billed;
  return `<line x1="${x(p)}" y1="${y(p)}" x2="${x(q)}" y2="${y(q)}" class="tl-billed"/>`;
};

function horizontal(W, m, r) {
  const col = (W - ML - MR - NARROW_BAND - 2 * BAND) / 4;
  const segs = layout((n) => (n === "Oct 2024" ? NARROW_BAND : BAND), col, ML);
  const H = 352, cmiTop = 84, cmiBot = 196, effTop = 236, effBot = 322, zero = (effTop + effBot) / 2;
  const vs = cmiValues(m), y = cmiScale(vs, cmiBot, cmiTop);
  const effs = Object.values(m.bands).filter(Boolean).flatMap((e) => [Math.abs(e.nat), Math.abs(e.own || 0)]);
  const effMax = Math.max(0.005, ...effs) * 1.15, ey = (v) => zero - (v / effMax) * ((effBot - effTop) / 2);
  let s = open(W, H, m, r, "horizontal");
  for (const g of segs) if (g.kind === "b") s += band(g, 40, H, false);
  for (const g of segs) {
    if (g.kind === "c") s += `<text class="yr" x="${g.mid}" y="16" text-anchor="middle">${g.name}</text><text class="yr-sub" x="${g.mid}" y="32" text-anchor="middle">${g.sub}</text>`;
    else s += `<text class="bandlab" x="${g.mid}" y="56" text-anchor="middle">${g.name}</text>${g.b - g.a > 60 ? `<text class="band-sub" x="${g.mid}" y="70" text-anchor="middle">${g.sub}</text>` : ""}`;
  }
  const lane = (cmiTop + cmiBot) / 2;
  s += `<text class="lane" x="0" y="${lane - 8}">Case mix index,</text><text class="lane" x="0" y="${lane + 9}">${r ? "this hospital" : "national"}</text>`;
  if (!vs.length) s += `<text class="none" x="${segs[0].a}" y="${lane + 4}">${NONE}</text>`;
  s += `<text class="lane" x="0" y="${zero - 8}">Change from</text><text class="lane" x="0" y="${zero + 9}">the reset</text>`;
  s += `<line x1="${ML}" x2="${W - MR}" y1="${zero}" y2="${zero}" class="tl-zero"/><line x1="${ML}" x2="${W - MR}" y1="216" y2="216" class="tl-rule"/>`;
  // billed CMI, under the weights in force when the claims were paid
  s += billedLine(m, (p) => segs[p.seg].mid, (p) => y(p.v));
  for (const p of m.billed) {
    const x = segs[p.seg].mid, yy = y(p.v);
    s += `<circle cx="${x}" cy="${yy}" r="4.5" class="tl-bdot"/><text class="val" x="${x}" y="${yy - 11}" text-anchor="middle">${cmi(p.v)}</text><text class="sub" x="${x}" y="${yy + 20}" text-anchor="middle">${p.sub}</text>`;
  }
  // each reset: the same claims under the outgoing and the incoming table, drawn across its band
  for (const g of segs.filter((x) => x.kind === "b")) {
    const e = m.bands[g.name], tx = g.b + 10;
    if (!e) { s += noFigure(tx, zero + 4); continue; }
    if (e.pair) {
      const P = e.pair, xa = g.a + 10, xb = g.b - 10, ya = y(P.a), yb = y(P.b), cls = P.nat ? "" : " mine";
      s += pairMarks(P, xa, ya, xb, yb);
      s += `<text class="val${cls}" x="${xa - 10}" y="${ya + 5}" text-anchor="end">${cmi(P.a)}</text><text class="val${cls}" x="${xb + 10}" y="${yb + 5}">${cmi(P.b)}</text>`;
      s += `<text class="sub" x="${g.mid}" y="${Math.max(ya, yb) + 24}" text-anchor="middle">${P.claims}</text>`;
    }
    const hasOwn = e.own !== null;
    const bar = (v, x, k) => `<rect x="${x}" y="${Math.min(zero, ey(v))}" width="13" height="${Math.max(1.5, Math.abs(ey(v) - zero))}" class="tl-bar ${k}"/>`;
    s += bar(e.nat, hasOwn ? g.mid + 3 : g.mid - 6, "nat");
    if (hasOwn) s += bar(e.own, g.mid - 16, "mine");
    s += figLines(e, r, tx, effTop + 12, [6, 22]);
  }
  return s + "</svg>";
}

function vertical(W, m, r) {
  const bandLen = (n) => { const e = m.bands[n]; return !e ? 40 : e.pair ? 128 : r ? 90 : 76; };
  const segs = layout(bandLen, 64, 26);
  const H = segs[segs.length - 1].b + 4, la = Math.max(176, W * 0.5), lb = W - 44;
  const vs = cmiValues(m), x = cmiScale(vs, la, lb), mid = (la + lb) / 2;
  let s = open(W, H, m, r, "vertical");
  if (vs.length) s += `<text class="lane" x="${mid}" y="14" text-anchor="middle">Case mix index, ${r ? "this hospital" : "national"}</text>`;
  for (const g of segs) {
    if (g.kind === "c") { s += `<text class="yr" x="8" y="${g.mid - 3}">${g.name}</text><text class="yr-sub" x="8" y="${g.mid + 13}">${g.sub}</text>`; continue; }
    s += band(g, 0, W, true);
    s += `<text class="bandlab" x="8" y="${g.a + 18}">${g.name}, ${g.sub}</text>`;
    const e = m.bands[g.name];
    if (!e) { s += noFigure(8, g.a + 33); continue; }
    s += figLines(e, r, 8, g.a + 40, [4, 21]);
    if (e.pair) {
      const P = e.pair, ya = g.a + 34, yb = g.b - 22, xa = x(P.a), xb = x(P.b), cls = P.nat ? "" : " mine";
      s += pairMarks(P, xa, ya, xb, yb);
      const side = (xx) => (xx < mid ? [xx + 11, "start"] : [xx - 11, "end"]);
      const [ta, aa] = side(xa), [tb, ab] = side(xb);
      s += `<text class="val${cls}" x="${ta}" y="${ya + 5}" text-anchor="${aa}">${cmi(P.a)}</text><text class="val${cls}" x="${tb}" y="${yb + 5}" text-anchor="${ab}">${cmi(P.b)}</text>`;
    }
  }
  s += billedLine(m, (p) => x(p.v), (p) => segs[p.seg].mid);
  for (const p of m.billed) {
    const xx = x(p.v), yy = segs[p.seg].mid, right = xx < mid, tx = xx + (right ? 10 : -10), anchor = right ? "start" : "end";
    s += `<circle cx="${xx}" cy="${yy}" r="4.5" class="tl-bdot"/><text class="val" x="${tx}" y="${yy - 2}" text-anchor="${anchor}">${cmi(p.v)}</text><text class="sub" x="${tx}" y="${yy + 13}" text-anchor="${anchor}">${p.sub}</text>`;
  }
  return s + "</svg>";
}

/** The drawing for report r at the element's width: horizontal while a year column can hold its labels. */
function draw(tl, r) {
  const W = Math.round(tl.clientWidth);
  if (!W) return;
  const m = model(r);
  tl.innerHTML = (W - ML - MR - NARROW_BAND - 2 * BAND) / 4 >= COL_MIN ? horizontal(W, m, r) : vertical(W, m, r);
}

/** The two resets side by side, and what the billed index did in between. */
function table(r) {
  const N = national, LY = N.lastYear;
  const lr = r && r.lastReset, c = r && r.cms, b = r && r.billed;
  const fig = (x) => (x ? `<td class="mine">${pct(x.pct)}</td>` : `<td class="quiet">${NONE}</td>`);
  const pair = (x, from, to, year) => (x ? `<td>${cmi(x[from])} to ${cmi(x[to])}<small>${int(x.cases)} ${year} claims</small></td>` : `<td class="quiet">${NONE}</td>`);
  const own = r ? `<tr class="own"><th scope="row" class="l">${esc(r.name)}, CMS's figure</th>${fig(lr)}${fig(c)}</tr>` +
    (lr || c ? `<tr><th scope="row" class="l">Its case mix index, outgoing version to incoming</th>${pair(lr, "cmi25", "cmi26", "FY2024")}${pair(c, "cmi26", "cmi27", "FY2025")}</tr>` : "") : "";
  const both = lr && c && lr.pct < 0 && c.pct < 0;
  let scale = "";
  if (c && b) {
    const year = delta(b.y2024, b.y2025), reset = c.points;
    // by size: a reset that runs against the year's change is a larger or smaller move, not "more" of it
    const size = Math.sign(Math.abs(reset) - Math.abs(year)), against = reset * year < 0;
    const than = against ? ["a smaller move than", "a move as large as", "a larger move than"][size + 1] : ["less than", "as much as", "more than"][size + 1];
    scale = `<p>For scale: ${esc(r.name)}'s billed case mix index went from <b>${cmi(b.y2024)}</b> in 2024 to <b>${cmi(b.y2025)}</b> in 2025, ${idxPts(year)}. This October's reset moves it ${idxPts(reset)}, ${than} that whole year's change, and none of it comes from anything coded or treated at the hospital.${both ? " It came out lower at both resets." : ""}</p>`;
  } else if (both) scale = `<p>${esc(r.name)} came out lower at both resets.</p>`;
  return `<div class="tscroll"><table class="tbl oct"><thead><tr><th scope="col" class="l"><span class="vh">Measure</span></th><th scope="col" class="chg">October 2025<small>FY2026 table, FY2024 claims</small></th><th scope="col" class="chg">October 2026<small>FY2027 table, FY2025 claims</small></th></tr></thead><tbody>
    ${own}
    <tr><th scope="row" class="l">Hospitals that came out lower</th><td>${fellOf(LY)}</td><td>${fellOf(N.all)}</td></tr>
    <tr><th scope="row" class="l">Median hospital</th><td>${pct(LY.median)}</td><td>${pct(N.median)}</td></tr>
    <tr><th scope="row" class="l">CMI where the fitted line crosses zero</th><td>${fix(LY.pivot, 2)}</td><td>${fix(N.tilt.pivot, 2)}</td></tr>
    </tbody></table></div>
    ${scale}
    <p class="quiet">${b ? "Billed CMI is under the weights in force when the claims were paid, so it moves with patients, coding and the MS-DRG version together. " : ""}Each reset figure holds the claims still and changes only the MS-DRG version.</p>`;
}

let current = null, watching = false;

/** Section render for #timeline (see the contract in app.js): the drawing in #tl, the table in #oct-body. */
export function render(r, el) {
  if (unchanged(el, r)) return;
  const tl = el.querySelector("#tl");
  current = r;
  draw(tl, r);
  el.querySelector("#oct-body").innerHTML = table(r);
  // the drawing is laid out for its width, so a width change (a rotated phone, a resized window) redraws it
  if (!watching) { watching = true; redrawOnResize(tl, () => draw(tl, current)); }
}
