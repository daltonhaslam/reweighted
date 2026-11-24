// Every MS-DRG, both tables (#s-drgs): each DRG's FY2026 and FY2027 weight and GMLOS, the change between the
// weights in the one colored column (the gutter, in the October pale blue) and its national cases, searchable by
// number or words. Opening a row shows its severity family's ladder (parts.ladder). Ported from r2.js drgTable().
// Not a hospital section: it depends on national data only, so wire() runs once from app.js start() and a hospital
// pick never redraws it. A row opens with the contract's disclosure (button[data-toggle][aria-controls], routed by
// app.js); this file adds the row's detail row the first time it opens, so the ladders are drawn only when asked for.
// A new search keeps an open row open while the results still show it.
import { $, esc, int, fix, pct, pts, estNote, estSides, est } from "./fmt.js";
import { drgList, families, drgs } from "./report.js";
import { ladder } from "./parts.js";

/** Rows drawn before "Show all". */
const FIRST = 50;
const COLS = 8;

/**
 * A DRG's row. Its button controls the detail row (id dd-CODE), which is added under it when it first opens.
 * open: the row was open before this redraw, so it is drawn open, its detail row with it.
 */
function row(d, open, fams) {
  const [e26, e27] = estSides(d.est), id = "dd-" + d.code;
  return `<tr class="r" data-c="${d.code}"><td class="l"><button type="button" class="rowbtn" data-toggle aria-controls="${id}" aria-expanded="${open}">${d.code}</button></td>
    <td class="l t">${esc(d.title)}</td><td>${est(e26, fix(d.w26, 4))}</td><td>${est(e26, fix(d.g26, 1))}</td>
    <td class="gut">${d.wPct === null ? "n/a" : est(d.est, pct(d.wPct))}</td>
    <td>${est(e27, fix(d.w27, 4))}</td><td>${est(e27, fix(d.g27, 1))}</td><td>${int(d.n44 ?? d.n43 ?? 0)}</td></tr>` +
    (open ? detailRow(d, fams, false) : "");
}

const detailRow = (d, fams, hidden) => `<tr class="det" id="dd-${d.code}"${hidden ? " hidden" : ""}>${detail(d, fams)}</tr>`;

/** A detail row's cells: the family's ladder and its steps, or a plain line; the gutter runs through it. */
function detail(d, fams) {
  const fa = d.fam ? fams.get(d.fam) : null, note = d.est ? `<p>${esc(estNote(drgs[d.code]))}</p>` : "";
  if (!fa) return `<td colspan="4" class="l det-l"><p>No severity split: this DRG is not part of an MCC or CC family.</p></td><td class="gut"></td><td colspan="3" class="l det-r">${note}</td>`;
  const steps = fa.steps.map((st) => `<p>${esc(st.name)}, DRG ${st.upper} over ${st.lower}: ${fix(st.w26, 4)} to ${fix(st.w27, 4)} (${pts(st.change)})</p>`).join("");
  return `<td colspan="4" class="l det-l">${ladder(fa)}</td><td class="gut"></td><td colspan="3" class="l det-r">${steps}${note}</td>`;
}

/**
 * Rows whose number starts with the query (or is it, zero-padded), then rows whose title contains it: "96" finds
 * DRG 096 and the 960s, then the ">96 hours" titles. A mix such as "871 sepsis" matches titles only.
 */
function match(all, q) {
  if (!q) return all;
  const inTitle = (d) => d.title.toLowerCase().includes(q);
  if (!/^\d+$/.test(q)) return all.filter(inTitle);
  const isCode = (d) => d.code.startsWith(q) || d.code === q.padStart(3, "0");
  return all.filter(isCode).concat(all.filter((d) => !isCode(d) && inTitle(d)));
}

/** Wire the table once, after report.js has loaded (see the contract in app.js). */
export function wire() {
  const all = [...drgList()].sort((a, b) => a.code.localeCompare(b.code));   // a copy: drgList's rows are shared
  const byCode = new Map(all.map((d) => [d.code, d]));
  const fams = new Map(families().map((f) => [f.fam, f]));
  const box = $("#dq"), table = $("#dt"), count = $("#dn"), more = $("#dmore");
  let limit = FIRST, timer = 0;
  /** The DRGs whose rows are open. A redraw keeps a row open while it is still drawn; a row it drops closes. */
  let open = new Set();

  const draw = () => {
    const q = box.value.trim().toLowerCase(), rows = match(all, q), shown = rows.slice(0, limit);
    open = new Set(shown.filter((d) => open.has(d.code)).map((d) => d.code));
    table.tBodies[0].innerHTML = shown.map((d) => row(d, open.has(d.code), fams)).join("") || `<tr><td colspan="${COLS}" class="l">No DRG matches.</td></tr>`;
    count.textContent = `${int(rows.length)} of ${int(all.length)} DRGs`;
    more.innerHTML = rows.length > limit ? `First ${limit} shown. <button type="button" class="linkbtn" id="dall">Show all ${int(rows.length)}</button>` : "";
    table.dataset.q = q;   // drawn for this query: the UI tests wait on it
  };

  // typing redraws once the reader pauses, so the count (a polite live region) is announced once. A new search
  // starts at the top of the table's own scroll, where its best matches are; the sideways scroll is kept, since
  // the columns do not change.
  const wrap = table.closest(".table-wrap");
  box.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => { limit = FIRST; draw(); wrap.scrollTop = 0; }, 120); });
  more.addEventListener("click", (e) => {
    if (!e.target.closest("#dall")) return;
    clearTimeout(timer);   // a pending search redraw would put the limit back
    limit = Infinity;
    draw();
    table.querySelectorAll(".rowbtn")[FIRST]?.focus();   // the button is gone: carry focus to the first new row
  });
  table.addEventListener("click", (e) => {
    const tr = e.target.closest("tr.r");
    if (!tr) return;
    const btn = tr.querySelector(".rowbtn");
    // a click anywhere on the row opens it: pass it to the button, which app.js routes (parts.disclose)
    if (!e.target.closest(".rowbtn")) { btn.click(); return; }
    // the first open adds the detail row, hidden, before the click reaches app.js, which shows it
    const det = document.getElementById(btn.getAttribute("aria-controls")), code = tr.dataset.c;
    if (!det || det.hidden) open.add(code); else open.delete(code);   // what app.js is about to do
    if (!det) tr.insertAdjacentHTML("afterend", detailRow(byCode.get(code), fams, true));
  });
  draw();
}
