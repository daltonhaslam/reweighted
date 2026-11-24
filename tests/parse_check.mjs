// Unit checks for parseMix. Exits non-zero on failure.
import assert from "node:assert/strict";
import { parseMix } from "../site/js/calc.js";
// p: what the line reader priced and skipped; assumed(): the lines read with a comma taken as a thousands separator
const p = (t) => { const { mix, skipped } = parseMix(t); return { mix, skipped }; };
const assumed = (t) => parseMix(t).assumed;
assert.deepEqual(p("DRG,Cases\n470,120\n871\t1,234\n291;56").mix, [470, 120, 871, 1234, 291, 56]);
assert.deepEqual(p("470,120,1.9").mix, [470, 120]);                         // DRG, cases, weight
assert.deepEqual(p("470,12,345"), { mix: [], skipped: ["470,12,345"] });    // ambiguous: refuse
assert.deepEqual(p('"470","MAJOR JOINT, LOWER","1,201"').mix, [470, 1201]); // quoted export with a title
assert.deepEqual(p("12,345"), { mix: [12, 345], skipped: [] });             // two columns is two columns
assert.deepEqual(p("DRG 470 - Major joint: 120").mix, [470, 120]);
assert.deepEqual(p("Total discharges for the year").skipped.length + p("x\nTotal: none").skipped.length, 1); // header skipped, junk reported
assert.deepEqual(p("MS-DRG 064  88\n064 12").mix, [64, 100]);               // spaces; repeated DRGs add up
assert.deepEqual(p("470,0\n470,-3\nabc").skipped.length, 3);
// a count is a whole number: a decimal column before it is a weight, and a number inside a title is not the count
assert.deepEqual(p("470, 1.9432, 120"), { mix: [470, 120], skipped: [] }); // DRG, weight, cases
assert.deepEqual(p("207 RESP SYSTEM DX W VENT SUPPORT > 96 HOURS 45"), { mix: [207, 45], skipped: [] });
assert.deepEqual(p("470 12.5"), { mix: [], skipped: ["470 12.5"] });       // a fractional count is not read
assert.deepEqual(p("470,120,130"), { mix: [], skipped: ["470,120,130"] }); // two different whole numbers: refuse
assert.deepEqual(p("470,120.0\n871\t1,234.00").mix, [470, 120, 871, 1234]); // a trailing .0 is still whole
assert.deepEqual(p("470 MAJOR JOINT 1.9432 120").mix, [470, 120]);           // title, weight, cases
assert.deepEqual(p("470 120 cases").skipped, ["470 120 cases"]);             // no whole number after the last word
// A second whole number after the DRG makes a column line ambiguous: listed back, never guessed.
assert.deepEqual(p("470,120,,5"), { mix: [], skipped: ["470,120,,5"] });
assert.deepEqual(p("470\t120\tMedicare\t3").mix, []);
assert.deepEqual(p("470,MAJOR JOINT,120,360").mix, []);
assert.deepEqual(p("470,MAJOR JOINT,120").mix, [470, 120]);
assert.deepEqual(p("470\t120\tMedicare").mix, [470, 120]);
assert.deepEqual(p("470 120 120").mix, [470, 120]);
// One line with " / " between pairs reads as separate lines; a slash inside a word ("w/o", "W/MCC") does not split.
assert.deepEqual(p("291 120 / 871 90 / 193 40"), { mix: [291, 120, 871, 90, 193, 40], skipped: [] });
assert.deepEqual(p("291\t120 /\t871\t90").mix, [291, 120, 871, 90]);
assert.deepEqual(p("291 HEART FAILURE W/O MCC 120").mix, [291, 120]);
assert.deepEqual(p("291 HEART FAILURE W/MCC 120").mix, [291, 120]);
// The slash splits a line only when every piece is a DRG-and-count pair (two numbers or more); otherwise the line
// is read whole, so "470 / 12" under a "DRG / Cases" header is DRG 470 with 12 cases.
assert.deepEqual(p("DRG / Cases\n470 / 12\n291 120"), { mix: [470, 12, 291, 120], skipped: [] });
assert.deepEqual(p("291 HEART FAILURE W/MCC 120\n291 / 5").mix, [291, 125]);
assert.deepEqual(p("291 120 / 871 90 / 193"), { mix: [], skipped: ["291 120 / 871 90 / 193"] }); // some pieces pairs, some not: not guessed at
assert.deepEqual(p("291,120 / 871,90").mix, [291, 120, 871, 90]);
assert.deepEqual(p('"470","HIP / KNEE REPLACEMENT","120"'), { mix: [470, 120], skipped: [] }); // a spaced slash inside quotes is not a line break
assert.deepEqual(p('"291","HEART / X","5" / 871 90').mix, [291, 5, 871, 90]); // one outside the quotes still is
// Fail-safe: a slash line splits only when every piece is a clean DRG-and-count pair, and is read whole only when it
// holds one DRG and one count at most ("470 / 12", a "DRG / Cases" header); any other slash line is listed, never priced.
const skipOnly = (t) => assert.deepEqual(p(t), { mix: [], skipped: [t] }, t);
skipOnly("291 / 120 / 871 / 90 / 193 / 40");
skipOnly("470 / 12 / 871 / 9");
skipOnly("470 / 12 / 9");
skipOnly("291 120 / 871");                                   // partial pair at the end
skipOnly("291 / 120 871 90");                                // partial pair at the start
skipOnly("291 120 cases / 871 90");                          // a piece with words after its count is not a clean pair
skipOnly("291 120.5 / 871 90");                              // a piece with a fractional count is not a clean pair
assert.deepEqual(p("470 / 12.0"), { mix: [470, 12], skipped: [] });          // decimal-aware: one count, read whole
skipOnly("470 / 12.5");                                       // read whole, and the parser refuses a fractional count
assert.deepEqual(p("291 / 5"), { mix: [291, 5], skipped: [] });
assert.deepEqual(p("DRG / Cases\n470 / 12"), { mix: [470, 12], skipped: [] });
assert.deepEqual(p("470 HIP / KNEE / SHOULDER 12"), { mix: [470, 12], skipped: [] });
assert.deepEqual(p("291 120 / 871 90 / "), { mix: [291, 120, 871, 90], skipped: [] }); // a trailing slash leaves a blank piece
assert.deepEqual(p("DRG 291 120 / DRG 871 90").mix, [291, 120, 871, 90]);
// A count with thousands commas after a space ("871 1,234") is one number, in a slash line or on its own; with no
// space ("291,120") the comma still separates two columns.
assert.deepEqual(p("871 1,234 / 291 5"), { mix: [871, 1234, 291, 5], skipped: [] });
assert.deepEqual(p("871 1,234"), { mix: [871, 1234], skipped: [] });
assert.deepEqual(p("DRG 871 1,234 / 291,120"), { mix: [871, 1234, 291, 120], skipped: [] });
assert.deepEqual(p("291,120 / 871 1,234.0").mix, [291, 120, 871, 1234]);
skipOnly("871 1,234 / 291");                                 // still a partial pair
skipOnly("871 12,34 / 291 5");                               // "12,34" is not a thousands-grouped count
skipOnly("871 1,234 5 / 291 5");                             // three numbers in a piece
assert.deepEqual(p("871 1,234,5"), { mix: [], skipped: ["871 1,234,5"] });
// Fail-safe: a comma read as a thousands separator in a space-separated line is priced, and the line is listed back
// as an assumption ("291 120,871" may be 120 cases and a stray column), never silently.
assert.deepEqual(parseMix("871 1,234"), { mix: [871, 1234], skipped: [], assumed: [{ line: "871 1,234", count: "1,234" }] });
assert.deepEqual(parseMix("291 120,871"), { mix: [291, 120871], skipped: [], assumed: [{ line: "291 120,871", count: "120,871" }] });
assert.deepEqual(assumed("871 1,234 / 291 5"), [{ line: "871 1,234", count: "1,234" }]);
// a title, then a grouped count: the count is the last token, as for any space-separated line with words
assert.deepEqual(parseMix("871 SEPTICEMIA W MCC 1,234"), { mix: [871, 1234], skipped: [], assumed: [{ line: "871 SEPTICEMIA W MCC 1,234", count: "1,234" }] });
assert.deepEqual(p("207 RESP SYSTEM DX W VENT SUPPORT > 96 HOURS 1,045").mix, [207, 1045]);
assert.deepEqual(p("470 1.9432 1,201").mix, [470, 1201]);                    // a weight, then a grouped count
skipOnly("291 120 1,234");                                   // two different whole numbers: refuse
skipOnly("871 HEART, LUNG 1,234");                           // a comma outside the count: not guessed at
// Fail-safe: a comma-column line with a field that ends in a number after a space ("120 1", "MAJOR JOINT 1") may be a
// thousands-grouped count the comma split ("1,234"), so it is listed back, never priced.
skipOnly("470,120 1,234");
skipOnly("470,MAJOR JOINT 1,234");
skipOnly("470,120 cases 1,234");
skipOnly("470,120 1,2345");
skipOnly("470,MAJOR JOINT 1,234,567");
skipOnly("470, 120,120");                                    // 120 cases and 120, or 120,120 cases
skipOnly("470, 1,234 cases");
skipOnly("470, 120,871 MAJOR JOINT");
skipOnly("470, 120,120.0");
assert.deepEqual(p("470, 120, 1.9432"), { mix: [470, 120], skipped: [] });   // comma-space columns still read
assert.deepEqual(p("470, 120,1.9432"), { mix: [470, 120], skipped: [] });    // a weight after the count is not grouped
assert.deepEqual(p("470,RESP SYSTEM > 96 HOURS,45"), { mix: [470, 45], skipped: [] });   // a number inside a title field
assert.deepEqual(p('470,"MAJOR JOINT 1",120'), { mix: [470, 120], skipped: [] });      // a quoted title is its own column
// a comma inside a tab or quoted column is that column's own: nothing assumed
assert.deepEqual(assumed("DRG,Cases\n470,120\n871\t1,234\n291;56"), []);
assert.deepEqual(assumed('"470","MAJOR JOINT, LOWER","1,201"'), []);
assert.deepEqual(assumed("291,120 / 871,90"), []);
assert.deepEqual(p("291 120\n470 / 12 / 9\n871 90"), { mix: [291, 120, 871, 90], skipped: ["470 / 12 / 9"] }); // the rest still prices
// Linear on huge input: a long run of spaces with no slash, and a 200,000-pair one-line paste.
const ms = (f) => { const t = performance.now(); f(); return performance.now() - t; };
const spaces = ms(() => assert.deepEqual(p("1" + " ".repeat(200000) + "x").mix, []));
assert.ok(spaces < 200, `200,000 spaces took ${spaces.toFixed(0)} ms`);
const pairs = ms(() => assert.equal(p("291 120 / ".repeat(200000) + "871 90").mix[1], 120 * 200000));
assert.ok(pairs < 2000, `a 200,000-pair slash paste took ${pairs.toFixed(0)} ms`);
console.log("ok");
