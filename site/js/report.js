// The one data API the page modules import: the mockup's shared/rw.js API and field shapes, as ES
// exports, with every figure computed by the tested modules (calc.js, tiers.js, fmt.js). No DOM here:
// the tests import this file directly.
//
// Porting r2.js (the mockup) onto this file:
//   RW.ready / RW.hospitals / RW.find / RW.hospital / RW.national / RW.paste / RW.drgList / RW.families /
//   RW.drgs / RW.priceMix(mix)            -> the exports of the same names (await load() first)
//   RW.fmt.usd2 ("about $11,000")         -> fmt.usd (two significant figures); the under-$50 floor is
//                                            money.totalSay / money.dollarCaption
//   RW.fmt.usd (whole dollars, "$2,343")  -> fmt.usd0
//   RW.fmt.* otherwise                    -> fmt.js; RW.movers -> topMovers from calc.js; RW.TIER -> tiers.js
//   DRG titles are fmt.drgTitle (sentence case), not rw.js's Title Case.
// Every percent the page prints (a priced mix's pct, a Report's cms.pct and lastReset.pct) is the printed-pair
// ratio (fmt.ratio): the percent a reader gets from the two CMIs as printed. h.cmsPct, the unrounded ratio, is
// kept for the national counts and medians, the scatter's dots and its rank of a hospital among them.
import { fsum, priceMix as price, topMovers, hospitalRecords, parseMix } from "./calc.js";
import { familySteps, TIER, STEP, stepMove } from "./tiers.js";
import { drgTitle, ratio, delta, printedRate, quantile } from "./fmt.js";
import { stake } from "./money.js";

/** DRGs listed each way in a priced mix's `movers` (calc.topMovers). */
const MOVERS_N = 10;

/** drgs.json's y ("S" or "M") as rw.js spells it. */
const kind = (d) => (d.y === "S" ? "surgical" : "medical");

const BASE = new URL("../data/", import.meta.url);
/** Same-origin JSON from site/data/; rejects on any non-ok status. */
export const fetchJson = (path) => fetch(new URL(path, BASE)).then((r) => {
  if (!r.ok) throw Object.assign(new Error(path + " " + r.status), { status: r.status });
  return r.json();
});

export let hospitals = [];
export let national = null;
/** drgs.json as published: {code: {t, m, y, w26, w27, g26, g27, ...}}. */
export let drgs = null;

let getJson = fetchJson, ready, byCcn = new Map(), lastYear = {}, famCache = null, natMix = null, drgCache = null;
/** Per hospital, its lowercased name, city and state, and its name as find() words it (key), so find() lowercases only the query. */
let searchIndex = [];
const shards = new Map();

/** Load the core files. Call once before anything else; a failed load can be retried. */
export function load(loader = fetchJson) {
  getJson = loader;
  shards.clear();
  famCache = null;
  natMix = null;
  drgCache = null;
  const p = Promise.all(["hospitals.json", "drgs.json", "national.json", "lastyear.json"].map((f) => loader(f)))
    .then(([file, d, nat, ly]) => {
      if (ready !== p) return;   // a newer load() has started: its data wins
      drgs = d;
      lastYear = ly;
      hospitals = hospitalRecords(file).map((h) => Object.assign(h, { rural: h.urban === "RURAL", cmi26: h.cmi43, cmi27: h.cmi44 }));
      byCcn = new Map(hospitals.map((h) => [h.ccn, h]));
      searchIndex = hospitals.map((h) => {
        const name = h.name.toLowerCase();
        return { h, name, key: words(name).join(" "), city: (h.city || "").toLowerCase(), st: (h.st || "").toLowerCase() };
      });
      national = summarize(nat);
    })
    .catch((err) => { if (ready === p) ready = undefined; throw err; });
  ready = p;
  return p;
}

/** Dollars at stake as the headline prints them: printed CMI points x cases x printed rate (money.stake). */
const atStake = (h) => stake(delta(h.cmi43, h.cmi44), h.bills, h.rate);

/**
 * The national figures. all, rural, urban and lastYear are each a group in one shape, {n, fell, median}: how many
 * hospitals, how many came out lower, the median change (fmt.fellOf prints "2,354 of 3,075 (77%)"). all's three
 * are also hospitals, fell and median, the headline's names.
 */
function summarize(nat) {
  const withCms = hospitals.filter((h) => h.cmsPct !== null);
  const group = (a) => ({ n: a.length, fell: a.filter((h) => h.cmsPct < 0).length, median: quantile(a.map((h) => h.cmsPct).sort((x, y) => x - y), 0.5) });
  const all = group(withCms);
  const losers = withCms.filter((h) => h.cmsPct < 0), gainers = withCms.filter((h) => h.cmsPct > 0);
  const total = (a) => fsum(a.filter((h) => h.rate && h.bills).map(atStake));
  const { of, ...lastYear } = nat.tilt_last_year;
  return {
    all, hospitals: all.n, fell: all.fell, rose: gainers.length, median: all.median,
    rural: group(withCms.filter((h) => h.rural)), urban: group(withCms.filter((h) => !h.rural)),
    dollarsDown: total(losers), dollarsUp: total(gainers),
    cases: nat.cases, cmi26: nat.cmi26, cmi27: nat.cmi27, g26: nat.g26, g27: nat.g27,
    drgs26: nat.drgs26, drgs27: nat.drgs27, weightsUp: nat.w_up, weightsDown: nat.w_down,
    gmlosUp: nat.g_up, gmlosDown: nat.g_down, newDrgs: nat.new27, deletedDrgs: nat.deleted27,
    tilt: nat.tilt,               // {pivot: CMI where the fitted line crosses zero, per_doubling, slope, intercept, fitted, min_cases, fell, of, median}
    lastYear: { ...lastYear, n: of }, // last October's reset: a group, and its fitted line's measures
    rates: nat.rates,
  };
}

/** A query's words: split at spaces and commas, so "Hugo, OK" is two. */
const words = (q) => q.split(/[\s,]+/).filter(Boolean);

/**
 * Hospitals where every word of the query is in the name or city, is the two-letter state, or starts the CCN, so
 * "mass general" and "Choctaw Memorial Hospital, Hugo, OK" (what the dropdown shows) both find theirs. First an
 * exact name or CCN, then names that start with the query, then names that start with its first word; then by cases.
 */
export function find(q, n = 10) {
  const ws = words(String(q || "").toLowerCase());
  if (!ws.length) return [];
  const whole = ws.join(" ");
  const rank = (x) => (x.key === whole || x.h.ccn === whole ? 3 : x.key.startsWith(whole) ? 2 : x.key.startsWith(ws[0]) ? 1 : 0);
  const hits = searchIndex.filter((x) => ws.every((w) => x.h.ccn.startsWith(w) || x.name.includes(w) || x.city.includes(w) || x.st === w))
    .map((x) => [rank(x), x.h]);
  return hits.sort((a, b) => (b[0] - a[0]) || (b[1].bills || 0) - (a[1].bills || 0)).slice(0, n).map((x) => x[1]);
}

/** One hospital's public DRG mix, or null when CMS publishes none. Rejects when the file fails to load; a failure is not kept. */
function loadMix(ccn) {
  const key = ccn.slice(0, 2);
  if (!shards.has(key)) {
    const p = getJson("mix/" + key + ".json").catch((err) => { if (shards.get(key) === p) shards.delete(key); throw err; });
    shards.set(key, p);
  }
  return shards.get(key).then((block) => block[ccn] || null);
}

/**
 * A mix priced under both tables, with rw.js's fields and a Report's DRG detail: `movers` (calc.topMovers,
 * MOVERS_N each way) and `families` (busiest first, each step also in dollars per case at `rate`, or null with no
 * rate). Null when nothing in it has a weight.
 */
export function priceMix(mix, rate = null) {
  const p = price(mix, drgs);
  return p.cases ? detail(p, rate) : null;
}

/** A calc.priceMix result with something priced, given priceMix's fields. */
function detail(p, rate) {
  for (const r of p.rows) {
    const d = drgs[r.code];
    Object.assign(r, { title: drgTitle(d.t), type: kind(d), fam: d.fam || null, tier: d.tier || null });
  }
  return Object.assign(p, { pct: ratio(p.cmi26, p.cmi27), points: delta(p.cmi26, p.cmi27), hasEst: p.rows.some((r) => r.est),
    movers: topMovers(p.rows, MOVERS_N), families: familiesIn(p, rate) });
}

/* How far to trust the public-file DRG detail against CMS's figure: the worst of three checks, each pair
   [close, partial]. `near` is where the anchor-gap explanation stops calling the public mix close. */
export const TH = { dd: [0.0010, 0.0030], cov: [0.50, 0.25], gap: [0.06, 0.15], near: 0.02 };
const GRADE = ["close", "partial", "loose"];
const level = (v, [a, b], higherIsBetter) => v === null ? null : higherIsBetter ? (v >= a ? 0 : v >= b ? 1 : 2) : (v <= a ? 0 : v <= b ? 1 : 2);
/** A ratio's percent as fmt.pct prints it, in whole hundredths of a point, so two printed percents subtract exactly. */
const hundredths = (x) => Math.round(Number((x * 100).toFixed(2)) * 100);

function grade(h, cms, pub) {
  if (!cms || !pub) return null;
  const gap = Math.abs(hundredths(pub.pct) - hundredths(cms.pct)) / 1e4;
  const grades = [level(gap, TH.dd), level(h.coverage, TH.cov, true), level(h.anchorGap === null ? null : Math.abs(h.anchorGap), TH.gap)];
  const worst = Math.max(...grades.map((x) => (x === null ? 1 : x)));
  const sameDirection = Math.sign(pub.points) === Math.sign(cms.points) || cms.points === 0 || pub.points === 0;
  // opposite: the public-file DRGs point the other way from CMS's figure, so the DRG panels warn
  return { level: worst, word: GRADE[worst], grades, gap, coverage: h.coverage, anchorGap: h.anchorGap, sameDirection, opposite: !sameDirection };
}

/**
 * The full report for one hospital, or null for an unknown CCN. A mix file that fails to load leaves
 * pub null and sets mixError (call again to retry); a hospital CMS publishes no mix for has mixError null.
 */
export async function hospital(ccn) {
  if (!ready) throw new Error("report.js: load() has not succeeded");
  await ready;
  const h = byCcn.get(ccn);
  if (!h) return null;
  let mix = null, mixError = null;
  try { mix = await loadMix(ccn); } catch (err) { mixError = err; }
  const rate = printedRate(h.rate);
  const pub = mix ? priceMix(mix, rate) : null;
  const cms = h.cmsPct === null ? null : {
    cmi26: h.cmi43, cmi27: h.cmi44, pct: ratio(h.cmi43, h.cmi44), points: delta(h.cmi43, h.cmi44), cases: h.bills, rate,
    factor: h.cmi43 / h.cmi44,                                   // multiply an FY 2027-weighted CMI by this to compare with FY 2026
    dollars: rate && h.bills ? atStake(h) : null,                // CMI points x Medicare cases x base rate per unit of weight
  };
  const ly = lastYear[ccn];
  const lastReset = ly ? { cmi25: ly[0], cmi26: ly[1], pct: ratio(ly[0], ly[1]), points: delta(ly[0], ly[1]), cases: ly[2] } : null;
  return { ...h, rate, cms, pub, mixError, grade: grade(h, cms, pub), lastReset,
    movers: pub ? pub.movers : null, families: pub ? pub.families : [],
    billed: h.billed24 && h.billed25 ? { y2024: h.billed24, y2025: h.billed25, change: h.billed25 - h.billed24 } : null,
    publicShows: h.vis24, publicTotal: h.tot24 };
}

/** The severity families present in a priced mix, busiest first, each step also in dollars per case at `rate`. */
function familiesIn(pub, rate) {
  const byCode = new Map(pub.rows.map((r) => [r.code, r.n]));
  const out = [];
  for (const f of families()) {
    const cases = f.members.map((m) => byCode.get(m.code) || 0);
    const total = cases.reduce((a, b) => a + b, 0);
    if (!total) continue;
    out.push({ ...f, cases, total, steps: f.steps.map((s) => ({ ...s, usd27: rate ? s.w27 * rate : null, usd26: rate ? s.w26 * rate : null })) });
  }
  return out.sort((a, b) => b.total - a.total);
}

/**
 * The landing state's mix: every FY 2025 claim in CMS's national counts (drgs.json n44) priced under both tables,
 * as priceMix returns it, so it carries a Report's `movers` and `families` under the same names and a section draws
 * the national state and a hospital by one path. There is no national base rate, so each step's usd26 / usd27 is
 * null. Built once, then cached.
 */
export function nationalMix() {
  if (natMix) return natMix;
  const mix = [];
  for (const [code, d] of Object.entries(drgs)) if (d.n44) mix.push(code, d.n44);
  natMix = priceMix(mix);
  return natMix;
}

/**
 * Parse and price a pasted DRG list: {mix, skipped, assumed, unpriced, priced}. skipped: the lines calc.parseMix
 * could not read; assumed: the lines it read with a comma taken as a thousands separator; unpriced: the [code, cases] pairs with no weight in either table; priced: as priceMix returns it, with no
 * base rate (each step's usd26 / usd27 is null), or null when nothing has a weight.
 */
export function paste(text) {
  const { mix, skipped, assumed } = parseMix(text);
  const p = price(mix, drgs);
  return { mix, skipped, assumed, unpriced: p.unpriced, priced: p.cases ? detail(p, null) : null };
}

/** Every DRG row, for the table. Built once per load and shared: do not modify the rows. */
export const drgList = () => (drgCache = drgCache || Object.entries(drgs).map(([code, d]) => ({
  code, title: drgTitle(d.t), mdc: d.m, type: kind(d),
  w26: +d.w26, w27: +d.w27, wPct: d.w26 > 0 ? d.w27 / d.w26 - 1 : null, g26: +d.g26, g27: +d.g27, n43: d.n43, n44: d.n44,
  est: d.est || null, via: d.via || null, pool: d.pool || null, capped: d.u27 !== undefined, fam: d.fam || null, tier: d.tier || null,
})));

/** Severity families (tiers.familySteps) with rw.js's labels: member.label, step.name, step.change, step.pct. */
export function families() {
  famCache = famCache || familySteps(drgs).map((f) => {
    const tierOf = new Map(f.members.map((m) => [m.code, m.tier]));
    return { ...f, members: f.members.map((m) => ({ ...m, label: TIER[m.tier] })),
      steps: f.steps.map((s) => { const mv = stepMove(s); return { ...s, name: STEP[tierOf.get(s.upper)], change: mv.d, pct: mv.p }; }) };
  });
  return famCache;
}
