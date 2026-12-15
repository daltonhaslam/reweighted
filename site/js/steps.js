// What each severity step is worth per case (#steps): the hospital's busiest severity families from its public-file
// mix, each step's weight under both tables and, at its base rate, in dollars per case. Nationally, the busiest
// families in weight. Ported from r2.js meeting() / meetingNational() / stepsTable().
// The landing state draws report.js's nationalMix(), which has a Report's `families`, through the same table.
import { esc, int, fix, pct, pts, usd0, delta } from "./fmt.js";
import { nationalMix } from "./report.js";
import { noDetail, moved } from "./parts.js";
import { noRateWhy } from "./money.js";

function table(fams, limitRows, perCase) {
  let n = 0, body = "";
  for (const fm of fams) {
    if (n >= limitRows) break;
    n += fm.steps.length;
    body += `<tbody><tr class="fam"><th colspan="3" scope="rowgroup" title="${esc(fm.name)}">${esc(fm.name)}</th><td class="fn">${int(fm.total)} cases</td></tr>` +
      fm.steps.map((s) => `<tr><td>${s.name.replace(" step", "")} <span class="codes">${s.upper}/${s.lower}</span></td><td>${fix(s.w26, 4)} to ${fix(s.w27, 4)}</td>` +
        (perCase ? `<td class="usd chg">${usd0(s.usd27)}</td><td>${usd0(s.usd26)}</td>`
          : `<td class="usd chg">${s.pct === null ? "n/a" : pct(s.pct, 1)}</td><td>${pts(s.change)}</td>`) + `</tr>`).join("") + `</tbody>`;
  }
  const head = ["Step", `Weight, <span class="nw">FY2026 to FY2027</span>`, perCase ? "Now" : "Change", perCase ? "Was" : "Points"];
  return `<table class="stt"><thead><tr>${head.map((t, i) => `<th scope="col"${i === 2 ? ' class="chg"' : ""}>${t}</th>`).join("")}</tr></thead>${body}</table>`;
}

function national() {
  return `<h2>The busiest severity steps, nationally</h2><p class="note">Choose a hospital to price each step at its own base rate.</p>${table(nationalMix().families, 8, false)}`;
}

function hospital(r) {
  const title = `<h2>What each severity step is worth per case</h2>`;
  const none = noDetail(r, "The severity steps need this hospital's DRG detail, which did not load.");
  if (none) return title + none;
  const fams = r.families, perCase = r.rate !== null, s0 = fams[0] && fams[0].steps[0];
  if (!fams.length) return title + `<p class="note">No severity families in this hospital's public-file mix.</p>`;
  const lead = perCase
    ? `${esc(fams[0].name)}: the ${s0.name} is worth about ${usd0(s0.usd27)} per case here, ${moved(delta(s0.usd26, s0.usd27, 0), usd0(s0.usd26))}.`
    : `${noRateWhy(r)}, so steps are in weight.`;
  return `${title}<p class="note">${lead}</p>${table(fams, 6, perCase)}
    <p class="steps-foot"><span>A step is the weight between two severity levels${perCase ? ", with both tables at this hospital's FY2027 base rate" : ""}.</span><a href="#s-ladders">${fams.length === 1 ? "See it as a ladder" : "See them as ladders"}</a></p>`;
}

/** Section render for #steps (see the contract in app.js). */
export function render(r, el) {
  el.innerHTML = r ? hospital(r) : national();
}
