// Dollars at stake and the base-payment caption, shared by report.js (cms.dollars and the national totals), the
// headline (answer.js) and the country side panel (scatter.js). No DOM: the tests import this file.
import { round4, printedRate, cents, usd, usd0, fix, num2, money, MINUS } from "./fmt.js";

/** Below this, a dollar figure reads "under $50" rather than a number. */
export const FLOOR = 50;

/**
 * What every dollar figure is, in one sentence: the headline's arithmetic and the national totals print it, and
 * the Sources paragraph in index.html uses the same terms in its longer form.
 */
export const BASIS = "Base payment before IME, DSH, outliers and other add-ons, net of CMS's budget-neutrality cut: an estimate, not a payment forecast.";

/** Why a hospital's real payment can differ from its dollar figure, by the pay codes build.py writes (h.pay). */
export const PAY_NOTE = {
  md: "Maryland hospitals are not paid under the IPPS (CMS's AHEAD model sets their payment), so there is no IPPS dollar figure, and Maryland is left out of the national totals.",
  sch: "As a sole community hospital, it is paid the higher of the federal rate and its own hospital-specific rate, so its real change can differ.",
  mdh: "As a Medicare-dependent hospital, it can be paid partly on its own hospital-specific rate, so its real change can differ.",
  reduced: "CMS's impact file flags it for a reduced FY2027 update (quality reporting or EHR use); it is priced at the full update, so the figure is about 1 to 3 percent too large either way.",
};

/** The notes that apply to a hospital, in PAY_NOTE's words. */
export const payNotes = (pay) => (pay || []).map((k) => PAY_NOTE[k]);

/** Said in the dollar arithmetic when the dollars and the percent point opposite ways. */
export const OPPOSITE = "The dollars follow CMS's transfer-adjusted cases, which is how CMS pays transfers, and its budget-neutrality cut, so here they do not move the way the percent above does.";

/** Why a hospital without dollars has none: Maryland's reason, or no rate in CMS's file. Shared by the headline, steps and ladders. */
export const noRateWhy = (r) => (r.pay && r.pay.includes("md") ? "Maryland hospitals are not paid under the IPPS" : "CMS lists no base rate for this hospital");

/**
 * The total as the arithmetic line ends: "$0", "under $50", or "about −$550" at two significant figures
 * (usd). The tests import this, so the page and the checks round the same way.
 */
export const totalSay = (amount) => amount === 0 ? "$0" : Math.abs(amount) < FLOOR ? `under $${FLOOR}`
  : `about ${amount < 0 ? MINUS : ""}${usd(amount)}`;

/** One table's base payment from the printed factors: transfer-adjusted CMI (4 decimals) x cases (2) x rate (cents). */
const side = (cmi, cases, rate) => round4(cmi) * cents(cases) * printedRate(rate);

/**
 * Dollars at stake, the one product behind every dollar figure (report.js's cms.dollars and national totals, and
 * dollarCaption below): the FY2025 claims priced as CMS pays them, on transfer-adjusted cases and CMI, under the
 * FY2027 table at the FY2027 rate, less the same claims under the FY2026 table at the rate without CMS's MS-DRG
 * budget-neutrality factors (rate0). `h` carries ta43, ta44, cas43, cas44, rate and rate0; null when any is missing.
 */
export const stake = (h) => [h.ta43, h.ta44, h.cas43, h.cas44, h.rate, h.rate0].every((v) => v)
  ? side(h.ta44, h.cas44, h.rate) - side(h.ta43, h.cas43, h.rate0) : null;

/**
 * The dollar line, from the printed factors so the caption reproduces the total (stake). `tail` (e.g. "a year")
 * sits inside the line: `head` starts a sentence ("About $X a year more"); `say` is the same words mid-sentence
 * ("about $X a year more"). `math` is the arithmetic as it prints (HTML); `basis` is BASIS, what the figure leaves out.
 */
export function dollarCaption(h, tail = "") {
  const amount = stake(h), t = tail ? " " + tail : "";
  const say = Math.abs(amount) < FLOOR ? `under $${FLOOR}${t} either way` : `about ${usd(amount)}${t} ${amount < 0 ? "less" : "more"}`;
  const head = say.charAt(0).toUpperCase() + say.slice(1);
  const line = (cmi, cases, rate) => `${fix(round4(cmi), 4)} × ${num2(cents(cases))} transfer-adjusted cases × ${money(printedRate(rate))} = ${usd0(side(cmi, cases, rate))}`;
  const math = `FY2027 table: ${line(h.ta44, h.cas44, h.rate)}.<br>FY2026 table, at the rate before CMS's budget-neutrality cut: `
    + `${line(h.ta43, h.cas43, h.rate0)}.<br>Difference: <span class="nw">${totalSay(amount)}</span>`;
  return { amount, head, say, math, basis: BASIS };
}
