// Severity ladders (#s-ladders), the CDI view: each of the hospital's severity families as a ladder, its rungs the
// DRGs' FY2027 weights and the gaps between them the steps, drawn to scale and labeled with what each is worth per
// case at the hospital's base rate; FY2026's ladder beside it. Busiest families first, six shown, the rest behind
// "Show all N families". Ported from r2.js ladders(). The drawing is parts.ladder, which the paste result and the
// DRG table share. The landing state draws report.js's nationalMix(), which has a Report's `families`.
import { esc, int, money } from "./fmt.js";
import { nationalMix } from "./report.js";
import { noDetail, ladderGrid } from "./parts.js";
import { noRateWhy } from "./money.js";

const SCALE = "Each rung is a DRG's FY2027 weight and the gap between two rungs is the step, drawn to scale: what documenting the MCC or CC adds to a case's weight.";

const head = (title, dek) => `<div class="sect-h"><h2 id="lad-h">${title}</h2>${dek ? `<p class="dek">${dek}</p>` : ""}</div>`;

/** The busiest six families, then the rest behind a disclosure (parts.ladderGrid). */
const REST = { id: "lad-rest" };

function national() {
  const fams = nationalMix().families;
  return head("Severity ladders, nationally", `${SCALE} The busiest families come first, by FY2025 national cases. Choose a hospital to see its own families priced at its base rate.`) +
    ladderGrid(fams, (fa) => ({ casesWord: "cases", sub: `${int(fa.total)} national cases` }), REST);
}

function hospital(r) {
  const title = `Severity ladders at ${esc(r.name)}`;
  const none = noDetail(r, "The ladders need this hospital's DRG detail, which did not load.");
  if (none) return head(title) + none;
  const fams = r.families, perCase = r.rate !== null;
  const counts = "Case counts are its CY2024 Medicare discharges in CMS's public file, which leaves out DRGs with 10 or fewer (marked ≤10); families are in order of those counts.";
  if (!fams.length) return head(title) + `<p class="note">CMS's public file shows none of this hospital's severity families. It lists only DRGs with 11 or more discharges.</p>`;
  const dek = perCase
    ? `${SCALE} Dollars are the step at this hospital's FY2027 base rate of ${money(r.rate)} per unit of weight, under both tables, so a step's move is the weight change alone; the headline's dollars also count CMS's budget-neutrality cut. ${counts}`
    : `${SCALE} ${noRateWhy(r)}, so steps are in weight. ${counts}`;
  return head(title, dek) + ladderGrid(fams, (fa) => ({ perCase, publicFile: true, sub: `${int(fa.total)} cases here` }), REST);
}

/** Section render for #s-ladders (see the contract in app.js). */
export function render(r, el) {
  el.innerHTML = r ? hospital(r) : national();
}
