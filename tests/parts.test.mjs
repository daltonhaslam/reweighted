// The shared section pieces (parts.js) and the fmt.js helpers sections share. Run: node --test tests/parts.test.mjs
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { noDetail, warnBox, peak, bar, unchanged, ladder } from "../site/js/parts.js";
import * as R from "../site/js/report.js";
import { dir, usd0, placeLine } from "../site/js/fmt.js";

test("fmt: dir, usd0, placeLine", () => {
  assert.deepEqual([dir(0.1), dir(-0.1), dir(0)], ["up", "dn", "flat"]);
  assert.equal(usd0(2343.4), "$2,343");
  assert.equal(placeLine({ city: "Hugo", st: "OK", beds: 34 }), "Hugo, OK, 34 beds");
  assert.equal(placeLine({ city: "", st: "AL", beds: null }), "AL");
  assert.equal(placeLine({ city: null, st: "", beds: 12 }), "12 beds");
});

test("peak and bar: one scale, a 4% floor, direction as a class", () => {
  const down = [{ dCmi: -0.004 }], up = [{ dCmi: 0.0001 }, { dCmi: 0.002 }];
  assert.equal(peak(down, up), 0.004);
  assert.equal(peak([], []), 1e-9);
  assert.equal(bar(down[0], 0.004), '<td class="bar"><i class="dn" style="width:100.0%"></i></td>');
  assert.equal(bar(up[0], 0.004), '<td class="bar"><i class="up" style="width:4.0%"></i></td>');
  assert.ok(!/background/.test(bar(up[1], 0.004)), "no inline color");
});

test("noDetail: null with a mix; a retry naming the CCN when the mix failed; the reason in full, or a pointer to it, when CMS lists none", () => {
  assert.equal(noDetail({ pub: {} }, "x"), null);
  for (const full of [false, true]) {
    const failed = noDetail({ pub: null, mixError: new Error("x"), ccn: "370100" }, "This hospital's DRG detail did not load.", full);
    assert.match(failed, /This hospital's DRG detail did not load\. Check the connection and try again\./);
    assert.match(failed, /<button [^>]*data-retry data-ccn="370100"/);
  }
  const none = noDetail({ pub: null, mixError: null, cms: {} }, "unused", true);
  assert.match(none, /no DRGs with 11 or more cases/);
  assert.match(none, /covers all its FY2025 Medicare claims/);
  assert.ok(!/unused|button/.test(none));
  const pointer = noDetail({ pub: null, mixError: null, cms: {} }, "unused");
  assert.equal(pointer, '<p class="note">No DRG detail for this hospital; <a href="#movers">see why</a>.</p>');
});

test("warnBox: says which way each figure points", () => {
  const w = warnBox({ pub: { points: -0.001, pct: -0.002 }, cms: { points: 0.002, pct: 0.003 } }, true);
  assert.match(w, /DRGs lower the case mix index \(−0\.20%\); CMS's figure .* raises it \(\+0\.30%\)/);
  assert.match(w, /leads, not the reason/);
});

test("unchanged: skips a repeat of the same view only", () => {
  const el = { dataset: {} };
  assert.equal(unchanged(el, null), false);
  assert.equal(unchanged(el, null), true);
  assert.equal(unchanged(el, { ccn: "370100" }), false);
  assert.equal(unchanged(el, { ccn: "370100" }), true);
  assert.equal(unchanged(el, null), false);
});

test("ladder: dollars or weight, ≤10 for a public-file zero, unchanged when the printed figures match, data escaped", async () => {
  await R.load(async (path) => JSON.parse(await readFile(new URL("../site/data/" + path, import.meta.url))));
  const fam = (await R.hospital("370100")).families[0];   // Kidney and urinary tract infections: 689 (none listed), 690 (29)
  const a = ladder(fam, { perCase: true, publicFile: true, sub: "29 cases here" });
  assert.match(a, /<h3>Kidney and urinary tract infections<\/h3>/);
  assert.match(a, /29 cases here, DRGs 689 and 690</);
  assert.match(a, />\$2,343 a case</);
  assert.match(a, />down from \$2,414</);
  assert.match(a, /1\.1415, ≤10 here/);
  assert.match(a, /0\.8010, 29 here/);
  assert.match(a, /class="lg-step dn"/);
  assert.ok(!/style=|fill="/.test(a), "no inline color");
  const w = ladder(fam, { casesWord: "cases" });
  assert.match(w, />0\.3405 weight</);
  assert.match(w, /1\.1415, 0 cases/);
  const same = { ...fam, name: "A <b> & C", steps: fam.steps.map((s) => ({ ...s, usd26: 100.4, usd27: 99.6, change: 0 })) };
  const u = ladder(same, { perCase: true });
  assert.match(u, />\$100 a case<\/text><text [^>]*>unchanged</);
  const tiny = { ...fam, steps: fam.steps.map((s) => ({ ...s, usd26: 100.4, usd27: 99.6, change: -0.0001 })) };
  assert.match(ladder(tiny, { perCase: true }), /class="lg-step flat"/, "a box colored for a move its label calls unchanged");
  assert.match(ladder(tiny, {}), /class="lg-step dn"/);
  assert.match(u, /A &lt;b&gt; &amp; C/);
  assert.ok(!/A <b>/.test(u));
});
