// The headline's verb and place, over every hospital. Run: node --test tests/answer.test.mjs
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as R from "../site/js/report.js";
import { moves } from "../site/js/answer.js";
import { pct, place } from "../site/js/fmt.js";

const DATA = new URL("../site/data/", import.meta.url);
before(() => R.load(async (p) => JSON.parse(await readFile(new URL(p, DATA)))));

test("moves: never 'lowers' or 'raises' by a percent that prints 0.00%", async () => {
  let zero = 0, tiny = 0;
  for (const h of R.hospitals) {
    if (h.cmsPct === null) continue;
    const r = await R.hospital(h.ccn), m = moves(r.cms);
    assert.ok(!/0\.00%/.test(m), `${h.ccn}: ${m}`);
    if (pct(r.cms.pct) === "0.00%") { assert.match(m, /unchanged|less than 0\.01%/, h.ccn); r.cms.points === 0 ? zero++ : tiny++; }
    else assert.match(m, r.cms.pct < 0 ? /^lowers .* by \d/ : /^raises .* by \d/, h.ccn);
  }
  assert.equal(moves((await R.hospital("100002")).cms), "leaves its case mix index unchanged");
  assert.equal(moves((await R.hospital("440017")).cms), "changes its case mix index by less than 0.01%");
  assert.equal(moves((await R.hospital("370100")).cms), "lowers its case mix index by 1.11%");
  assert.ok(zero >= 12 && tiny >= 1, `zero ${zero}, tiny ${tiny}`);
});

test("place: no stray comma when the city or state is missing", () => {
  assert.equal(place({ city: "Hugo", st: "OK" }), "Hugo, OK");
  assert.equal(place({ city: "", st: "AL" }), "AL");
  assert.equal(place({ city: null, st: "" }), "");
  const h = R.hospitals.find((x) => x.ccn === "010138");
  assert.equal(place(h), "AL");
});
