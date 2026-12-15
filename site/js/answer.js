// The headline panel (#answer): the hospital's CMS figure, what it is worth, the restatement factor and a
// sentence to copy; or, with no hospital chosen, the national figure. Ported from r2.js meeting() / meetingNational().
import { esc, int, fix, cmi, pct, pts, usd, delta, place, placeLine } from "./fmt.js";
import { dollarCaption, payNotes, OPPOSITE, FLOOR } from "./money.js";
import { national } from "./report.js";

const COPY = "Copy the sentence";
const HOLD = 2000;   // ms the button reads "Copied"
let copiedTimer = 0;

const where = (r) => [esc(placeLine(r)), r.cms ? (r.rural ? "rural" : "urban") : null, `CMS number ${esc(r.ccn)}`]
  .filter(Boolean).join(", ");
const unsigned = (s) => s.replace(/^[+−]/, "");

/** This page's absolute link for a hospital. */
const link = (ccn) => location.origin + location.pathname + "?h=" + encodeURIComponent(ccn);

/** What the update does to the CMI, by the percent as it prints: a figure that prints 0.00% neither lowers nor raises it. */
export function moves(c) {
  if (c.points === 0) return "leaves its case mix index unchanged";
  const p = pct(c.pct);
  if (p === "0.00%") return "changes its case mix index by less than 0.01%";
  return `${c.pct < 0 ? "lowers" : "raises"} its case mix index by ${unsigned(p)}`;
}

/** The sentence a reader copies onto a slide: plain text, one sentence, then the page link. */
export function sentence(r) {
  const c = r.cms;
  const at = place(r);
  return `${r.name}${at ? ` (${at})` : ""}: CMS's FY2027 MS-DRG update ${moves(c)} on the same FY2025 Medicare claims (${cmi(c.cmi26)} to ${cmi(c.cmi27)}); to compare an FY2027 CMI with FY2026, multiply it by ${fix(c.factor, 4)}. ${link(r.ccn)}`;
}

function nationalHead() {
  const N = national, LY = N.lastYear;
  return `<h1 class="hosp">Every hospital with a CMS figure</h1><p class="where">${int(N.hospitals)} hospitals in the FY2027 impact file</p>
    <p class="fig">${pct(N.median)}</p>
    <p class="fig-say">is the median hospital's change in case mix index from the new FY2027 MS-DRG version, on the same claims; ${int(N.fell)} of ${int(N.hospitals)} come out lower. CMS's figure includes grouper changes as well as the new weights.</p>
    <div class="rows">
      <div class="row"><span class="k">Last October's reset left lower</span><span class="v">${int(LY.fell)} of ${int(LY.n)}</span></div>
      <div class="row"><span class="k">National CMI, FY2026 table to FY2027 table</span><span class="v">${cmi(N.cmi26)} to ${cmi(N.cmi27)}</span></div>
      <div class="row stack"><span class="k">Base payment, ${int(N.paidLess)} hospitals paid less; ${int(N.paidMore)} paid more</span><span class="v">${usd(N.dollarsDown)} less; ${usd(N.dollarsUp)} more</span></div>
    </div>
    <p class="prompt">Find a hospital in the search above to fill this screen with its own numbers, or start with <a data-go data-ccn="370100" href="?h=370100">Choctaw Memorial Hospital</a> or <a data-go data-ccn="220071" href="?h=220071">Massachusetts General Hospital</a>.</p>`;
}

function withFigure(r) {
  const c = r.cms, b = r.billed, lr = r.lastReset;
  // c.dollars and the caption are one product (money.stake); the caption adds the words and the arithmetic
  const cap = c.dollars !== null ? dollarCaption(r, "a year") : null;
  const notes = payNotes(r.pay);
  if (cap && Math.abs(cap.amount) >= FLOOR && Math.sign(cap.amount) !== Math.sign(c.points)) notes.unshift(OPPOSITE);   // includes a 0.00% figure
  // with dollars, "how" opens the arithmetic and the notes; without, "why" opens the notes (Maryland's reason)
  const body = cap ? `${cap.math} a year, on CMS's transfer-adjusted FY2025 cases. ${[cap.basis, ...notes].join(" ")}` : notes.join(" ");
  const toggle = cap ? "how" : notes.length ? "why" : "";
  const value = cap ? cap.say : r.pay && r.pay.includes("md") ? "not paid under the IPPS" : "no base rate on file";
  const money = `<div class="row"><span class="k">Base payment${toggle ? ` <button type="button" class="linkbtn" data-toggle data-closed="${toggle}" data-open="hide" aria-expanded="false" aria-controls="a-arith">${toggle}</button>` : ""}</span>
        <span class="v">${value}</span>${toggle ? `
        <p class="x" id="a-arith" hidden>${body}</p>` : ""}</div>`;
  return `<p class="fig mine">${pct(c.pct)}</p>
    <p class="fig-say">in case mix index from the FY2027 MS-DRG update, new weights and grouper changes together. CMS priced the same ${int(c.cases)} FY2025 Medicare claims under both years' MS-DRG versions: CMI ${cmi(c.cmi26)} to ${cmi(c.cmi27)}.</p>
    <div class="rows">
      ${money}
      <div class="row"><span class="k">To compare an FY2027 CMI with FY2026, multiply it by</span><span class="v">${fix(c.factor, 4)}</span>
        <div class="x"><p class="said">${esc(sentence(r))}</p><span class="copyrow"><button type="button" class="btn" data-copy>${COPY}</button><span class="status" role="status"></span></span></div></div>
      ${lr ? `<div class="row"><span class="k">Last October's reset, on FY2024 claims</span><span class="v">${pct(lr.pct)}</span></div>` : ""}
      ${b ? `<div class="row billed"><span class="k">Billed CMI change, 2024 to 2025</span><span class="v">${pts(delta(b.y2024, b.y2025))}</span>
        <p class="x">${cmi(b.y2024)} to ${cmi(b.y2025)}. Compare this reset: ${pts(c.points)}</p></div>` : ""}
    </div>`;
}

const noFigure = () => `<p class="fig fig-none">No CMS figure</p>
  <p class="fig-say">CMS published no figure for this hospital: its FY2027 impact file has no case mix index for it, so there is no CMS percent, dollar estimate or restatement factor.</p>`;

/** Copy the sentence; where the clipboard is blocked, select it and say so. */
async function copy(btn, r) {
  const st = btn.parentElement.querySelector(".status"), said = btn.closest(".x").querySelector(".said");
  clearTimeout(copiedTimer);
  try {
    await navigator.clipboard.writeText(sentence(r));
    btn.textContent = "Copied";
    st.textContent = "";
    copiedTimer = setTimeout(() => { btn.textContent = COPY; }, HOLD);
  } catch {
    const range = document.createRange();
    range.selectNodeContents(said);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    st.textContent = `This browser blocked copying. The sentence is selected: press Ctrl+C (⌘C on a Mac).`;
  }
}

/** Section render (see the contract in app.js). The "how" disclosure is routed by app.js (parts.disclose). */
export function render(r, el) {
  if (!r) { el.innerHTML = nationalHead(); return; }
  el.innerHTML = `<h1 class="hosp">${esc(r.name)}</h1><p class="where">${where(r)}</p>` + (r.cms ? withFigure(r) : noFigure());
  const btn = el.querySelector("[data-copy]");
  if (btn) btn.addEventListener("click", () => copy(btn, r));
}
