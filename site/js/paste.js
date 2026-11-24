// Price your own discharges (#s-paste): the reader pastes a DRG mix, and the page prices it under both tables in
// this browser (report.paste, which reads it with calc.parseMix; nothing is fetched or sent). The result: the case
// mix index under each table and the change, what was skipped or could not be priced, the DRGs that moved it
// (parts.moverColumns, as #s-movers draws them) and the severity ladders for its families (parts.ladderGrid).
// Ported from r2.js wirePaste(). Not a hospital section: wire() runs once from app.js start(), and the result
// stays on screen through every hospital pick.
import { $, esc, int, cmi, pct, pctU, estNote } from "./fmt.js";
import { paste, drgs } from "./report.js";
import { moverColumns, ladderGrid } from "./parts.js";

export const SAMPLE = "291 120\n871 90\n193 40\n470 60\n177 25\n189 30";

/** Lines, DRGs and notes listed in full up to this many, then "and N more". */
const LIST = 5;
/** A skipped line longer than this is cut short, so one stray paragraph cannot fill the result. */
const LINE = 60;

const word = (n, one, many) => (n === 1 ? one : many);
const plural = (n, one, many) => `${int(n)} ${word(n, one, many)}`;
/** "a", "a and b", "a, b and c", or the first LIST then "and N more". */
const andMore = (list, say) => {
  const s = list.slice(0, LIST).map(say);
  if (list.length > LIST) return s.join(", ") + ` and ${int(list.length - LIST)} more`;
  return s.length < 2 ? s.join("") : s.slice(0, -1).join(", ") + " and " + s[s.length - 1];
};
const quote = (line) => `“${esc(line.length > LINE ? line.slice(0, LINE) + "…" : line)}”`;

/** The lines parseMix could not read, quoted back with what a line needs. */
const skippedSay = (skipped) => skipped.length
  ? `Skipped ${plural(skipped.length, "line", "lines")} it could not read: ${andMore(skipped, quote)}. Each line needs an MS-DRG of one to three digits and its case count; with spaces only, the count must come last.`
  : "";

/** The lines whose count was read with a comma taken as a thousands separator (calc.parseMix's assumed). */
const assumedSay = (assumed) => assumed.length
  ? `Read a comma as a thousands separator in ${andMore(assumed, (a) => `${quote(a.line)} (${a.count} ${a.count === "1" ? "case" : "cases"})`)}. If a comma there separates two columns, fix that line.`
  : "";

/** "No weight in either table for DRGs 999 and 998": the DRGs read but in neither table. */
const noWeight = (unpriced) => `No weight in either table for ${word(unpriced.length, "DRG", "DRGs")} ${andMore(unpriced, ([code]) => code)}`;
/** The same, beside a priced result: those DRGs are left out of it. */
const unpricedSay = (unpriced) => unpriced.length
  ? `${noWeight(unpriced)}, so ${word(unpriced.length, "it is", "they are")} left out.`
  : "";

/**
 * How much of the mix is priced on estimated weights, with each estimated DRG's reason (fmt.estNote), busiest
 * first. ≈ itself is keyed under the movers tables (parts.moverColumns).
 */
function estSay(p) {
  const est = p.rows.filter((r) => r.est).sort((a, b) => b.n - a.n);
  if (!est.length) return "";
  const notes = est.slice(0, LIST).map((r) => `DRG ${r.code}: ${estNote(drgs[r.code])}`).join(" ");
  return `${pctU(p.estShare, 1)} of this mix's FY2026 case weight is in DRGs with an estimated weight. ${notes}` +
    (est.length > LIST ? ` ${plural(est.length - LIST, "more DRG is", "more DRGs are")} priced the same way.` : "");
}

/** The result for one paste, as HTML. */
export function result(text) {
  const { skipped, unpriced, assumed, priced: p } = paste(text);
  const notes = (...say) => say.filter(Boolean).map((s) => `<p class="quiet">${s}</p>`).join("");
  if (!p) {
    // lines read but no DRG in either table: the format was right, so name the DRGs; nothing read: show the format
    const warn = unpriced.length
      ? `<b>${noWeight(unpriced)}.</b>`
      : `<b>No DRG and case count pairs found.</b> Put one MS-DRG and its case count on each line, like 291 120.`;
    return `<p class="warn">${warn}</p>` + notes(skippedSay(skipped), assumedSay(assumed));
  }
  const fams = p.families;
  return `<div class="p-res"><p class="pfig">${pct(p.pct)}</p>
      <dl><dt>CMI, FY2026 table</dt><dd>${cmi(p.cmi26)}</dd><dt>CMI, FY2027 table</dt><dd>${cmi(p.cmi27)}</dd><dt>Cases priced</dt><dd>${int(p.cases)}</dd></dl></div>
    ${notes(assumedSay(assumed), skippedSay(skipped), unpricedSay(unpriced), estSay(p))}
    ${moverColumns(p.movers, "Cases", 5)}
    ${fams.length ? `<h3 class="pres-h">The severity steps in your mix, in weight</h3>` +
      ladderGrid(fams, (fa) => ({ casesWord: "yours", sub: `${int(fa.total)} of your cases` }), { shown: 4, id: "pres-rest", small: true }) : ""}`;
}

/** Wire the paste box once, after the data has loaded (app.js start()). */
export function wire() {
  const box = $("#mix"), out = $("#pres");
  const run = () => { out.innerHTML = result(box.value); };
  $("#price").addEventListener("click", run);
  $("#sample").addEventListener("click", () => { box.value = SAMPLE; run(); });
}
