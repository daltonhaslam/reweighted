// The data façade against the pinned Expected values (constraints.md). Run: node --test tests/report.test.mjs
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as R from "../site/js/report.js";
import { pct, ratio, pts, fix, int, usd, money, fellOf } from "../site/js/fmt.js";
import { dollarCaption } from "../site/js/money.js";

const DATA = new URL("../site/data/", import.meta.url);
const fetched = [];
let failMix = false;   // flip to make the next mix-file read fail, as a dropped connection would
const fromDisk = async (path) => {
  fetched.push(path);
  if (failMix && path.startsWith("mix/")) { failMix = false; throw new Error(path + " offline"); }
  return JSON.parse(await readFile(new URL(path, DATA)));
};

before(() => R.load(fromDisk));

test("Choctaw 370100: CMS's figure, dollars and factor", async () => {
  const r = await R.hospital("370100");
  assert.equal(pct(r.cms.pct), "−1.11%");
  assert.equal(`${fix(r.cms.cmi26, 4)} → ${fix(r.cms.cmi27, 4)}`, "0.9630 → 0.9523");
  assert.equal(r.cms.cases, 147);
  assert.equal(r.cms.factor.toFixed(4), "1.0112");
  assert.equal(usd(r.cms.dollars), "$12,000");
  assert.ok(r.cms.dollars < 0);
  const cap = dollarCaption(r, "a year");
  assert.equal(cap.head, "About $12,000 a year less");
  assert.equal(cap.say, "about $12,000 a year less");
  // transfer-adjusted CMI x cases x rate each side, the FY2026 side at the rate without the budget-neutrality factors
  assert.ok(cap.math.includes("0.9520 × 146.58 transfer-adjusted cases × $6,881.35 = $960,252"), cap.math);
  assert.ok(cap.math.includes("0.9627 × 146.58 transfer-adjusted cases × $6,891.89 = $972,532"), cap.math);
  assert.equal(cap.amount, r.cms.dollars, "the headline's caption and cms.dollars are one product");
});

test("Choctaw 370100: last October", async () => {
  const { lastReset: ly } = await R.hospital("370100");
  assert.equal(pct(ly.pct), "−0.92%");
  assert.equal(`${fix(ly.cmi25, 4)} → ${fix(ly.cmi26, 4)}`, "0.9569 → 0.9481");
  assert.equal(ly.cases, 161);
});

test("MGH 220071: CMS's figure, dollars, factor and last October", async () => {
  const r = await R.hospital("220071");
  assert.equal(r.name, "Massachusetts General Hospital");
  assert.equal(pct(r.cms.pct), "+0.60%");
  assert.equal(`${fix(r.cms.cmi26, 4)} → ${fix(r.cms.cmi27, 4)}`, "2.7548 → 2.7713");
  assert.equal(int(r.cms.cases), "15,180");
  assert.equal(r.cms.factor.toFixed(4), "0.9940");
  assert.equal(usd(r.cms.dollars), "$2 million");
  assert.equal(dollarCaption(r).head, "About $2 million more");
  assert.equal(pct(r.lastReset.pct), "+0.13%");
});

test("010008 Crenshaw: no CMS figure", async () => {
  assert.equal((await R.hospital("010008")).cms, null);
});

test("250127 Choctaw Health Center: CMS figure, no public-file mix", async () => {
  const r = await R.hospital("250127");
  assert.notEqual(r.cms, null);
  assert.equal(r.pub, null);
  assert.equal(r.mixError, null);   // "no mix" is not "the mix failed to load"
  assert.equal(r.grade, null);
  assert.equal(r.movers, null);
  assert.deepEqual(r.families, []);
});

test("010006 North Alabama: public-file DRGs point opposite to CMS's figure", async () => {
  const r = await R.hospital("010006");
  assert.equal(r.grade.sameDirection, false);
  assert.equal(r.grade.opposite, true);
  assert.ok(r.cms.points > 0 && r.pub.points < 0);
});

test("260183: a public-file move that rounds to zero is not called opposite", async () => {
  const r = await R.hospital("260183");
  assert.equal(r.pub.points, 0);
  assert.ok(r.cms.points < 0);
  assert.equal(r.grade.sameDirection, true);
  assert.equal(r.grade.opposite, false);
});

test("hospitals carry no unrounded pubPct beside the printed-pair pub.pct", async () => {
  assert.ok(R.hospitals.every((h) => !("pubPct" in h)));
  assert.ok(!("pubPct" in (await R.hospital("010006"))));
});

test("paste: 1.5707 → 1.5653, −0.34%", () => {
  const { priced, skipped } = R.paste("291 120 / 871 90 / 193 40 / 470 60 / 177 25 / 189 30");
  assert.deepEqual(skipped, []);
  assert.equal(`${fix(priced.cmi26, 4)} → ${fix(priced.cmi27, 4)}`, "1.5707 → 1.5653");
  // printed-pair rule (R9): the percent is the one a reader gets from the two printed CMIs, 1.5653 / 1.5707 − 1
  assert.equal(pct(priced.pct), "−0.34%");
  assert.equal(pts(priced.points), "−0.0054");
  assert.deepEqual(R.paste("291 120\n871 90\n193 40\n470 60\n177 25\n189 30").priced.cmi27, priced.cmi27);
});

test("paste: a priced mix has a Report's movers and families, busiest first", () => {
  const { priced } = R.paste("291 120 / 871 90 / 193 40 / 470 60 / 177 25 / 189 30");
  assert.deepEqual(priced.movers.down.map((r) => r.code), ["291", "193", "871", "189"]);
  assert.deepEqual(priced.movers.up.map((r) => r.code), ["470", "177"]);
  assert.deepEqual(priced.families.map((f) => [f.fam, f.total]), [["291", 120], ["871", 90], ["469", 60], ["193", 40], ["177", 25]]);
  assert.deepEqual(priced.families[0].cases, [120, 0, 0]);
  assert.ok(priced.families.every((f) => f.steps.every((s) => s.usd26 === null && s.usd27 === null)), "no base rate for a pasted mix");
});

test("paste: messy text sums repeats, skips what it cannot read, estimates 077, lists DRGs with no weight", () => {
  const r = R.paste("MS-DRG,Cases\n291,100\n291,20\n4501 9\n\n077 5\n871 90 heart failure\n999 7");
  assert.deepEqual(r.skipped, ["4501 9", "871 90 heart failure"]);
  assert.deepEqual(r.unpriced, [["999", 7]]);
  const p = r.priced;
  assert.equal(p.cases, 125);
  assert.equal(p.rows.find((x) => x.code === "291").n, 120);
  assert.equal(p.rows.find((x) => x.code === "077").est, "succ");
  assert.equal(p.hasEst, true);
  assert.ok([p.cmi26, p.cmi27, p.pct, p.points, p.estShare].every(Number.isFinite));
  // nothing priceable: priced is null, and what was read is still reported
  assert.deepEqual(R.paste("999 5"), { mix: [999, 5], skipped: [], assumed: [], unpriced: [["999", 5]], priced: null });
  assert.deepEqual(R.paste("hello\nworld"), { mix: [], skipped: ["world"], assumed: [], unpriced: [], priced: null });
  // a comma read as a thousands separator comes back with the result, so the page can say so
  assert.deepEqual(R.paste("291 120,871").assumed, [{ line: "291 120,871", count: "120,871" }]);
});

test("national: hospitals lower, median, rural and urban", () => {
  const N = R.national;
  assert.equal(`${int(N.fell)} of ${int(N.hospitals)}`, "2,354 of 3,075");
  assert.equal(pct(N.median), "−0.33%");
  assert.equal(`${int(N.rural.fell)} of ${int(N.rural.n)}`, "617 of 671");
  assert.equal(pct(N.rural.median), "−0.61%");
  assert.equal(`${int(N.urban.fell)} of ${int(N.urban.n)}`, "1,737 of 2,404");
  assert.equal(pct(N.urban.median), "−0.25%");
  assert.ok(N.dollarsDown < 0 && N.dollarsUp > 0);
  assert.equal(`${usd(N.dollarsDown)} / ${usd(N.dollarsUp)}`, "$180 million / $140 million");
  assert.equal(`${N.paidLess} / ${N.paidMore}`, "2344 / 688");
});

test("Maryland: CMI figure, no IPPS dollars, out of the national totals", async () => {
  const r = await R.hospital("210002");
  assert.notEqual(r.cms, null);
  assert.equal(r.cms.dollars, null);
  assert.deepEqual(r.pay, ["md"]);
  const md = R.hospitals.filter((h) => h.ccn.startsWith("21"));
  assert.ok(md.length === 44 && md.every((h) => h.rate === null));
  assert.equal(R.national.paidLess + R.national.paidMore, 3075 - 43);   // every non-Maryland hospital with a CMS figure
});

test("Alaska 020001: one capital COLA, so CMS's rate to the cent", async () => {
  assert.equal(money((await R.hospital("020001")).rate), "$8,733.60");
});

test("Norton 180088: the percent rises, the dollars fall (transfer-adjusted, net of the cut)", async () => {
  const r = await R.hospital("180088");
  assert.ok(r.cms.points > 0 && r.cms.dollars < 0);
  assert.equal(usd(r.cms.dollars), "$200,000");
});

test("last year: 2,233 of 3,103 lower", () => {
  assert.equal(`${int(R.national.lastYear.fell)} of ${int(R.national.lastYear.n)}`, "2,233 of 3,103");
});

test("national groups share one shape, {n, fell, median}, and fellOf prints it", () => {
  const N = R.national;
  for (const g of [N.all, N.rural, N.urban, N.lastYear]) assert.ok(Number.isInteger(g.n) && Number.isInteger(g.fell) && Number.isFinite(g.median));
  assert.deepEqual([N.all.n, N.all.fell, N.all.median], [N.hospitals, N.fell, N.median]);
  assert.equal(fellOf(N.all), "2,354 of 3,075 (77%)");
  assert.equal(fellOf(N.lastYear), "2,233 of 3,103 (72%)");
  assert.equal(fellOf(N.rural), "617 of 671 (92%)");
});

test("tilt: pivot 1.911", () => {
  assert.equal(R.national.tilt.pivot.toFixed(3), "1.911");
});

test("Choctaw MCC step, DRG 689/690: weight and dollars per case", async () => {
  const r = await R.hospital("370100");
  const fam = r.families.find((f) => f.fam === "689");
  const s = fam.steps.find((x) => x.upper === "689" && x.lower === "690");
  assert.equal(s.name, "MCC step");
  assert.equal(`${fix(s.w26, 4)} → ${fix(s.w27, 4)}`, "0.3508 → 0.3405");
  assert.equal(money(r.rate), "$6,881.35");
  assert.equal("$" + int(s.usd27), "$2,343");   // whole dollars: rw.js's usd is "$" + fmt.int
});

test("find: name search", () => {
  assert.equal(R.find("ucsf")[0].name, "UCSF Medical Center");
  assert.equal(R.find("370100")[0].ccn, "370100");
  assert.deepEqual(R.find("  "), []);
});

test("find: every word of a query matches a name, city, state or CCN, in any order", () => {
  assert.equal(R.find("mass general")[0].ccn, "220071", "the quick pick's own label");
  assert.equal(R.find("choctaw hugo")[0].ccn, "370100");
  assert.equal(R.find("Choctaw Memorial Hospital, Hugo, OK")[0].ccn, "370100", "the text the dropdown shows");
  assert.equal(R.find("hugo choctaw")[0].ccn, "370100");
  assert.deepEqual(R.find(" , "), []);
});

test("hospital: an unknown CCN is null", async () => {
  assert.equal(await R.hospital("999999"), null);
});

test("hospital: a failed mix download surfaces as mixError, is not cached, and the retry works", async () => {
  failMix = true;
  const bad = await R.hospital("100007");
  assert.ok(bad.mixError instanceof Error);
  assert.equal(bad.pub, null);
  assert.notEqual(bad.cms, null);   // the headline does not depend on the mix
  const good = await R.hospital("100007");
  assert.equal(good.mixError, null);
  assert.ok(good.pub.cases > 0);
  assert.equal(fetched.filter((p) => p === "mix/10.json").length, 2);
});

test("families, drgList and priceMix: rw.js shapes with no NaN", () => {
  const fams = R.families();
  assert.ok(fams.length > 100);
  for (const f of fams) {
    assert.ok(f.name && f.members.every((m) => m.label));
    for (const s of f.steps) assert.ok(s.name && Number.isFinite(s.change), f.fam);
  }
  const list = R.drgList();
  assert.equal(list.length, Object.keys(R.drgs).length);
  assert.ok(list.every((d) => !Number.isNaN(d.w26) && !Number.isNaN(d.w27) && !Number.isNaN(d.wPct)));
  const p = R.priceMix([291, 120, 871, 90]);
  assert.equal(p.rows[0].type, "medical");
  assert.equal(p.rows[0].fam, "291");
  assert.equal(p.rows.length, 2);
});

test("load: a stale load neither overwrites newer data nor clears it when it fails", async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const staleFail = async (path) => { await gate; if (path === "drgs.json") throw new Error("stale"); return fromDisk(path); };
  const staleEmpty = async (path) => { await gate; const j = await fromDisk(path); return path === "hospitals.json" ? { ...j, rows: [] } : j; };
  const a = R.load(staleFail), b = R.load(staleEmpty), fresh = R.load(fromDisk);
  await fresh;
  release();
  await assert.rejects(a);
  await b;
  assert.ok(R.hospitals.length > 3000);
  assert.equal((await R.hospital("370100")).name, "Choctaw Memorial Hospital");
});

test("nationalMix: every national FY 2025 claim, in a Report's shape (movers, families busiest first)", () => {
  const m = R.nationalMix();
  assert.equal(m.cases, R.national.cases);
  assert.equal(m.unpriced.length, 0);
  assert.ok(Number.isFinite(m.pct) && m.rows.length > 700);
  assert.ok(m.families.length > 100 && m.families.every((f, i) => i === 0 || m.families[i - 1].total >= f.total));
  assert.equal(m.families[0].fam, "871");
  assert.ok(m.families.every((f) => f.steps.every((s) => s.usd26 === null && s.usd27 === null)), "no national base rate");
  assert.equal(m.movers.down.length, 10);
  assert.equal(m.movers.up.length, 10);
  assert.ok(m.movers.down.every((r) => r.dCmi < 0) && m.movers.up.every((r) => r.dCmi > 0));
  assert.equal(R.nationalMix(), m, "cached");
});

test("drgList: built once per load", () => {
  assert.equal(R.drgList(), R.drgList());
});

test("find: same hits and order as a plain scan of every hospital", () => {
  // every word in some field; then an exact name or CCN, a name starting with the query, a name starting with its
  // first word; then by cases
  const scan = (q, n) => {
    const low = (x) => (x || "").toLowerCase();
    const words = low(q).split(/[\s,]+/).filter(Boolean), whole = words.join(" ");
    const rank = (h) => {
      const name = low(h.name).split(/[\s,]+/).filter(Boolean).join(" ");
      return name === whole || h.ccn === whole ? 3 : name.startsWith(whole) ? 2 : name.startsWith(words[0]) ? 1 : 0;
    };
    return R.hospitals.filter((h) => words.every((w) => h.ccn.startsWith(w) || low(h.name).includes(w) || low(h.city).includes(w) || low(h.st) === w))
      .sort((a, b) => (rank(b) - rank(a)) || (b.bills || 0) - (a.bills || 0)).slice(0, n);
  };
  for (const q of ["hugo", "OK", "Massachusetts", "medical center", "37", "St. ", "mass general", "saint ok", "general, tx"]) {
    assert.deepEqual(R.find(q, 25), scan(q, 25), q);
  }
});

test("the grade gap and every printed CMS percent come from one value: the printed pair's ratio", async () => {
  const hit = [];
  for (const h of R.hospitals) {
    if (h.cmsPct === null) continue;
    const r = await R.hospital(h.ccn);
    assert.equal(r.cms.pct, ratio(r.cms.cmi26, r.cms.cmi27), h.ccn);
    hit.push(h.ccn);
  }
  assert.ok(hit.length > 3000);
  const r = await R.hospital("370100");
  assert.equal(pct(r.cms.pct), "−1.11%");
});
