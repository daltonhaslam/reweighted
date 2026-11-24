// Prints the JS summary for every hospital so the Python test can compare it with the pipeline's.
import { readFileSync, readdirSync } from "node:fs";
import { priceMix } from "../site/js/calc.js";
const data = new URL("../site/data/", import.meta.url);
const drgs = JSON.parse(readFileSync(new URL("drgs.json", data)));
const out = {};
for (const f of readdirSync(new URL("mix/", data))) {
  const block = JSON.parse(readFileSync(new URL("mix/" + f, data)));
  for (const [ccn, mix] of Object.entries(block)) {
    const s = priceMix(mix, drgs);
    const sumD = s.rows.reduce((a, r) => a + r.dCmi, 0);
    out[ccn] = [s.cases, s.cmi26, s.cmi27, s.g26, s.g27, sumD];
  }
}
process.stdout.write(JSON.stringify(out));
