// Prints money.stake for every hospital so the Python test can compare it with static_pages.stake.
import { readFileSync } from "node:fs";
import { hospitalRecords } from "../site/js/calc.js";
import { stake } from "../site/js/money.js";
const file = JSON.parse(readFileSync(new URL("../site/data/hospitals.json", import.meta.url)));
const out = {};
for (const h of hospitalRecords(file)) out[h.ccn] = stake(h);
process.stdout.write(JSON.stringify(out));
