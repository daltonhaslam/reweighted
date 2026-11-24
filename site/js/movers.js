// Which DRGs moved the case mix index: the first-screen panel (#movers, with how well the public file matches
// CMS's figure and a warning when it points the other way) and the full section (#s-movers). Ported from r2.js
// meeting() / meetingNational() / movers(). Rows come from CMS's public file, so a hospital can have none.
// The landing state draws report.js's nationalMix(), which has a Report's `movers`, through the same tables.
import { esc, int, cmi, pct, pts } from "./fmt.js";
import { national, nationalMix } from "./report.js";
import { noDetail, warnBox, peak, bar, moverColumns, weights, PUB_FILE, PUB_FLOOR } from "./parts.js";

/* ---------- the first-screen panel ---------- */

/** Printed counts longer than this ("9,999") get the wide count column. */
const SHORT_N = 5;

/** The top n movers each way, as two compact tables. `unit` heads the first table's count column. */
function pair(movers, n, unit) {
  const down = movers.down.slice(0, n), up = movers.up.slice(0, n), max = peak(down, up);
  // the count column fits the longest printed count: national counts run to six figures
  const wide = down.concat(up).some((r) => int(r.n).length > SHORT_N);
  const tb = (rows) => rows.length ? `<table class="mvt"${wide ? ' style="--n-w:66px"' : ""}><tbody>${rows.map((r) => `<tr title="${r.code} ${esc(r.title)}: weight ${weights(r)}">
      <td class="c">${r.code}</td><td class="t">${esc(r.title)}</td><td class="n">${int(r.n)}</td>
      ${bar(r, max)}<td class="d chg">${pts(r.dCmi)}</td></tr>`).join("")}</tbody></table>`
    : `<p class="note">None in this mix.</p>`;
  return `<div class="mv2"><div><h3><span>Pulled the CMI down</span><span>${unit}, CMI points</span></h3>${tb(down)}</div><div><h3><span>Pushed it up</span></h3>${tb(up)}</div></div>`;
}

function panel(r) {
  if (!r) {
    const nm = nationalMix();
    return `<div class="ph"><h2>DRGs that moved the national CMI</h2><span class="grade">${int(nm.cases)} FY2025 claims</span></div>
    ${pair(nm.movers, 5, "National cases")}
    <p class="note">Large volume and a large weight change both push a DRG up this list.</p>`;
  }
  const none = noDetail(r, "This hospital's DRG detail did not load.", true);
  if (none) return `<h2>DRGs that moved it</h2>${none}`;
  const c = r.cms, g = r.grade, p = r.pub, opp = !!g?.opposite;
  // with no CMS figure to grade it against, the public-file percent shows how much of the hospital it covers instead
  const shows = `${int(r.publicShows)} of ${int(r.publicTotal)} discharges`;
  return `<div class="ph"><h2>DRGs that moved it</h2><span class="grade">Public file ${pct(p.pct)}${c ? ` vs CMS ${pct(c.pct)}: <b>${g.word} match</b>` : ` from <b>${shows}</b>; no CMS figure`}</span></div>
    ${opp ? warnBox(r, true) : ""}
    ${pair(r.movers, opp ? 4 : 5, "Cases here")}
    <p class="note">From ${PUB_FILE}, ${PUB_FLOOR} only${c ? ` (${shows} here)` : ""}. It can disagree with CMS.</p>`;
}

/** Section render for #movers (see the contract in app.js). */
export function render(r, el) {
  el.innerHTML = panel(r);
}

/* ---------- the full section ---------- */

const ROWS = 8;

/** Section render for #s-movers (see the contract in app.js). */
export function renderSection(r, el) {
  let head, body;
  if (!r) {
    const nm = nationalMix();
    head = `<h2 id="mov-h">Which DRGs moved the national case mix index</h2><p class="dek">All ${int(nm.cases)} FY2025 claims in CMS's national counts, priced under both tables. The national index barely moves (${cmi(national.cmi26)} to ${cmi(national.cmi27)}), but these DRGs move it most in each direction. Choose a hospital for its own list.</p>`;
    body = moverColumns(nm.movers, "National cases", ROWS, "nat");
  } else if (!r.pub) {
    head = `<h2 id="mov-h">Which DRGs moved it</h2>`;
    body = noDetail(r, `${esc(r.name)}'s DRG detail did not load.`);
  } else {
    const g = r.grade;
    head = `<h2 id="mov-h">Which DRGs moved it</h2><p class="dek">From ${PUB_FILE}, which shows ${int(r.publicShows)} of ${esc(r.name)}'s ${int(r.publicTotal)} Medicare discharges (${PUB_FLOOR}). Priced on those, the case mix index moves ${pct(r.pub.pct)}${g ? `, against CMS's ${pct(r.cms.pct)} on all its FY2025 Medicare claims. How well this list explains CMS's figure: <b>${g.word}</b>.` : ". CMS published no figure for this hospital, so this is the public file alone, not CMS's number."}</p>`;
    body = (g?.opposite ? warnBox(r, false) : "") + moverColumns(r.movers, "Cases", ROWS) +
      `<p class="quiet">CMI points are each DRG's share of the change, given its cases: its case count times its weight change, over all the cases shown.</p>`;
  }
  el.innerHTML = `<div class="sect-h">${head}</div>${body}`;
}
