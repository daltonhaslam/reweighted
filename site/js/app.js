// Reweighted: state and router. Loads the data, owns ?h=, history, the search and the quick picks,
// and hands each view to the page's sections.
//
// THE SECTION CONTRACT (Tasks 5-10 follow it)
// - A section module exports a render fn `(report, el)` for each element it draws: usually one, `render`; movers.js
//   exports two, render (#movers, the first-screen panel) and renderSection (#s-movers, the full section).
//   `report` is report.js's Report for the chosen hospital, or null for the landing state (no hospital chosen, or
//   an unknown ?h=). On null, draw the national state from report.js (`national`, `drgs`, and nationalMix(), which
//   has a Report's `movers` and `families`, so one code path can draw both), or a prompt to choose a hospital;
//   never a default hospital.
// - A section imports the shared modules (fmt.js, money.js, config.js, report.js, and the shared pieces in
//   parts.js), never this file and never another section. Its numbers come from report.js, not calc.js.
// - Register it in start() below, in page order, with one line, before the first paint. A first-screen panel
//   (#answer, #movers, #steps) says so; a section below the first screen does not:
//     onHospital((r) => answer.render(r, $("#answer")), { first: true });
//     onHospital((r) => timeline.render(r, $("#timeline")));
//   Every registered fn runs on every view change: first paint, a search pick, a quick pick, Back and Forward,
//   and a Try again. The first-screen fns run first; on page load the page then waits one frame, so the headline
//   paints before the sections below it are drawn, and then runs the rest.
// - render redraws its element from scratch each time and may be async; the view counts as rendered (html[data-h],
//   which the UI tests wait for) once every fn, first screen and below, has returned or settled. A throw or
//   rejection is logged and does not stop the others. A section whose output depends only on national data and
//   on which hospital is chosen (not its mix) may skip the redraw when the view key (r?.ccn ?? null) is unchanged:
//     if (unchanged(el, r)) return;      // parts.js
// - Clicks are routed here, by delegation, from what a section draws; a section adds no listener for these:
//   - choose a hospital: `<a data-go data-ccn="370100" href="?h=370100">` (a modified click still opens a tab);
//   - retry a failed mix download: `<button data-retry data-ccn="…">` (parts.noDetail draws it), which redraws
//     the same hospital without a history entry and then focuses the h2 of the section the button was in;
//   - a disclosure: `<button data-toggle aria-controls="ID" aria-expanded="false">` (see parts.disclose).
// - The h1 is the section's: the hospital's name for a report, a national heading for null. The
//   UI tests read the h1 to tell which view is on screen.
// - One-time wiring that needs the data (the paste box, the DRG table) is also called from start().
// - The unknown-CCN notice (#notfound, static in index.html), the search box value, the quick picks'
//   aria-current and document.title belong to this file; sections leave them alone.
import { $, $$, esc } from "./fmt.js";
import { disclose } from "./parts.js";
import { FEEDBACK_URL, SITE_NAME } from "./config.js";
import { load, hospital } from "./report.js";
import { wireSearch } from "./search.js";
import * as answer from "./answer.js";
import * as movers from "./movers.js";
import * as steps from "./steps.js";
import * as ladders from "./ladders.js";
import * as timeline from "./timeline.js";
import * as scatter from "./scatter.js";
import * as paste from "./paste.js";
import * as table from "./table.js";

$("#feedback").href = FEEDBACK_URL;

const firstScreen = [], below = [];   // registered render fns: the first screen's, and the sections' below it
let shown = null;     // the CMS number on screen (null: landing), so a hash-only popstate can be told from a hospital change
let seq = 0;          // counts views, so a slow mix download cannot paint over a later choice
let blank = true;     // nothing painted yet: the first view lets its headline paint before the sections below
const TITLE = document.title;

/** Register a section's render fn (see the contract above). first: it draws on the first screen. */
export function onHospital(fn, { first = false } = {}) {
  (first ? firstScreen : below).push(fn);
}

/** Resolves after the browser has had a frame to paint what is on screen now. */
const painted = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r)));

const run = (fn, r) => Promise.resolve().then(() => fn(r)).catch((err) => console.error("section render failed:", err));

const hParam = () => (new URLSearchParams(location.search).get("h") || "").trim();

/** This page's URL for a hospital, or the landing page for null; other query parameters are kept. */
function href(ccn) {
  const u = new URL(location.href);
  if (ccn) u.searchParams.set("h", ccn); else u.searchParams.delete("h");
  u.hash = "";
  return u.pathname + u.search;
}

/** Show a hospital (CMS number) or, for null, the landing view. push: add a history entry. */
export function go(ccn, { push = true } = {}) {
  ccn = ccn ? String(ccn).trim() : "";
  if (push) {
    const url = href(ccn);
    if (url !== location.pathname + location.search) history.pushState(null, "", url);
    scrollTo({ top: 0 });
  }
  return show(ccn);
}

async function show(ccn) {
  const my = ++seq;
  shown = ccn || null;
  delete document.documentElement.dataset.h;   // not rendered until this view is: a same-view retry can be waited on
  const q = $("#q"), typed = q.value;
  const r = ccn ? await hospital(ccn) : null;
  if (my !== seq) return;              // a later choice has taken over
  notFound(ccn && !r ? ccn : null);
  if (document.activeElement !== q || q.value === typed) q.value = r ? r.name : "";   // never over what the reader is typing
  // the pick for this view is current; beside the not-found notice, none is
  const cur = r ? r.ccn : ccn ? null : "";
  $$("[data-pick]").forEach((a) => a.setAttribute("aria-current", String((a.dataset.ccn || "") === cur)));
  document.title = r ? `${r.name}: ${SITE_NAME}` : TITLE;
  await Promise.all(firstScreen.map((fn) => run(fn, r)));
  if (my !== seq) return;
  if (blank) {
    // on page load the headline paints first, before the sections below it (the 3,075 dots among them) are drawn;
    // a later view keeps the last one on screen meanwhile, and its sections below are a few milliseconds of work
    blank = false;
    await painted();
    if (my !== seq) return;
  }
  await Promise.all(below.map((fn) => run(fn, r)));
  if (my !== seq) return;
  document.documentElement.dataset.h = ccn;   // rendered: the UI tests wait on this
}

/** The "No hospital with CMS number …" line above the landing view (#notfound); null hides it. */
function notFound(ccn) {
  const p = $("#notfound");
  p.hidden = !ccn;
  // the value is the reader's URL: shown as text, and cut short so a long one cannot stretch the page
  if (ccn) p.textContent = `No hospital with CMS number ${ccn.length > 12 ? ccn.slice(0, 12) + "…" : ccn}. Check the six digits, or search by name above.`;
}

function start() {
  wireSearch($("#q"), $("#ql"), (ccn) => go(ccn));
  // Sections, in page order (Tasks 5-10 add one line each).
  onHospital((r) => answer.render(r, $("#answer")), { first: true });
  onHospital((r) => movers.render(r, $("#movers")), { first: true });
  onHospital((r) => steps.render(r, $("#steps")), { first: true });
  onHospital((r) => ladders.render(r, $("#s-ladders")));
  onHospital((r) => movers.renderSection(r, $("#s-movers")));
  onHospital((r) => timeline.render(r, $("#timeline")));
  onHospital((r) => scatter.render(r, $("#country")));
  paste.wire();   // not a hospital section: what the reader pasted stays through every pick
  table.wire();   // national data only: built once, never redrawn on a pick

  // every click a section's markup asks for (see the contract above)
  document.addEventListener("click", (e) => {
    const t = e.target.closest("a[data-pick], a[data-go], button[data-retry][data-ccn], button[aria-controls][data-toggle]");
    if (!t) return;
    if (t.matches("[data-toggle]")) return disclose(t);
    if (t.matches("[data-retry]")) { retry(t); return; }
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(t.dataset.ccn || null);
  });
  addEventListener("popstate", () => { if ((hParam() || null) !== shown) show(hParam()); });   // "#main" and "#s-ladders" fire popstate too
  return show(hParam()).then(land)
    .then(() => document.fonts.ready).then(land);   // again once the fonts have settled the layout
}

/**
 * Try again: redraw the same hospital, refetching its mix, then put focus on the heading of the panel the button
 * was in (the button itself is gone with the redraw), unless the reader has moved focus or on to another view
 * meanwhile (go() resolves for a superseded view too).
 */
function retry(btn) {
  btn.disabled = true;
  const panel = btn.closest("section");
  const done = go(btn.dataset.ccn, { push: false }), my = seq;   // show() has counted this view by now
  done.then(() => {
    const h = panel && panel.querySelector("h2");
    if (my !== seq || !h || (document.activeElement && document.activeElement !== document.body)) return;
    h.tabIndex = -1;
    h.focus();
  }).catch((err) => console.error("retry failed:", err));
}

/**
 * A shared link to a section (?h=220071#country) lands on it. The browser jumps to the anchor while the sections
 * above it are still empty, and filling them pushes it down, so once the first view is drawn the page scrolls to
 * it. A reader who has scrolled since the page loaded is left where they are.
 */
let landedAt = null;   // where the last landing left the page
let readerMoved = false;
for (const ev of ["wheel", "touchmove", "keydown"]) addEventListener(ev, () => { readerMoved = true; }, { once: true, passive: true });
function land() {
  if (readerMoved || (landedAt !== null && Math.abs(scrollY - landedAt) > 4)) return;
  let id = "";
  try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
  const el = id && document.getElementById(id);
  if (el) { el.scrollIntoView({ block: "start" }); landedAt = scrollY; }   // instant: no smooth scroll on arrival
}

load().then(start, (err) => {
  console.error("data load failed:", err);
  $("#answer").innerHTML = `<h1 class="hosp">${esc(SITE_NAME)}</h1><p class="note">The data did not load. Reload the page to try again.</p>`;
});
