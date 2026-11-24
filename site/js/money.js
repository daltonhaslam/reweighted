// Dollars at stake and the base-payment caption, shared by report.js (cms.dollars and the national totals), the
// headline (answer.js) and the country side panel (scatter.js). No DOM: the tests import this file.
import { round4, printedRate, usd, idxPts, int, money, MINUS } from "./fmt.js";
import { dollars } from "./calc.js";

/** Below this, a dollar figure reads "under $50" rather than a number. */
export const FLOOR = 50;

/**
 * What every dollar figure is, in one sentence: the headline's arithmetic and the national totals print it, and
 * the Sources paragraph in index.html uses the same terms in its longer form.
 */
export const BASIS = "Base payment before IME, DSH, outliers and other add-ons: an estimate, not a payment forecast.";

/**
 * The total as the arithmetic line ends: "$0", "under $50", or "about −$550" at two significant figures
 * (usd). The tests import this, so the page and the checks round the same way.
 */
export const totalSay = (amount) => amount === 0 ? "$0" : Math.abs(amount) < FLOOR ? `under $${FLOOR}`
  : `about ${amount < 0 ? MINUS : ""}${usd(amount)}`;

/**
 * Dollars at stake from the printed factors: index points (4 decimals) x cases x rate (to the cent). The one
 * product behind every dollar figure: report.js's cms.dollars and national totals, and dollarCaption below.
 */
export const stake = (points, cases, rate) => dollars(round4(points), cases, printedRate(rate));

/**
 * The dollar line, from the printed factors so the caption reproduces the total: index points x cases x rate,
 * each as printed, and the product rounded by one rule (stake). `tail` (e.g. "a year") sits inside the line:
 * `head` starts a sentence ("About $X a year more"); `say` is the same words mid-sentence ("about $X a year
 * more"). `math` is the arithmetic as it prints (HTML); `basis` is BASIS, what the figure leaves out.
 */
export function dollarCaption(points, cases, rate, tail = "") {
  const p = round4(points), r = printedRate(rate), amount = stake(points, cases, rate);
  const t = tail ? " " + tail : "";
  const say = Math.abs(amount) < FLOOR ? `under $${FLOOR}${t} either way` : `about ${usd(amount)}${t} ${amount < 0 ? "less" : "more"}`;
  const head = say.charAt(0).toUpperCase() + say.slice(1);
  const math = `${idxPts(p)} × ${int(cases)} ${cases === 1 ? "case" : "cases"} × ${money(r)} = <span class="nw">${totalSay(amount)}</span>`;
  return { p, cases, r, amount, head, say, math, basis: BASIS };
}
