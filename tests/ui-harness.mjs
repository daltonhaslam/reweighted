// The browser-check harness that tests/ui.mjs imports: a static server for site/ on a random port, installed
// Chrome through playwright-core, and the helpers below. Importing this file starts both; call finish() last.
//
//   await check("<name>", async () => { ... })    run one named check (skipped unless it matches `node tests/ui.mjs <filter>`)
//   const { page, log } = await open("/?h=370100", { viewport: PHONE });   // fresh context, app rendered
//   assert(cond, "message");  return "optional detail";
// Every page opened inside a check is closed after it, and must have had no page errors, no console errors
// (other than the local-only /_vercel/insights/ 404) and no request off the local origin.
// open() options: viewport, setup(page) (runs before the page loads, e.g. page.route), allowConsole (RegExps of
// console errors the check expects, e.g. an aborted mix file), wait: false (skip waiting for the app), and any
// Playwright context option (e.g. permissions).
// waitView(page, ccn|null) waits for the app to finish rendering that view after a click or Back;
// expectView(page, ccn|null, name|null) also checks the URL, the h1 and the search box for it.
// at(ccn|null) is a view's URL; goTo(page, ccn|null) shows a view through app.js's go() and waits for it.
// fitsIn(page, sel) says whether an element's content fits its box, and which SVG labels in it cross the box.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { hospitalRecords } from "../site/js/calc.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SITE, p), "utf8"));

/* ---------- the data, for expected values ---------- */
export const HOSPITALS = hospitalRecords(readJson("data/hospitals.json"));
/** Never featured anywhere: as a default, an example or in a screenshot. */
export const NEVER = /Mary Washington|Stafford|UVA Health/i;
export const LONGEST = HOSPITALS.filter((h) => !NEVER.test(h.name)).reduce((a, b) => (b.name.length > a.name.length ? b : a));
export const NAMES = new Set(HOSPITALS.map((h) => h.name));

export const DESK = { width: 1280, height: 800 };
export const PHONE = { width: 400, height: 860 };
export const NARROW = { width: 360, height: 740 };

/* ---------- static server and browser ---------- */
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(SITE, p);
  const type = TYPES[path.extname(f)];
  // a missing file gets site/404.html with status 404, as Vercel serves it
  if (!f.startsWith(SITE + path.sep) || !type || !fs.existsSync(f) || !fs.statSync(f).isFile()) {
    res.writeHead(404, { "content-type": TYPES[".html"] });
    return fs.createReadStream(path.join(SITE, "404.html")).pipe(res);
  }
  res.writeHead(200, { "content-type": type });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
export const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: "chrome" });

/* ---------- running checks ---------- */
const only = process.argv[2] ? process.argv[2].toLowerCase() : null;
let failed = 0, ran = 0, opened = [];

/** Run one named check. fn may return a detail string. Pages it opened are verified and closed after. */
export async function check(name, fn) {
  if (only && !name.toLowerCase().includes(only)) return;
  ran++;
  opened = [];
  let detail, err = null;
  try { detail = await fn(); } catch (e) { err = e; }
  for (const o of opened) {
    try { if (!err) verify(o); } catch (e) { err = e; }
    await o.ctx.close().catch(() => {});
  }
  if (err) { failed++; console.log(`FAIL  ${name} - ${String(err.message || err).split("\n")[0]}`); }
  else console.log(`PASS  ${name}${detail ? " - " + detail : ""}`);
}
export const assert = (c, msg) => { if (!c) throw new Error(msg); };

/** Close the browser and the server, print the tally and exit (non-zero on any failure). */
export async function finish() {
  await browser.close();
  server.close();
  if (only && !ran) { console.log(`No check matches "${process.argv[2]}"`); process.exit(1); }
  console.log(failed ? `\n${failed} of ${ran} check(s) FAILED` : `\nAll ${ran} checks passed`);
  process.exit(failed ? 1 : 0);
}

/** Open a page in a fresh context, recording errors and requests; waits for the app to render the URL's view. */
export async function open(url = "/", { viewport = DESK, setup, allowConsole = [], wait = true, ...ctxOpts } = {}) {
  const ctx = await browser.newContext({ viewport, ...ctxOpts });
  const page = await ctx.newPage();
  const log = { pageErrors: [], consoleErrors: [], requests: [], allowConsole };
  page.on("pageerror", (e) => log.pageErrors.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") log.consoleErrors.push({ text: m.text(), url: m.location().url || "" }); });
  page.on("request", (r) => log.requests.push(r.url()));
  opened.push({ ctx, page, log });
  if (setup) await setup(page);
  await page.goto(ORIGIN + url, { waitUntil: "load" });
  if (wait) await waitView(page, new URL(ORIGIN + url).searchParams.get("h"));
  return { page, log, ctx };
}

/** The URL of a hospital's view, or of the landing view for null or "". */
export const at = (ccn) => (ccn ? "/?h=" + ccn : "/");

/** Show a view as the app's own links do (app.js go(), a history entry), and wait until it has rendered. */
export async function goTo(page, ccn) {
  await page.evaluate((c) => import("/js/app.js").then((m) => m.go(c)), ccn);
  await waitView(page, ccn);
}

/** Wait until the app has rendered the view for ?h=ccn (null or "" for landing). */
export async function waitView(page, ccn) {
  const want = (ccn || "").trim();
  await page.waitForFunction((w) => document.documentElement.dataset.h === w, want, { timeout: 10000 });
}

/**
 * Wait for the view for ccn, then check it is the one on screen: the URL's ?h=, the h1 (the hospital's `name`,
 * or for null no hospital's name at all) and the search box (the name, or empty). `label` prefixes any failure.
 */
export async function expectView(page, ccn, name, label = "") {
  await waitView(page, ccn);
  const at = label ? label + ": " : "";
  assert(hParam(page) === ccn, `${at}URL ${page.url()}`);
  const h1 = (await text(page, "h1")).trim();
  assert(name ? h1.includes(name) : !NAMES.has(h1), `${at}h1 "${h1}"`);
  const q = await page.locator("#q").inputValue();
  assert(q === (name || ""), `${at}search box reads "${q}"`);
}

/** The local-only Vercel analytics script 404s here; nothing else is filtered (R6). */
const ownErrors = (log) => log.consoleErrors.filter((e) => !e.url.includes("/_vercel/insights/")
  && !log.allowConsole.some((re) => re.test(e.text)));
const foreign = (log) => log.requests.filter((u) => !u.startsWith(ORIGIN + "/"));
/** A page's log has no page errors, no console errors of its own and no request off the local origin. */
export function verify({ log }) {
  assert(!log.pageErrors.length, "page errors: " + log.pageErrors.join(" | "));
  assert(!ownErrors(log).length, "console errors: " + ownErrors(log).map((e) => `${e.text} (${e.url})`).join(" | "));
  assert(!foreign(log).length, "third-party requests: " + foreign(log).join(", "));
}

/** How far, in px, an SVG label's box may cross its element's edge: subpixel text metrics. The one tolerance. */
const TOL = 0.5;
/**
 * How the first `sel` fits: its content width against its box (sw <= cw when nothing spills out sideways), and
 * off, the text of every drawn SVG label inside it whose box crosses the element's left or right edge by over TOL.
 */
export const fitsIn = (page, sel) => page.locator(sel).first().evaluate((e, tol) => {
  const box = e.getBoundingClientRect();
  const off = [...e.querySelectorAll("svg text")].filter((t) => {
    const b = t.getBoundingClientRect();
    return b.width && (b.left < box.left - tol || b.right > box.right + tol);
  }).map((t) => t.textContent);
  return { sw: e.scrollWidth, cw: e.clientWidth, off };
}, TOL);

export const text = (page, sel = "body") => page.locator(sel).innerText();
export const headings = (page) => page.locator("h1, h2, h3").allInnerTexts();
export const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
export const hParam = (page) => new URL(page.url()).searchParams.get("h");
