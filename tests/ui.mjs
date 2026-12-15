// End-to-end browser checks. Run: node tests/ui.mjs [name filter]
// The harness (server, browser, check/open/waitView/expectView/verify) is tests/ui-harness.mjs; read its header.
//
// Adding a check (Tasks 6-10): append `await check("<name>", async () => { ... })` in the CHECKS block.
//   const { page, log } = await open("/?h=370100", { viewport: PHONE });   // fresh context, app rendered
//   assert(cond, "message");  return "optional detail";
import {
  HOSPITALS, NEVER, LONGEST, NAMES, DESK, PHONE, NARROW, ORIGIN,
  check, assert, finish, open, waitView, expectView, verify, text, headings, fits, hParam, at, goTo, fitsIn,
} from "./ui-harness.mjs";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { drgTitle, EST_KEY } from "../site/js/fmt.js";
import { BASIS } from "../site/js/money.js";
import { SAMPLE } from "../site/js/paste.js";
import { FEEDBACK_URL, SITE_URL } from "../site/js/config.js";

const CHOCTAW = "Choctaw Memorial Hospital", MGH = "Massachusetts General Hospital";

/* ================================ CHECKS ================================ */

for (const vp of [DESK, PHONE]) {
  await check(`Landing ${vp.width}x${vp.height}: search above the fold, no hospital chosen`, async () => {
    const { page } = await open("/", { viewport: vp });
    const box = await page.locator("#q").boundingBox();
    assert(box && await page.locator("#q").isVisible(), "search input not visible");
    assert(box.y + box.height <= vp.height, `search input bottom ${Math.round(box.y + box.height)} is below the fold`);
    assert(hParam(page) === null, "landing URL has ?h=");
    assert(await page.locator("h1").count() === 1, "landing needs exactly one h1");
    const hs = await headings(page);
    const named = hs.filter((t) => NAMES.has(t.trim()));
    assert(!named.length, "hospital name as a headline: " + named.join(", "));
    const all = await page.evaluate(() => document.body.textContent + " " + document.title);
    const never = all.match(NEVER);
    assert(!never, "page names a hospital that is never featured: " + (never && never[0]));
    assert(await fits(page), "page overflows horizontally");
    return `h1 "${(await text(page, "h1")).trim()}"`;
  });
}

await check("Search and pick: \"choctaw m\" + Enter, then Back and Forward", async () => {
  const { page } = await open("/");
  await page.locator("#q").click();
  await page.keyboard.type("choctaw m");
  await page.locator("#ql [role=option][data-ccn]").first().waitFor();
  assert(await page.locator("#q").getAttribute("aria-expanded") === "true", "combobox not expanded");
  const active = await page.locator("#q").getAttribute("aria-activedescendant");
  assert(active && await page.locator("#" + active).getAttribute("aria-selected") === "true", "no active option");
  await page.keyboard.press("Enter");
  await expectView(page, "370100", CHOCTAW, "pick");
  assert(await page.locator("#ql").isHidden(), "listbox still open after the pick");
  await page.goBack(); await expectView(page, null, null, "back");
  await page.goForward(); await expectView(page, "370100", CHOCTAW, "forward");
  return "370100, landing, 370100";
});

await check("Same-page hash links keep the view: an open \"how\" stays open, the headline stays", async () => {
  const { page } = await open("/?h=370100");
  await page.locator('button[data-toggle][aria-controls="a-arith"]').click();
  assert(await page.locator("#a-arith").isVisible(), "how did not open");
  const h1 = await text(page, "h1");
  // popstate fires before hashchange: one task after hashchange, any redraw the link set off has begun
  await page.evaluate(() => { window.__hashed = new Promise((r) => addEventListener("hashchange", () => setTimeout(r), { once: true })); });
  await page.locator('a[href="#s-ladders"]').first().click();
  await page.waitForFunction(() => location.hash === "#s-ladders");
  await page.evaluate(() => window.__hashed);
  assert(await page.locator("#a-arith").isVisible(), "the hash link closed the how disclosure");
  assert(await text(page, "h1") === h1, "h1 changed");
  assert(await page.evaluate(() => document.documentElement.dataset.h) === "370100", "data-h dropped");
  return "disclosure open after #s-ladders";
});

await check("Search keyboard: Down/Up move the option, Escape closes", async () => {
  const { page } = await open("/");
  await page.locator("#q").fill("medical center");
  await page.locator("#ql [data-ccn]").nth(2).waitFor();
  const act = () => page.locator("#q").getAttribute("aria-activedescendant");
  const a0 = await act();
  await page.keyboard.press("ArrowDown");
  const a1 = await act();
  assert(a1 !== a0, "ArrowDown did not move the active option");
  await page.keyboard.press("ArrowUp");
  assert(await act() === a0, "ArrowUp did not move back");
  await page.keyboard.press("Escape");
  assert(await page.locator("#ql").isHidden(), "Escape did not close the listbox");
  assert(await page.locator("#q").getAttribute("aria-expanded") === "false", "aria-expanded still true after Escape");
  await page.locator("#q").fill("zzzzqqq");
  assert((await text(page, "#ql")).includes("No match"), "no-match message missing");
  return `${a0} -> ${a1} -> ${a0}`;
});

await check("Back and Forward after two picks restore each view", async () => {
  const { page } = await open("/");
  await page.locator('[data-pick][data-ccn="370100"]').click(); await expectView(page, "370100", CHOCTAW, "pick 1");
  await page.locator('[data-pick][data-ccn="220071"]').click(); await expectView(page, "220071", MGH, "pick 2");
  assert(await page.locator('[data-pick][data-ccn="220071"]').getAttribute("aria-current") === "true", "MGH pick not marked current");
  const steps = [["back", "370100", CHOCTAW], ["back", null, null], ["forward", "370100", CHOCTAW], ["forward", "220071", MGH]];
  for (const [dir, ccn, name] of steps) {
    await (dir === "back" ? page.goBack() : page.goForward());
    await expectView(page, ccn, name, dir);
  }
  return "370100, 220071, back x2, forward x2";
});

await check("Unknown hospital: ?h=999999 says so above the landing view", async () => {
  const { page } = await open("/?h=999999");
  const nf = page.locator(".notfound");
  assert(await nf.isVisible(), "no not-found message");
  assert((await nf.innerText()).includes("No hospital with CMS number 999999"), "message text: " + await nf.innerText());
  const [a, b] = [await nf.boundingBox(), await page.locator("#answer").boundingBox()];
  assert(a.y + a.height <= b.y, "message is not above the landing view");
  assert(!NAMES.has((await text(page, "h1")).trim()), "unknown CCN shows a hospital headline");
  const current = await page.locator('[data-pick][aria-current="true"]').allInnerTexts();
  assert(!current.length, "a quick pick is current beside the not-found notice: " + current.join(", "));
  await page.locator('[data-pick][data-ccn="370100"]').click(); await waitView(page, "370100");
  assert(await nf.isHidden(), "message stays after picking a hospital");
  return "shown, then cleared on pick";
});

await check("Search box: text typed while a pick loads is kept, not overwritten by the picked name", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const { page } = await open("/", { setup: (p) => p.route("**/data/mix/37.json", async (r) => { await held; await r.continue(); }) });
  await page.locator('[data-pick][data-ccn="370100"]').click();
  await page.locator("#q").click();
  await page.keyboard.type("mass gen");
  release();
  await waitView(page, "370100");
  const q = await page.locator("#q").inputValue();
  assert(q === "mass gen", `search box reads "${q}"`);
  return "kept";
});

for (const [url, id] of [["/?h=220071#country", "country"], ["/?h=370100#s-ladders", "s-ladders"]]) {
  await check(`Deep link ${url} at 400x860 lands on the section once it is drawn`, async () => {
    const { page } = await open(url, { viewport: PHONE });
    await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r)))));
    const top = await page.locator("#" + id).evaluate((e) => e.getBoundingClientRect().top);
    assert(Math.abs(top) <= 40, `#${id} top at ${Math.round(top)} px`);
    return `#${id} at ${Math.round(top)} px`;
  });
}

await check("Deep link: a reader who scrolls before the sections are drawn is not moved", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const { page } = await open("/?h=220071#country", { viewport: PHONE, wait: false,
    setup: (p) => p.route("**/data/mix/22.json", async (r) => { await held; await r.continue(); }) });
  await page.waitForFunction(() => document.querySelector("#q") && document.readyState === "complete");
  await page.mouse.move(200, 400);
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(100);
  const before = await page.evaluate(() => scrollY);
  release();
  await waitView(page, "220071");
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r)))));
  const top = await page.locator("#country").evaluate((e) => e.getBoundingClientRect().top);
  assert(Math.abs(top) > 40, `the page jumped to #country (top ${Math.round(top)} px) after the reader scrolled from ${Math.round(before)}`);
  return `left at scrollY ${Math.round(await page.evaluate(() => scrollY))}`;
});

await check("Hostile ?h= and search text are escaped", async () => {
  const evil = '<img src=x id=pwn onerror="window.pwned=1">';
  const { page } = await open("/?h=" + encodeURIComponent(evil));
  assert(await page.locator("#pwn").count() === 0, "markup from ?h= was inserted");
  assert((await text(page, ".notfound")).includes("<img"), "the hostile value is not shown as text");
  await page.locator("#q").fill(evil);
  assert(await page.locator("#pwn").count() === 0, "markup from the search box was inserted");
  assert(!(await page.evaluate(() => window.pwned)), "script ran");
  return "shown as text";
});

await check(`Narrow phone 360x740: longest name (${LONGEST.ccn}, ${LONGEST.name.length} chars) does not overflow`, async () => {
  const { page } = await open(at(LONGEST.ccn), { viewport: NARROW });
  assert((await text(page, "h1")).includes(LONGEST.name), "h1 is not " + LONGEST.name);
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert(sw <= iw, `scrollWidth ${sw} > innerWidth ${iw}`);
  return `scrollWidth ${sw} <= ${iw}`;
});

await check("No third-party requests and no console errors, landing and hospital", async () => {
  const { page, log } = await open("/");
  await page.locator('[data-pick][data-ccn="220071"]').click(); await waitView(page, "220071");
  verify({ log });
  assert(log.requests.some((u) => u.includes("/data/mix/22.json")), "the hospital's mix file was never requested");
  return `${log.requests.length} requests, all on ${ORIGIN}`;
});

await check("Feedback link comes from config.js; titles follow the view", async () => {
  const { page } = await open("/?h=370100");
  assert(await page.locator("#feedback").getAttribute("href") === FEEDBACK_URL, "#feedback href is not FEEDBACK_URL");
  assert((await page.title()).startsWith("Choctaw Memorial Hospital"), "title: " + await page.title());
  return "ok";
});

/* ---------- Task 5: the meeting first screen ---------- */

const MEET = { width: 1280, height: 720 };
const PANELS = ["#answer", "#movers", "#steps"];
/** Bottom edge of an element, in page pixels. */
const bottom = async (page, sel) => { const b = await page.locator(sel).first().boundingBox(); return b ? b.y + b.height : Infinity; };
/** No "NaN", "undefined" or empty panel anywhere on the page. */
async function noJunk(page) {
  const all = await text(page);
  const junk = all.match(/\bNaN\b|\bundefined\b|\$-|Infinity/);
  assert(!junk, `page shows "${junk && junk[0]}"`);
  for (const s of [...PANELS, "#s-movers", "#s-ladders"]) assert((await text(page, s)).trim().length > 20, s + " is empty");
}
/** Each panel ends at least MARGIN px above the fold h, with no content wider than its panel. */
const MARGIN = 8;
async function firstScreen(page, h) {
  const out = [];
  for (const s of PANELS) {
    const b = await bottom(page, s);
    assert(b <= h - MARGIN, `${s} bottom ${Math.round(b)} is less than ${MARGIN}px above ${h}`);
    const { sw, cw } = await fitsIn(page, s);
    assert(sw <= cw + 1, `${s} content is ${sw}px wide in a ${cw}px panel`);   // 1 px: a table's rounded width
    out.push(Math.round(b));
  }
  return out;
}

await check("Choctaw first screen 1280x720: headline, movers and steps all fit", async () => {
  const { page } = await open("/?h=370100", { viewport: MEET });
  const bottoms = await firstScreen(page, MEET.height);
  const a = await text(page, "#answer");
  for (const s of ["−1.11%", "0.9630", "0.9523", "1.0112", "about $12,000"]) assert(a.includes(s), `#answer lacks "${s}"`);
  assert(/grouper changes/.test(a), "#answer does not say CMS's figure includes grouper changes");
  // the last row's value column is the billed change, labeled so; the reset sits on its own line under it
  const billed = await page.locator("#answer .row", { hasText: "Billed CMI" }).evaluate((r) =>
    ({ k: r.querySelector(".k").innerText.trim(), v: r.querySelector(".v").innerText.trim(), x: r.querySelector(".x").innerText.trim() }));
  assert(billed.k === "Billed CMI change, 2024 to 2025" && billed.v === "+0.0073", "billed row: " + JSON.stringify(billed));
  assert(billed.x === "0.9595 to 0.9668. Compare this reset: −0.0107", "billed row's second line: " + billed.x);
  assert((await text(page, "#steps")).includes("$2,343"), "#steps lacks $2,343");
  assert(await page.locator("#movers table").count() >= 1, "#movers has no DRG rows");
  assert((await text(page, "#s-movers h2")).includes("Which DRGs moved it"), "#s-movers heading");
  assert(await page.locator("#s-movers table").count() >= 1, "#s-movers has no table");
  await page.locator("#answer [aria-controls]").first().click();
  assert((await text(page, "#answer")).includes("0.9520 × 146.58 transfer-adjusted cases × $6,881.35"), "the dollar arithmetic does not open");
  assert((await text(page, "#a-arith")).includes(BASIS), "the dollar arithmetic does not say what the figure leaves out");
  await noJunk(page);
  return "bottoms " + bottoms.join(", ");
});

await check("Maryland 210002: CMS's percent, no IPPS dollars, the reason one click away", async () => {
  const { page } = await open("/?h=210002", { viewport: MEET });
  const a = await text(page, "#answer");
  assert(a.includes("not paid under the IPPS") && !/about \$/.test(a), "#answer: " + a);
  await page.locator("#answer [aria-controls]").first().click();
  assert((await text(page, "#a-arith")).includes("AHEAD"), "the why does not open");
  await noJunk(page);
  return "no dollars, reason shown";
});

await check("Norton 180088: percent up, dollars down, and the arithmetic says why", async () => {
  const { page } = await open("/?h=180088", { viewport: MEET });
  assert((await text(page, "#answer")).includes("a year less"), "#answer lacks a year less");
  await page.locator("#answer [aria-controls]").first().click();
  assert((await text(page, "#a-arith")).includes("do not move the way the percent above does"), "no opposite-direction note");
  return "explained";
});

await check("100002: percent prints 0.00%, dollars do not, and the arithmetic says why", async () => {
  const { page } = await open("/?h=100002", { viewport: MEET });
  assert((await text(page, "#answer")).includes("0.00%"), "#answer lacks 0.00%");
  await page.locator("#answer [aria-controls]").first().click();
  assert((await text(page, "#a-arith")).includes("do not move the way the percent above does"), "no note for a 0.00% figure");
  return "explained";
});

await check("Maryland 210002: steps and ladders give Maryland's reason, not a missing rate", async () => {
  const { page } = await open("/?h=210002", { viewport: MEET });
  for (const s of ["#steps", "#s-ladders"]) {
    const t = await text(page, s);
    assert(!/no base rate/i.test(t), `${s} says no base rate`);
  }
  return "reason given";
});

await check("MGH first screen 1280x720: the three panels fit", async () => {
  const { page } = await open("/?h=220071", { viewport: MEET });
  const bottoms = await firstScreen(page, MEET.height);
  assert((await text(page, "#answer")).includes("about $2 million"), "#answer lacks about $2 million");
  assert((await text(page, "#answer")).includes("+0.60%"), "#answer lacks +0.60%");
  await noJunk(page);
  return "bottoms " + bottoms.join(", ");
});

await check(`Longest name first screen 1280x720 (${LONGEST.ccn}): the three panels fit with margin`, async () => {
  const { page } = await open(at(LONGEST.ccn), { viewport: MEET });
  return "bottoms " + (await firstScreen(page, MEET.height)).join(", ");
});

await check("Every hospital's first screen fits 1280x720 with margin (production-length link)", async () => {
  const { page } = await open("/", { viewport: MEET });
  const worst = await page.evaluate(async (ccns) => {
    const { go } = await import("/js/app.js");
    let w = [null, 0];
    for (const c of ccns) {
      await go(c, { push: false });
      // the copied link as production prints it, which is longer than this test server's
      const said = document.querySelector("#answer .said");
      if (said) said.textContent = said.textContent.replace(location.origin, "https://reweighted.vercel.app");
      const b = Math.max(...["#answer", "#movers", "#steps"].map((s) => document.querySelector(s).getBoundingClientRect().bottom));
      if (b > w[1]) w = [c, b];
    }
    return w;
  }, HOSPITALS.map((h) => h.ccn));
  assert(worst[1] <= MEET.height - MARGIN, `${worst[0]} ends at ${Math.round(worst[1])}`);
  return `${HOSPITALS.length} hospitals, worst ${worst[0]} at ${Math.round(worst[1])}`;
});

await check("Zero and sub-0.01% figures and missing cities read plainly (100002, 440017, 010138)", async () => {
  const { page } = await open("/?h=100002");
  const said = () => text(page, "#answer .said");
  assert((await said()).includes("leaves its case mix index unchanged"), "100002: " + await said());
  for (const [ccn, want] of [["440017", "changes its case mix index by less than 0.01%"], ["010138", "Hill Hospital of Sumter County (AL): "]]) {
    await goTo(page, ccn);
    assert((await said()).includes(want), `${ccn}: ${await said()}`);
  }
  const where = (await text(page, "#answer .where")).trim();
  assert(where.startsWith("AL, ") && !/(^|\()\s*,|, ,/.test(where), "010138 where line: " + where);
  assert(!/by 0\.00%|\(,/.test(await text(page, "#answer")), "a 0.00% verb or empty city in #answer");
  await page.locator("#q").fill("Hill Hospital of Sumter");
  await page.locator('#ql [data-ccn="010138"]').waitFor();
  const sub = (await text(page, '#ql [data-ccn="010138"] small')).trim();
  assert(sub.startsWith("AL, "), "search list place: " + sub);
  await goTo(page, "140150");
  const lead = (await text(page, "#steps p.note")).trim();
  assert(/ per case here, unchanged\.$/.test(lead), "140150 step lead (equal dollars as printed): " + lead);
  return `"${where}", "${sub}", 140150 "${lead}"`;
});

await check("Copy: the sentence reaches the clipboard and the button reads Copied for 1 s", async () => {
  const { page } = await open("/?h=370100", { permissions: ["clipboard-read", "clipboard-write"] });
  const btn = page.locator("#answer [data-copy]");
  const before = (await btn.innerText()).trim();
  await btn.click();
  await page.waitForFunction(() => /Copied/.test(document.querySelector("#answer [data-copy]").textContent), null, { timeout: 2000 });
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  for (const s of ["Choctaw Memorial Hospital", "1.11%", "1.0112"]) assert(clip.includes(s), `clipboard lacks "${s}": ${clip}`);
  assert(clip.includes(ORIGIN + "/?h=370100"), "clipboard lacks the absolute page link: " + clip);
  assert(!/<|&amp;/.test(clip), "clipboard holds markup: " + clip);
  await page.waitForTimeout(1000);
  assert(/Copied/.test(await btn.innerText()), "button stopped reading Copied within 1 s");
  await page.waitForFunction((b) => document.querySelector("#answer [data-copy]").textContent.trim() === b, before, { timeout: 5000 });
  return `"${clip.slice(0, 60)}…", button back to "${before}"`;
});

await check("Copy without a clipboard: the sentence is selected and the reader is told", async () => {
  const { page } = await open("/?h=370100", { setup: (p) => p.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
  }) });
  await page.locator("#answer [data-copy]").click();
  await page.waitForFunction(() => document.querySelector("#answer .status").textContent.trim().length > 0, null, { timeout: 2000 });
  const sel = await page.evaluate(() => String(getSelection()));
  assert(sel.includes("Choctaw Memorial Hospital") && sel.includes("1.0112"), "the sentence is not selected: " + sel);
  return (await text(page, "#answer .status")).trim();
});

await check("Opposite directions (010006): the warning is in #movers, above its table, with a background", async () => {
  const { page } = await open("/?h=010006", { viewport: MEET });
  const w = page.locator("#movers .warn");
  assert(await w.count() === 1 && await w.isVisible(), "no warning in #movers");
  const [wb, tb] = [await w.boundingBox(), await page.locator("#movers table").first().boundingBox()];
  assert(wb.y + wb.height <= tb.y, "warning is not above the table");
  const [bg, page_bg] = await page.evaluate(() => [getComputedStyle(document.querySelector("#movers .warn")).backgroundColor, getComputedStyle(document.body).backgroundColor]);
  assert(bg !== page_bg && !/rgba\(0, 0, 0, 0\)|transparent/.test(bg), `warning background ${bg} is not visible on ${page_bg}`);
  assert(await page.locator("#s-movers .warn").count() === 1, "#s-movers has no warning");
  assert((await w.innerText()).includes("all its FY2025 Medicare claims"), "warning does not name the claims");
  await noJunk(page);
  return "background " + bg;
});

await check("Movers tooltip (220071): an estimated row's weights carry ≈, a published row's do not", async () => {
  const { page } = await open("/?h=220071");
  const tip = (code) => page.locator(`#movers tr[title^="${code} "]`).getAttribute("title");
  const t460 = await tip("460"), t266 = await tip("266");
  assert(t460 === "460 Spinal fusion except cervical without MCC: weight ≈3.7129 to ≈3.8533", "460 tooltip: " + t460);
  assert(t266 && !t266.includes("≈"), "266 tooltip: " + t266);
  return t460;
});

await check("No CMS figure (010008): says so, and no percent in the headline", async () => {
  const { page } = await open("/?h=010008");
  const a = await text(page, "#answer");
  assert(a.includes("CMS published no figure for this hospital"), "#answer: " + a);
  assert(!/\d%/.test(a), "#answer shows a percent: " + a);
  assert((await text(page, "h1")).includes("Crenshaw Community Hospital"), "h1");
  // the public-file percent carries its coverage, since there is no CMS figure to grade it against
  const grade = (await text(page, "#movers .grade")).replace(/\s+/g, " ").trim();
  assert(grade === "Public file −1.05% from 13 of 102 discharges; no CMS figure", "#movers grade: " + grade);
  await noJunk(page);
  return "ok";
});

await check("No DRG detail (250127): headline, dollars and factor show; the movers panel says why, the other DRG panels point to it", async () => {
  const { page } = await open("/?h=250127");
  const a = await text(page, "#answer");
  for (const s of ["−1.84%", "1.0188", "about $6,900"]) assert(a.includes(s), `#answer lacks "${s}"`);
  // the reason in full once, in the first-screen panel; the other DRG panels point to it
  const m = await text(page, "#movers");
  assert(/no DRGs with 11 or more/.test(m), `#movers lacks the no-detail reason: ${m}`);
  assert(m.includes("covers all its FY2025 Medicare claims"), `#movers lacks the claims year: ${m}`);
  assert(!/Try again/.test(m), "#movers offers Try again for a hospital with no public detail");
  for (const s of ["#steps", "#s-movers", "#s-ladders"]) {
    const t = await text(page, s);
    assert(t.includes("No DRG detail for this hospital; see why."), `${s} lacks the pointer: ${t}`);
    assert(await page.locator(s + ' a[href="#movers"]').count() === 1, `${s}: the pointer does not link to #movers`);
    assert(!/11 or more|Try again/.test(t), `${s} repeats the reason or offers Try again: ${t}`);
  }
  assert((await text(page)).split("no DRGs with 11 or more").length === 2, "the no-detail reason is said more than once");
  await noJunk(page);
  return "ok";
});

await check("Mix file fails: the headline shows, the DRG panels offer Try again, which refetches", async () => {
  let fail = true, slow = false;
  const SLOW = 600;   // ms a slowed mix download takes
  const { page } = await open("/?h=370100", {
    allowConsole: [/Failed to load resource/],
    setup: (p) => p.route("**/data/mix/37.json", async (r) => {
      if (slow) await new Promise((ok) => setTimeout(ok, SLOW));
      return fail ? r.abort() : r.continue();
    }),
  });
  assert((await text(page, "#answer")).includes("−1.11%"), "headline missing when the mix fails");
  for (const s of ["#movers", "#s-movers", "#s-ladders"]) {
    assert(await page.locator(s + " button", { hasText: "Try again" }).count() === 1, s + " has no Try again button");
  }
  assert(/did not load/.test(await text(page, "#steps")), "#steps does not say the detail failed");
  assert(await page.locator("#movers table").count() === 0, "#movers drew a table with no data");
  await noJunk(page);
  // focus goes to the heading of the panel whose Try again was pressed, not to <body>: a retry that fails again
  const focused = (sel) => page.waitForFunction((q) => document.activeElement === document.querySelector(q), sel, { timeout: 5000 })
    .then(() => true, () => false);
  await page.locator("#s-ladders button", { hasText: "Try again" }).click();
  assert(await focused("#s-ladders h2"), "after a failed retry focus is on " + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 60)));
  // a retry the reader leaves before it finishes does not pull focus into the next view
  slow = true;
  await page.locator("#s-ladders button", { hasText: "Try again" }).click();
  await goTo(page, "220071");
  await page.waitForTimeout(SLOW + 300);
  assert(await page.evaluate(() => document.activeElement === document.body), "a superseded retry moved focus to " + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 60)));
  slow = false;
  await goTo(page, "370100");
  fail = false;
  await page.locator("#movers button", { hasText: "Try again" }).click();
  await waitView(page, "370100");
  await page.locator("#movers table").first().waitFor({ timeout: 5000 });
  assert(await focused("#movers h2"), "after the retry focus is on " + await page.evaluate(() => document.activeElement.outerHTML.slice(0, 60)));
  assert((await text(page, "#steps")).includes("$2,343"), "steps did not render after the retry");
  assert(await page.locator("#s-movers table").count() >= 1, "#s-movers did not render after the retry");
  assert(await page.locator("#s-ladders .lad svg").count() >= 1, "#s-ladders did not render after the retry");
  assert(hParam(page) === "370100", "retry changed the URL");
  return "retry rendered movers and steps";
});

await check("Stale render: a slow mix for the first pick does not paint over the second", async () => {
  let release;
  const held = new Promise((r) => { release = r; });
  const { page } = await open("/", { setup: (p) => p.route("**/data/mix/37.json", async (r) => { await held; await r.continue(); }) });
  await page.locator('[data-pick][data-ccn="370100"]').click();
  await page.locator('[data-pick][data-ccn="220071"]').click();
  await waitView(page, "220071");
  const late = page.waitForResponse("**/data/mix/37.json");
  release();
  await late;
  // the held file has reached report.js, so the stale view's render has resumed (and must have stood down):
  // a hospital() call queued now settles after it, then one task more lets anything it drew land
  await page.evaluate(() => import("/js/report.js").then((m) => m.hospital("370100")).then(() => new Promise((r) => setTimeout(r))));
  assert(await page.evaluate(() => document.documentElement.dataset.h) === "220071", "the view marker moved off MGH");
  assert((await text(page, "h1")).includes("Massachusetts General Hospital"), "h1 is " + await text(page, "h1"));
  assert((await text(page, "#answer")).includes("+0.60%"), "the headline is not MGH's");
  assert(!(await text(page, "#movers")).includes("Choctaw"), "Choctaw's movers painted over MGH's");
  assert(hParam(page) === "220071", "URL " + page.url());
  return "MGH stays";
});

await check("Phone 400x860: answer, movers, steps stack in order; the headline is above the fold", async () => {
  const { page } = await open("/?h=370100", { viewport: PHONE });
  const ys = [];
  for (const s of PANELS) ys.push((await page.locator(s).boundingBox()).y);
  assert(ys[0] < ys[1] && ys[1] < ys[2], "panel order by y: " + ys.join(", "));
  const fig = await bottom(page, "#answer .fig");
  assert(fig <= PHONE.height, `headline figure bottom ${Math.round(fig)} is below ${PHONE.height}`);
  assert(await fits(page), "page overflows");
  return `y ${ys.map(Math.round).join(" < ")}, figure bottom ${Math.round(fig)}`;
});

await check(`Narrow phone 360x740: the longest name's headline (${LONGEST.ccn}) is above the fold`, async () => {
  const { page } = await open(at(LONGEST.ccn), { viewport: NARROW });
  assert((await text(page, "h1")).includes(LONGEST.name), "h1");
  const fig = await bottom(page, "#answer .fig");
  assert(fig <= NARROW.height, `headline figure bottom ${Math.round(fig)} is below ${NARROW.height}`);
  assert(await fits(page), "page overflows");
  return `figure bottom ${Math.round(fig)}`;
});

await check("Landing phone 400x860: the base-payment row's label takes at most two lines, its value one", async () => {
  const { page } = await open("/", { viewport: PHONE });
  const r = await page.locator("#answer .row", { hasText: "Base payment" }).evaluate((row) => {
    const lines = (e) => Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight));
    return { k: lines(row.querySelector(".k")), v: lines(row.querySelector(".v")) };
  });
  assert(r.k <= 2 && r.v === 1, `label ${r.k} lines, value ${r.v}`);
  assert(await fits(page), "page overflows");
  return `label ${r.k} lines, value ${r.v}`;
});

await check("Reset wording: nothing says the table alone moved it, and the timeline says came out lower (landing, 370100)", async () => {
  const stale = /table alone|update alone|changes only the table|this reset alone|read lower|new table/i;
  for (const url of ["/", "/?h=370100"]) {
    const { page } = await open(url);
    const t = await page.evaluate(() => document.body.innerText + "\n" + [...document.querySelectorAll("svg text")].map((e) => e.textContent).join("\n"));
    const hit = t.match(new RegExp("[^.\\n]*(" + stale.source + ")[^.\\n]*", "i"));
    assert(!hit, `${url}: "${hit && hit[0].trim()}"`);
    assert((await text(page, "#oct-body")).includes("Hospitals that came out lower"), `${url}: timeline row label`);
  }
  return "/, /?h=370100";
});

await check("Landing first screen: national headline, movers and steps; grouper said once", async () => {
  const { page } = await open("/", { viewport: MEET });
  const a = await text(page, "#answer");
  for (const s of ["−0.33%", "2,354 of 3,075", "2,233 of 3,103", "grouper changes"]) assert(a.includes(s), `#answer lacks "${s}"`);
  assert((await text(page, "#movers h2")).includes("national"), "#movers heading: " + await text(page, "#movers h2"));
  assert(await page.locator("#movers table").count() >= 1 && await page.locator("#steps table").count() === 1, "national tables missing");
  assert((await text(page, "#s-movers h2")).includes("national case mix index"), "#s-movers heading");
  assert(!/≈/.test(await text(page, "#s-movers")), "#s-movers shows ≈ or its key with no estimated row");
  const prompt = await page.locator('#answer a[data-go][data-ccn="370100"]').count();
  assert(prompt === 1, "no Choctaw example link on landing");
  await firstScreen(page, MEET.height);
  await noJunk(page);
  return "ok";
});

/* ---------- Task 6: severity ladders ---------- */

const DRGS = JSON.parse(fs.readFileSync(new URL("../site/data/drgs.json", import.meta.url), "utf8"));
const LADDERS_SHOWN = 6;

/**
 * Every ladder drawn inside `scope` (#s-ladders, #pres): heading, sub line, whether it shows, rung codes, both
 * ladders' step boxes, step labels and the drawing's aria-label.
 */
const readLads = (page, scope) => page.locator(scope + " .lad").evaluateAll((els) => els.map((a) => ({
  name: a.querySelector("h3").textContent.trim(),
  sub: a.querySelector(".sub").textContent,
  visible: a.getClientRects().length > 0,
  codes: [...a.querySelectorAll("text.t-r")].map((t) => t.textContent.split(" ")[0]),
  h27: [...a.querySelectorAll("rect.lg-step")].map((r) => r.getBBox().height),
  h26: [...a.querySelectorAll("rect.lg-ghost")].map((r) => r.getBBox().height),
  values: [...a.querySelectorAll("text.t-v")].map((t) => t.textContent),
  label: a.querySelector("svg").getAttribute("aria-label"),
})));
/** Open a ladder grid's "Show all N families" inside `scope`. */
const showAll = (page, scope) => page.locator(scope + " button[data-toggle]", { hasText: /^Show all \d+ families$/ }).click();

/** Gap heights proportional to each step's weight, within 1 px: one scale for every full-scale ladder, its own for a smaller one. */
function proportional(lads) {
  let full = null, n = 0;
  for (const l of lads) {
    const w = (code, y) => +DRGS[code][y];
    for (const [hs, y] of [[l.h27, "w27"], [l.h26, "w26"]]) {
      const steps = l.codes.slice(1).map((c, i) => w(l.codes[i], y) - w(c, y));
      assert(hs.length === steps.length, `${l.name}: ${hs.length} ${y} gaps for ${steps.length} steps`);
      const big = steps.indexOf(Math.max(...steps));
      const k = hs[big] / steps[big];
      if (!/smaller scale/.test(l.sub)) {
        full = full ?? k;
        assert(Math.abs(k - full) * steps[big] <= 1, `${l.name}: ${y} scale ${k.toFixed(1)} px per unit, others ${full.toFixed(1)}`);
      }
      steps.forEach((s, i) => { n++; assert(Math.abs(hs[i] - s * k) <= 1, `${l.name} ${y} step ${i + 1}: ${hs[i].toFixed(2)} px for weight ${s.toFixed(4)} at ${k.toFixed(1)} px per unit`); });
    }
  }
  return `${n} gaps, ${full?.toFixed(1)} px per unit of weight`;
}

await check("Landing movers section 1280, 1440, 400 and 360: each national table fits its column, CMI points and bars shown", async () => {
  const out = [];
  for (const width of [1280, 1440, 400, 360]) {
    const { page } = await open("/", { viewport: { width, height: 900 } });
    const t = await page.locator("#s-movers .tscroll").evaluateAll((els) => els.map((e) => {
      const tb = e.querySelector("table"), r = e.getBoundingClientRect(), last = (sel) => [...tb.querySelectorAll(sel)].pop().getBoundingClientRect();
      return { sw: e.scrollWidth, cw: e.clientWidth, right: r.right, chg: last("tbody td.chg").right, bar: last("tbody td.bar").width };
    }));
    assert(t.length === 2, `${width}: ${t.length} national tables`);
    for (const x of t) {
      assert(x.sw <= x.cw, `${width}: a national movers table is ${x.sw}px in ${x.cw}px`);
      const minBar = width > 560 ? 30 : 20;   // a phone's bar column is 36px wide (site.css), less the cell padding
      assert(x.chg <= x.right + 0.5 && x.bar >= minBar, `${width}: CMI points ends at ${Math.round(x.chg)} of ${Math.round(x.right)}; bar column ${Math.round(x.bar)}px`);
    }
    out.push(`${width}: ${t.map((x) => `${x.sw}/${x.cw}`).join(", ")}`);
  }
  return out.join("; ");
});

await check("Ladders 370100: busiest families first, Kidney and urinary tract infections on top, dollars per case on every step", async () => {
  const { page } = await open("/?h=370100");
  assert((await text(page, "#lad-h")).includes(CHOCTAW), "#lad-h: " + await text(page, "#lad-h"));
  const lads = await readLads(page, "#s-ladders");
  const first = drgTitle("Kidney and Urinary Tract Infections".toUpperCase());
  assert(lads.length >= 1 && lads[0].name === first, `first ladder "${lads[0]?.name}", want "${first}"`);
  assert(lads.length === Math.min(LADDERS_SHOWN, lads.length) && lads.every((l) => l.visible), `${lads.length} ladders, all visible`);
  const counts = lads.map((l) => +l.sub.match(/^([\d,]+) cases here/)[1].replace(/,/g, ""));
  assert(counts.every((c, i) => !i || c <= counts[i - 1]), "not in order of volume: " + counts.join(", "));
  for (const l of lads) {
    assert(l.values.length === l.codes.length - 1, `${l.name}: ${l.values.length} step labels for ${l.codes.length} rungs`);
    for (const v of l.values) assert(/^\$\d[\d,]* a case$/.test(v), `${l.name}: step label "${v}" has no dollars per case`);
  }
  assert(lads[0].values[0] === "$2,343 a case", "Kidney MCC step: " + lads[0].values[0]);
  assert(await page.locator("#s-ladders button", { hasText: /Show all/ }).count() === 0, "a Show all button with only " + lads.length + " families");
  assert((await text(page, "#s-ladders .dek")).includes("$6,881.35"), "the dek does not give the base rate");
  return `${lads.length} ladders: ${lads.map((l) => l.name).join("; ")}`;
});

await check("Ladders: rung gaps are proportional to step weight within 1 px (370100, all of 220071)", async () => {
  const { page } = await open("/?h=370100");
  const a = proportional(await readLads(page, "#s-ladders"));
  await goTo(page, "220071");
  await showAll(page, "#s-ladders");
  const lads = await readLads(page, "#s-ladders");
  assert(lads.some((l) => /smaller scale/.test(l.sub)), "no ladder drawn at a smaller scale among MGH's families");
  return `370100 ${a}; 220071 ${proportional(lads)}`;
});

await check("Ladders 220071: the top 6, then \"Show all N families\" draws and reveals the rest", async () => {
  const { page } = await open("/?h=220071");
  const btn = page.locator('#s-ladders button[aria-controls="lad-rest"]');
  assert(await btn.count() === 1, "no Show all button");
  const label = (await btn.innerText()).trim(), n = +(label.match(/^Show all (\d+) families$/) || [])[1];
  assert(n > LADDERS_SHOWN, `button reads "${label}"`);
  const before = await readLads(page, "#s-ladders");
  assert(before.length === LADDERS_SHOWN && before.every((l) => l.visible), `${before.length} drawn before, ${before.filter((l) => l.visible).length} visible; want ${LADDERS_SHOWN} of each`);
  assert(await btn.getAttribute("aria-expanded") === "false", "aria-expanded is not false");
  await btn.click();
  const after = await readLads(page, "#s-ladders");
  assert(after.length === n, `${after.length} families after Show all, the button promised ${n}`);
  assert(after.every((l) => l.visible), `${after.filter((l) => !l.visible).length} still hidden after Show all`);
  assert(after.slice(0, LADDERS_SHOWN).map((l) => l.name).join("|") === before.map((l) => l.name).join("|"), "the first six changed");
  assert(await btn.getAttribute("aria-expanded") === "true", "aria-expanded is not true");
  await noJunk(page);
  return `${LADDERS_SHOWN} of ${n}, then ${after.length}; button now "${(await btn.innerText()).trim()}"`;
});

await check("Ladders phone 400x860: no overflow, every label inside the screen, all families shown (220071, national)", async () => {
  const out = [];
  for (const ccn of ["220071", ""]) {
    const { page } = await open(at(ccn), { viewport: PHONE });
    await showAll(page, "#s-ladders");
    assert(await fits(page), `${ccn || "national"}: page overflows`);
    const { sw, cw, off } = await fitsIn(page, "#s-ladders");
    assert(sw <= cw, `${ccn || "national"}: #s-ladders content ${sw}px in ${cw}px`);
    assert(!off.length, `${ccn || "national"}: labels off screen: ` + off.slice(0, 5).join(" | "));
    out.push(`${ccn || "national"} ${sw} <= ${cw}`);
  }
  return out.join("; ");
});

await check("Ladders: no DRG detail (250127) points to why; no rate (010008) is in weight", async () => {
  const { page } = await open("/?h=250127");
  const t = await text(page, "#s-ladders");
  assert(t.includes("No DRG detail for this hospital; see why."), "#s-ladders lacks the no-detail pointer: " + t);
  assert(!/Try again/.test(t), "#s-ladders offers Try again for a hospital with no public detail");
  assert(await page.locator("#s-ladders svg, #s-ladders .key").count() === 0, "an empty ladder or a key with no ladders");
  await noJunk(page);
  await goTo(page, "010008");
  const lads = await readLads(page, "#s-ladders");
  assert(lads.length >= 1, "010008 draws no ladder");
  for (const l of lads) for (const v of l.values) assert(/^\d\.\d{4} weight$/.test(v), `010008 step label "${v}" is not in weight`);
  assert(/no base rate/.test(await text(page, "#s-ladders .dek")), "010008 dek does not say there is no base rate");
  await noJunk(page);
  return `250127 says why; 010008 ${lads[0].values.join(", ")}`;
});

await check("Ladders landing: national families in weight; the steps link lands on the ladders heading", async () => {
  const { page } = await open("/");
  assert(/nationally/.test(await text(page, "#lad-h")), "#lad-h: " + await text(page, "#lad-h"));
  const lads = await readLads(page, "#s-ladders");
  assert(lads.filter((l) => l.visible).length === LADDERS_SHOWN, "national ladders shown: " + lads.filter((l) => l.visible).length);
  assert(lads.every((l) => / national cases/.test(l.sub)), "a national sub line without national cases");
  for (const v of lads[0].values) assert(/ weight$/.test(v), "national step label: " + v);
  await goTo(page, "370100");
  const link = page.locator('#steps a[href="#s-ladders"]');
  assert((await link.innerText()).trim() === "See them as ladders", "steps link: " + await link.innerText());
  await link.click();
  await page.waitForFunction(() => location.hash === "#s-ladders");
  const y = await page.locator("#lad-h").evaluate((e) => e.getBoundingClientRect().top);
  assert(y >= 0 && y < 120, `#lad-h top at ${Math.round(y)} px after the link`);
  return `${lads.length} national families; heading at ${Math.round(y)} px`;
});

/* ---------- Task 7: October after October ---------- */

/** The timeline as drawn: its layout, its <title>, every SVG label, the October bands, the table's cells by row. */
const readTl = (page) => page.evaluate(() => {
  const svg = document.querySelector("#tl svg");
  const texts = [...document.querySelectorAll("#tl svg text")];
  return {
    layout: svg && svg.dataset.layout,
    title: svg && svg.querySelector("title").textContent,
    texts: texts.map((t) => t.textContent),
    bands: document.querySelectorAll("#tl rect.tl-band").length,
    rows: [...document.querySelectorAll("#oct-body tbody tr")].map((tr) => [...tr.cells].map((c) => c.innerText.replace(/\s+/g, " ").trim())),
    body: document.querySelector("#oct-body").innerText,
    all: document.querySelector("#timeline").innerText,
    dek: document.querySelector("#timeline .dek").textContent,
  };
});
const has = (list, s, what) => assert(list.some((t) => t === s || t.includes(s)), `${what} lacks "${s}"`);
const NATIONAL_BANDS = ["72% of hospitals lower", "77% of hospitals lower"];
const NATIONAL_ROWS = ["2,233 of 3,103 (72%)", "2,354 of 3,075 (77%)"];

await check("Timeline 370100: billed 0.9595 → 0.9668, last October −0.92% on 161 FY2024 claims, this October −1.11%, national 72% and 77%", async () => {
  const { page } = await open("/?h=370100");
  const t = await readTl(page);
  assert(t.layout === "horizontal", "layout at 1280: " + t.layout);
  assert(t.bands === 3, `${t.bands} October bands, want 3`);
  for (const s of ["0.9595", "0.9668", "billed, 2024", "billed, 2025", "−0.92%", "−1.11%", "0.9569", "0.9481", "0.9630", "0.9523", ...NATIONAL_BANDS]) has(t.texts, s, "timeline drawing");
  const own = t.rows.find((r) => r[0].includes(CHOCTAW));
  assert(own && own[1] === "−0.92%" && own[2] === "−1.11%", "hospital row: " + JSON.stringify(own));
  const cmi = t.rows.find((r) => /case mix index/i.test(r[0]));
  assert(cmi && cmi[1].includes("0.9569 to 0.9481") && cmi[1].includes("161 FY2024 claims"), "last October's CMI cell: " + JSON.stringify(cmi));
  assert(cmi[2].includes("0.9630 to 0.9523") && cmi[2].includes("147 FY2025 claims"), "this October's CMI cell: " + cmi[2]);
  for (const s of NATIONAL_ROWS) has([t.body], s, "#oct-body");
  has([t.body], "0.9595 in 2024 to 0.9668 in 2025", "#oct-body");
  // the billed year rose and the reset fell: compared by size, not as "more" of the same move
  has([t.body], "moves it −0.0107 index points, a larger move than that whole year's change", "#oct-body");
  assert(!/grouper/i.test(t.all), "the timeline restates the grouper point: " + (t.all.match(/[^.]*grouper[^.]*\./i) || [""])[0]);
  const { off } = await fitsIn(page, "#tl");
  assert(!off.length, "labels outside the timeline: " + off.join(" | "));
  await noJunk(page);
  return `${t.texts.length} labels`;
});

await check("Timeline 010008: both hospital figures read Not in CMS's data; the national bands still show", async () => {
  const { page } = await open("/?h=010008");
  const t = await readTl(page);
  const own = t.rows.find((r) => r[0].includes("Crenshaw"));
  assert(own && own[1] === "Not in CMS's data" && own[2] === "Not in CMS's data", "hospital row: " + JSON.stringify(own));
  const none = t.texts.filter((s) => s === "Not in CMS's data").length;
  assert(none >= 2, `drawing says "Not in CMS's data" ${none} times, want both resets`);
  assert(t.bands === 3, `${t.bands} October bands, want 3`);
  for (const s of NATIONAL_BANDS) has(t.texts, s, "timeline drawing");
  for (const s of NATIONAL_ROWS) has([t.body], s, "#oct-body");
  has([t.title], "this hospital not in CMS's data; median hospital", "the drawing's title");
  assert(!/%/.test(own.join(" ")), "a percent in the hospital row");
  const { off } = await fitsIn(page, "#tl");
  assert(!off.length, "labels outside the timeline: " + off.join(" | "));
  await noJunk(page);
  return `"Not in CMS's data" ${none} times in the drawing`;
});

await check("Timeline landing: the national CMI across this October, no hospital row", async () => {
  const { page } = await open("/");
  const t = await readTl(page);
  has(t.texts, "Case mix index,", "timeline drawing");
  has(t.texts, "national", "timeline drawing");
  for (const s of ["1.9552", "1.9556", ...NATIONAL_BANDS]) has(t.texts, s, "timeline drawing");
  assert(t.rows.length && t.rows.every((r) => !NAMES.has(r[0].split(",")[0])), "a hospital row on landing");
  for (const s of NATIONAL_ROWS) has([t.body], s, "#oct-body");
  const { off } = await fitsIn(page, "#tl");
  assert(!off.length, "labels outside the timeline: " + off.join(" | "));
  return "ok";
});

await check("Timeline phone 400x860: the vertical timeline, no overflow (370100, 010008, national); back to horizontal at 1280", async () => {
  const out = [];
  for (const ccn of ["370100", "010008", ""]) {
    const { page } = await open(at(ccn), { viewport: PHONE });
    const t = await readTl(page);
    const who = ccn || "national";
    assert(t.layout === "vertical", `${who}: layout at 400: ${t.layout}`);
    assert(t.bands === 3, `${who}: ${t.bands} October bands`);
    assert(await fits(page), `${who}: page overflows`);
    const { sw, cw } = await fitsIn(page, "#timeline"), { off } = await fitsIn(page, "#tl");
    assert(sw <= cw, `${who}: #timeline content ${sw}px in ${cw}px`);
    assert(!off.length, `${who}: labels off the timeline: ` + off.join(" | "));
    for (const s of NATIONAL_BANDS) has(t.texts, s, who);
    if (ccn === "370100") {
      for (const s of ["−0.92%", "−1.11%", "0.9595", "0.9668"]) has(t.texts, s, who);
      await page.setViewportSize(DESK);
      await page.waitForFunction(() => document.querySelector("#tl svg")?.dataset.layout === "horizontal");
    }
    out.push(`${who} ${sw} <= ${cw}`);
  }
  return out.join("; ");
});

/* ---------- Task 8: Across the country ---------- */

const ON_CHART = HOSPITALS.filter((h) => h.cmsPct !== null && h.cmi43 > 0);
const MAGENTA = "rgb(179, 23, 79)";
/** The scatter as drawn: its dots, its magenta circles and the hooks for its x scale (data-xlog: CMI domain; data-xpx: pixel range). */
const readCty = (page) => page.evaluate((mag) => {
  const svg = document.querySelector("#chart svg");
  const dots = [...document.querySelectorAll("#chart .dots circle")];
  const circles = [...document.querySelectorAll("#country circle")];
  const box = document.querySelector("#chart").getBoundingClientRect();
  const texts = [...document.querySelectorAll("#chart svg text")];
  return {
    dots: dots.length,
    // each dot is a plain circle with its CMS number; the one link is the hover ring (a.hov), out of the tab order
    numbered: dots.filter((c) => c.dataset.ccn && !c.closest("a")).length,
    ccns: new Set(dots.map((c) => c.dataset.ccn)).size,
    tabbable: dots.filter((c) => c.tabIndex >= 0 || c.closest("a")).length,
    rings: svg ? [...svg.querySelectorAll("a[data-go]")].map((a) => [a.classList.contains("hov"), a.getAttribute("tabindex")]) : [],
    magenta: circles.filter((c) => getComputedStyle(c).fill === mag).map((c) => [+c.getAttribute("cx"), +c.getAttribute("cy")]),
    xlog: svg ? svg.dataset.xlog : null, xpx: svg ? svg.dataset.xpx : null,
    fit: svg?.querySelector("path.fit")?.getAttribute("d"),
    zero: +svg?.querySelector("line.zero")?.getAttribute("y1"),
    ghostDash: svg?.querySelector("path.ghost") ? getComputedStyle(svg.querySelector("path.ghost")).strokeDasharray : null,
    fitDash: svg?.querySelector("path.fit") ? getComputedStyle(svg.querySelector("path.fit")).strokeDasharray : null,
    texts: texts.map((t) => t.textContent),
    side: document.querySelector("#cty-side").innerText,
    chartW: box.width,
  };
}, MAGENTA);
/** Where the scatter puts a CMI, from its data-xlog / data-xpx hooks: a log scale. */
const xAt = (t, v) => {
  const [a, b] = t.xlog.split(" ").map(Number), [l, r] = t.xpx.split(" ").map(Number);
  return l + (Math.log(v) - Math.log(a)) / (Math.log(b) - Math.log(a)) * (r - l);
};
/** The x where a polyline path ("M x y L x y ...") crosses y = z, or null. */
function crossing(d, z) {
  const pts = d.match(/-?[\d.]+\s+-?[\d.]+/g).map((p) => p.trim().split(/\s+/).map(Number));
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if ((y0 - z) * (y1 - z) <= 0 && y0 !== y1) return x0 + (z - y0) / (y1 - y0) * (x1 - x0);
  }
  return null;
}

await check("Country: one circle per hospital with a CMS figure (3,075), each with its CMS number; the hover ring is the one link, not a tab stop", async () => {
  const { page } = await open("/");
  const t = await readCty(page);
  assert(ON_CHART.length === 3075, `${ON_CHART.length} hospitals with a CMS figure, want 3,075`);
  assert(t.dots === 3075, `${t.dots} circles, want 3,075`);
  assert(t.numbered === 3075 && t.ccns === 3075, `${t.numbered} circles carry data-ccn outside a link, ${t.ccns} distinct CMS numbers`);
  assert(t.tabbable === 0, `${t.tabbable} dots are tab stops or links`);
  assert(JSON.stringify(t.rings) === '[[true,"-1"]]', "the chart's links: " + JSON.stringify(t.rings));
  assert(!t.magenta.length, `${t.magenta.length} magenta circle(s) on landing`);
  assert(!t.texts.some((s) => NAMES.has(s) || NEVER.test(s)), "a hospital is labeled on landing");
  return `${t.dots} circles`;
});

await check("Country: the fitted line crosses zero within 2 px of scale(1.911); last year's line is dashed, this year's solid", async () => {
  const { page } = await open("/");
  const t = await readCty(page);
  assert(t.xlog && t.xpx && t.fit, `hooks missing: xlog ${t.xlog}, xpx ${t.xpx}, fit ${!!t.fit}`);
  const x = crossing(t.fit, t.zero), want = xAt(t, 1.911);
  assert(x !== null && Math.abs(x - want) <= 2, `fit crosses zero at x ${x && x.toFixed(1)}, scale(1.911) is ${want.toFixed(1)}`);
  assert(t.ghostDash && t.ghostDash !== "none", "last year's line is not dashed: " + t.ghostDash);
  assert(t.fitDash === "none", "this year's line is dashed: " + t.fitDash);
  has(t.texts, "near CMI 1.91", "scatter");
  return `crosses at ${x.toFixed(1)} px, scale(1.911) = ${want.toFixed(1)} px; ghost dash ${t.ghostDash}`;
});

await check("Country 370100: exactly one magenta circle, on Choctaw's dot; the side panel places it", async () => {
  const { page } = await open("/?h=370100");
  const t = await readCty(page);
  assert(t.magenta.length === 1, `${t.magenta.length} magenta circles, want 1`);
  const dot = await page.locator('#chart .dots circle[data-ccn="370100"]').evaluate((c) => [+c.getAttribute("cx"), +c.getAttribute("cy")]);
  assert(Math.hypot(dot[0] - t.magenta[0][0], dot[1] - t.magenta[0][1]) < 0.6, `magenta circle at ${t.magenta[0]}, Choctaw's dot at ${dot}`);
  has(t.texts, CHOCTAW, "scatter");
  has(t.texts, "−1.11%", "scatter");
  has([t.side], `${CHOCTAW} sits at CMI 0.96, left of the 1.91 crossing`, "#cty-side");
  await noJunk(page);
  return t.side.split("\n")[0];
});

await check("Country side: rural 617 of 671, urban 1,737 of 2,404; \"$180 million\" and \"$140 million\"", async () => {
  for (const url of ["/", "/?h=220071"]) {
    const { page } = await open(url);
    const t = await readCty(page);
    for (const s of ["617 of 671", "1,737 of 2,404", "2,354 of 3,075", "about $180 million a year less", "about $140 million a year more", "2,344 hospitals", "688", "Maryland",
      BASIS, "2,233 of 3,103", "2,875 hospitals with 100 or more Medicare cases"]) has([t.side], s, `#cty-side (${url})`);
    assert(!/\blose\b|\bgain\b/.test(t.side), `#cty-side (${url}) reads as realized loss or gain`);
    const rows = await page.locator("#cty-side tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.cells].map((c) => c.innerText.trim())));
    const row = (k) => rows.find((r) => r[0] === k) || [];
    assert(row("Rural")[1]?.startsWith("617 of 671") && row("Rural")[2] === "−0.61%", "rural row: " + JSON.stringify(row("Rural")));
    assert(row("Urban")[1]?.startsWith("1,737 of 2,404") && row("Urban")[2] === "−0.25%", "urban row: " + JSON.stringify(row("Urban")));
  }
  return "ok";
});

/**
 * The scatter's dot farthest from any other, so the nearest dot is the one aimed at, scrolled on screen: its
 * hospital and its page x, y. Never a hospital that is never featured.
 */
async function loneDot(page) {
  await page.locator("#chart").scrollIntoViewIfNeeded();
  const pick = await page.evaluate(() => {
    const all = [...document.querySelectorAll("#chart .dots circle")].map((c) => ({ ccn: c.dataset.ccn, x: +c.getAttribute("cx"), y: +c.getAttribute("cy") }));
    let best = null;
    for (const p of all) {
      let d = Infinity;
      for (const q of all) if (q !== p) d = Math.min(d, (p.x - q.x) ** 2 + (p.y - q.y) ** 2);
      if (!best || d > best.d) best = { ...p, d };
    }
    const box = document.querySelector("#chart svg").getBoundingClientRect();
    return { ccn: best.ccn, x: box.left + best.x, y: box.top + best.y };
  });
  const h = HOSPITALS.find((x) => x.ccn === pick.ccn);
  assert(!NEVER.test(h.name), "the test dot is a never-featured hospital");
  return { h, x: pick.x, y: pick.y };
}

await check("Country: hovering a dot shows its name, Escape hides it, clicking it chooses that hospital", async () => {
  const { page } = await open("/");
  const { h, ...pick } = await loneDot(page);
  await page.mouse.move(pick.x + 3, pick.y + 2);
  const tip = page.locator("#tip");
  await tip.waitFor({ state: "visible" });
  assert((await tip.innerText()).includes(h.name), "tooltip: " + await tip.innerText());
  await page.keyboard.press("Escape");
  await tip.waitFor({ state: "hidden" });
  await page.mouse.move(pick.x + 2, pick.y + 3);
  await page.mouse.click(pick.x + 2, pick.y + 3);
  await expectView(page, h.ccn, h.name, "after the click");
  const t = await readCty(page);
  assert(t.magenta.length === 1, `${t.magenta.length} magenta circles after the click`);
  return `${h.ccn}`;
});

await check("Country phone touch 400x860: tapping a dot chooses that hospital; the dek and tooltip say tap", async () => {
  const { page } = await open("/", { viewport: PHONE, hasTouch: true, isMobile: true });
  const { h, x, y } = await loneDot(page);
  await page.touchscreen.tap(x + 2, y + 2);
  await expectView(page, h.ccn, h.name, "after the tap");
  const t = await readCty(page);
  assert(t.magenta.length === 1, `${t.magenta.length} magenta circles after the tap`);
  const dek = await text(page, "#country .dek");
  assert(dek.includes("Click or tap a dot to choose it."), "dek: " + dek);
  // the tooltip a mouse sees says tap too
  const { page: desk } = await open("/");
  const d = await loneDot(desk);
  await desk.mouse.move(d.x + 2, d.y + 2);
  await desk.locator("#tip").waitFor({ state: "visible" });
  const tip = await desk.locator("#tip").innerText();
  assert(tip.includes("Click or tap to choose"), "tooltip: " + tip);
  return h.ccn;
});

await check("Country: a second pick moves the highlight without rebuilding the 3,075 dots", async () => {
  const { page } = await open("/?h=370100");
  await page.evaluate(() => { window.__dot = document.querySelector("#chart .dots circle"); window.__svg = document.querySelector("#chart svg"); });
  const before = (await readCty(page)).magenta[0];
  await page.locator('[data-pick][data-ccn="220071"]').click();
  await expectView(page, "220071", MGH, "after the pick");
  const same = await page.evaluate(() => window.__dot.isConnected && window.__dot === document.querySelector("#chart .dots circle") && window.__svg === document.querySelector("#chart svg"));
  assert(same, "the dots were rebuilt on a hospital change");
  const t = await readCty(page);
  assert(t.magenta.length === 1 && Math.abs(t.magenta[0][0] - before[0]) > 50, `highlight did not move: ${before} -> ${t.magenta}`);
  has(t.texts, MGH, "scatter");
  assert(!t.texts.includes(CHOCTAW), "Choctaw's label stayed");
  has([t.side], `${MGH} sits at CMI 2.75, right of the 1.91 crossing`, "#cty-side");
  return "ok";
});

await check("Country 010008: no CMS figure says so, and nothing is highlighted", async () => {
  const { page } = await open("/?h=010008");
  const t = await readCty(page);
  assert(!t.magenta.length, `${t.magenta.length} magenta circles`);
  has([t.side], "has no CMS figure, so it is not on the chart", "#cty-side");
  return "ok";
});

await check("Country phone 400x860: no overflow, every chart label on screen (370100, 220071, national)", async () => {
  const out = [];
  for (const ccn of ["370100", "220071", ""]) {
    const { page } = await open(at(ccn), { viewport: PHONE });
    const who = ccn || "national";
    assert(await fits(page), `${who}: page overflows`);
    const { sw, cw, off } = await fitsIn(page, "#country");
    assert(sw <= cw, `${who}: #country content ${sw}px in ${cw}px`);
    const t = await readCty(page);
    assert(t.dots === 3075, `${who}: ${t.dots} circles`);
    assert(!off.length, `${who}: labels off screen: ` + off.join(" | "));
    const h = await page.locator("#chart").evaluate((e) => e.clientHeight);
    assert(h >= 300, `${who}: chart only ${h}px tall`);
    out.push(`${who} ${Math.round(t.chartW)}x${h}`);
  }
  return out.join("; ");
});

await check("Country phone 400x860: the chosen hospital's labels stay inside the chart and clear of the y-axis title (a spread of hospitals)", async () => {
  const onChart = HOSPITALS.filter((h) => h.cmsPct !== null && h.cmi43 > 0);   // scatter.onChart: cmi43 is FY2026 CMI
  const spread = ["030101", "050040", "030119", "010006", "370100", "220071"].concat(onChart.filter((h, i) => i % 50 === 0).map((h) => h.ccn));
  const ccns = [...new Set(spread)].filter((c) => !NEVER.test(HOSPITALS.find((h) => h.ccn === c).name));
  const { page } = await open("/?h=" + ccns[0], { viewport: PHONE });
  const bad = [];
  for (const ccn of ccns) {
    if (hParam(page) !== ccn) await goTo(page, ccn);
    const r = await page.evaluate(() => {
      const svg = document.querySelector("#chart svg"), s = svg.getBoundingClientRect();
      const ax = [...svg.querySelectorAll("text.axis-title")].find((t) => t.getAttribute("transform")).getBoundingClientRect();
      const cross = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return [...svg.querySelectorAll("g.pick text.pick-label")].map((t) => {
        const b = t.getBoundingClientRect();
        const inside = b.left >= s.left - 0.5 && b.right <= s.right + 0.5 && b.top >= s.top - 0.5 && b.bottom <= s.bottom + 0.5;
        return { text: t.textContent, inside, axis: cross(b, ax), left: Math.round(b.left - s.left), top: Math.round(b.top - s.top) };
      });
    });
    if (r.length !== 2) bad.push(`${ccn}: ${r.length} labels`);
    for (const l of r) if (!l.inside || l.axis) bad.push(`${ccn} "${l.text}" at ${l.left},${l.top}${l.inside ? "" : " outside the svg"}${l.axis ? " over the axis title" : ""}`);
  }
  assert(!bad.length, `${bad.length} of ${ccns.length * 2} labels misplaced: ` + bad.slice(0, 6).join(" | "));
  return `${ccns.length} hospitals`;
});

for (const vp of [DESK, PHONE]) {
  await check(`Country ${vp.width}x${vp.height}: every hospital's labels stay inside the plot, clear of the pivot note, name and percent on one side`, async () => {
    const { page } = await open("/", { viewport: vp });
    const ccns = HOSPITALS.filter((h) => h.cmsPct !== null && h.cmi43 > 0 && !NEVER.test(h.name)).map((h) => h.ccn);
    const bad = await page.evaluate(async (ccns) => {
      const { go } = await import("/js/app.js");
      const cross = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      const out = [];
      for (const c of ccns) {
        await go(c, { push: false });
        const svg = document.querySelector("#chart svg");
        // the plot: the two washes, from the top of "rose" to the bottom of "fell"
        const up = svg.querySelector("rect.wash-up").getBBox(), dn = svg.querySelector("rect.wash-dn").getBBox();
        const note = svg.querySelector("text.note").getBBox(), cx = +svg.querySelector("g.pick circle.pick-ring").getAttribute("cx");
        // the name and the percent sit on the same side of the dot (a name too wide for either side is centered on it)
        const [n, v] = [...svg.querySelectorAll("g.pick text.pick-label")].map((t) => t.getBBox());
        const side = (b) => (b.x >= cx ? "right" : b.x + b.width <= cx ? "left" : "centered");
        if (side(n) !== "centered" && side(n) !== side(v)) out.push(`${c}: the name is ${side(n)} of the dot, the percent ${side(v)}`);
        for (const t of svg.querySelectorAll("g.pick text.pick-label")) {
          const b = t.getBBox(), at = `${c} "${t.textContent.slice(0, 24)}" at ${Math.round(b.x)},${Math.round(b.y)}`;
          if (b.x < up.x - 0.5 || b.x + b.width > up.x + up.width + 0.5 || b.y < up.y - 0.5 || b.y + b.height > dn.y + dn.height + 0.5) out.push(at + " outside the plot");
          if (cross(b, note)) out.push(at + " over the pivot note");
        }
      }
      return out;
    }, ccns);
    assert(!bad.length, `${bad.length} labels misplaced: ` + bad.slice(0, 6).join(" | "));
    return `${ccns.length} hospitals`;
  });
}

/* ---------- Task 9: Price your own discharges ---------- */

const MESSY_MIX = "MS-DRG,Cases\n291,100\n291,20\n4501 9\n\n077 5\n871 90 heart failure";
const HINT = "Copy the DRG and case-count columns from Excel and paste them here";
/** Type a mix into the paste box and price it; resolves once the result is drawn. */
async function priceIt(page, mix) {
  await page.locator("#mix").fill(mix);
  await page.locator("#price").click();
  await page.locator("#pres .p-res, #pres .warn").first().waitFor();
}
/** The paste result as drawn: its text, each movers table's rows (DRG, title, cases, weights) and its ladders. */
const readPres = async (page) => ({ ...await page.evaluate(() => {
  const pres = document.querySelector("#pres");
  const tables = [...pres.querySelectorAll("table.mvtab")].map((t) => [...t.tBodies[0].rows].map((tr) => ({
    code: tr.cells[0].innerText.trim(), title: tr.cells[1].innerText.trim(), n: tr.cells[2].innerText.trim(), w: tr.cells[3].innerText.trim() })));
  const dl = Object.fromEntries([...pres.querySelectorAll(".p-res dt")].map((dt) => [dt.innerText.trim(), dt.nextElementSibling.innerText.trim()]));
  return { text: pres.innerText, html: pres.innerHTML, tables, dl };
}), lads: await readLads(page, "#pres") });
const SAMPLE_FAMS = ["Heart failure and shock", "Septicemia or severe sepsis without MV >96 hours",
  "Major hip and knee joint replacement or reattachment of lower extremity", "Simple pneumonia and pleurisy", "Respiratory infections and inflammations"];

await check("Paste: the sample mix prints 1.5707 → 1.5653, −0.34%, its movers and the steps for its 5 families", async () => {
  const { page } = await open("/");
  await page.locator("#sample").click();
  await page.locator("#pres .p-res").waitFor();
  assert(await page.locator("#mix").inputValue() === SAMPLE, "the sample button did not fill the box");
  let p = await readPres(page);
  has([p.text], "−0.34%", "#pres");
  assert(!/v44\)? (MS-)?DRG numbers|reads FY2027/.test(p.text + await text(page, "#s-paste .dek")), "the paste section says it reads only FY2027 numbers");
  const dl = JSON.stringify(p.dl);
  assert(dl === '{"CMI, FY2026 table":"1.5707","CMI, FY2027 table":"1.5653","Cases priced":"365"}', "figures: " + dl);
  assert((await text(page, "#pres .pfig")).trim() === "−0.34%", "the big figure is not −0.34%");
  assert(!/skipped/i.test(p.text), "the sample mix reports skipped lines");
  const [down, up] = p.tables;
  assert(down && up, `${p.tables.length} movers tables`);
  assert(down.map((r) => r.code).join() === "291,193,871,189", "pulled down: " + down.map((r) => r.code).join());
  assert(up.map((r) => r.code).join() === "470,177", "pushed up: " + up.map((r) => r.code).join());
  assert(down[0].n === "120" && down[0].title.startsWith("Heart failure and shock with MCC") && down[0].w === "1.2838 to 1.2685", "291 row: " + JSON.stringify(down[0]));
  // the steps: the busiest four families drawn, the fifth drawn and shown by "Show all 5 families"
  assert(p.lads.map((l) => l.name).join("|") === SAMPLE_FAMS.slice(0, 4).join("|"), "ladders: " + p.lads.map((l) => l.name).join(" | "));
  assert(p.lads.every((l) => l.visible), "visible ladders: " + p.lads.map((l) => l.visible).join());
  assert((await page.locator("#pres button[data-toggle]").innerText()).trim() === "Show all 5 families", "the paste's Show all button");
  has([p.lads[0].label], "MCC step: 0.4069 weight, down from 0.4348; CC step: 0.3154 weight, up from 0.2830", "heart failure ladder");
  has([p.lads[1].label], "MCC step: 0.9254 weight, up from 0.9192", "sepsis ladder");
  await showAll(page, "#pres");
  p = await readPres(page);
  assert(p.lads.map((l) => l.name).join("|") === SAMPLE_FAMS.join("|"), "ladders after Show all: " + p.lads.map((l) => l.name).join(" | "));
  assert(p.lads.every((l) => l.visible), "Show all 5 families did not open the fifth");
  has([p.lads[4].label], "MCC step: 0.6348 weight, up from 0.5867", "respiratory infections ladder");
  assert(!/\bNaN\b|undefined|Infinity/.test(p.text), "junk in #pres");
  return "−0.34%, 4 down, 2 up, 5 ladders";
});

for (const vp of [DESK, PHONE]) {
  await check(`Paste ${vp.width}: the Excel hint sits beside the box`, async () => {
    const { page } = await open("/", { viewport: vp });
    const hint = page.locator("#s-paste").getByText(HINT);
    assert(await hint.count() === 1 && await hint.isVisible(), "hint not visible");
    const id = await page.locator("#mix").getAttribute("aria-describedby");
    assert(id && (await page.locator("#" + id).innerText()).includes(HINT), "the box is not described by the hint");
    return "ok";
  });
}

await check("Paste messy: header, blank line, 291 twice = 120, 4501 9 skipped and shown, ≈ on 077, no NaN", async () => {
  const { page } = await open("/");
  await priceIt(page, MESSY_MIX);
  const p = await readPres(page);
  const rows = p.tables.flat();
  const r291 = rows.find((r) => r.code === "291"), r077 = rows.find((r) => r.code === "077");
  assert(r291 && r291.n === "120", "291 row: " + JSON.stringify(r291));
  assert(r077 && r077.n === "5" && r077.w === "≈1.6648 to ≈1.6093", "077 row: " + JSON.stringify(r077));
  assert(p.dl["Cases priced"] === "125", "cases priced: " + p.dl["Cases priced"]);
  has([p.text], "Skipped 2 lines", "#pres");
  for (const line of ["4501 9", "871 90 heart failure"]) has([p.text], `“${line}”`, "#pres skipped list");
  assert(!p.text.includes("MS-DRG,Cases"), "the header row is listed as skipped");
  has([p.text], "≈ marks an estimated weight", "#pres");
  has([p.text], "DRG 077: Retired before FY2026", "#pres");
  assert(!/\bNaN\b|undefined|Infinity/.test(p.text + p.html), "junk in #pres");
  return p.text.split("\n").find((l) => l.startsWith("Skipped"));
});

await check("Paste: nothing readable, and DRGs with no weight, say so", async () => {
  const { page } = await open("/");
  await priceIt(page, "hello\nworld");
  let t = await text(page, "#pres");
  has([t], "No DRG and case count pairs found", "#pres (words)");
  has([t], "“world”", "#pres (words)");
  assert((await text(page, "#pres .warn b")).trim() === "No DRG and case count pairs found.", "words: lead");
  await priceIt(page, "999 5");
  t = await text(page, "#pres");
  const lead = (await text(page, "#pres .warn b")).trim();
  // the line was read right: no format instruction, and the DRG with no weight is named once
  assert(lead === "No weight in either table for DRG 999.", "999: lead reads " + lead);
  assert(!/like 291 120|Each line needs/.test(t), "999: tells the reader to fix a format that was right: " + t);
  assert(t.split("No weight in either table").length === 2, "999: says it more than once: " + t);
  await priceIt(page, "999 5\n998 4\nhello");
  t = await text(page, "#pres");
  assert((await text(page, "#pres .warn b")).trim() === "No weight in either table for DRGs 999 and 998.", "999 + 998: lead");
  has([t], "Skipped 1 line it could not read: “hello”", "#pres (999 + 998 + hello)");
  // a comma read as a thousands separator is priced and said back, never silent
  await priceIt(page, "871 1,234\n291 120,871");
  t = await text(page, "#pres");
  assert((await readPres(page)).dl["Cases priced"] === "122,105", "grouped counts: cases priced " + (await readPres(page)).dl["Cases priced"]);
  has([t], "Read a comma as a thousands separator in “871 1,234” (1,234 cases) and “291 120,871” (120,871 cases). If a comma there separates two columns, fix that line.", "#pres (grouped)");
  await priceIt(page, "291 10\n999 5");
  t = await text(page, "#pres");
  assert((await readPres(page)).dl["Cases priced"] === "10", "291 + 999: cases priced is not 10");
  has([t], "No weight in either table for DRG 999", "#pres (291 + 999)");
  assert(!/\bNaN\b|undefined|Infinity/.test(t), "junk in #pres");
  return "ok";
});

await check("Paste: no network request while pricing", async () => {
  const { page, log } = await open("/");
  await page.waitForLoadState("networkidle");
  const before = log.requests.length;
  await page.locator("#sample").click();
  await page.locator("#pres .p-res").waitFor();
  await priceIt(page, MESSY_MIX);
  // pricing runs in the click: by the frame after the result is drawn, any request it made has been sent
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
  const made = log.requests.slice(before);
  assert(!made.length, "requests while pricing: " + made.join(", "));
  return `${before} requests at load, 0 while pricing`;
});

await check("Paste: the result survives a hospital pick and Back", async () => {
  const { page } = await open("/");
  await page.locator("#sample").click();
  await page.locator("#pres .p-res").waitFor();
  await page.locator('[data-pick][data-ccn="220071"]').click();
  await expectView(page, "220071", MGH, "after the pick");
  has([await text(page, "#pres")], "1.5653", "#pres after the pick");
  assert(await page.locator("#mix").inputValue() === SAMPLE, "the box was cleared by the pick");
  await page.goBack();
  await expectView(page, null, null, "back");
  has([await text(page, "#pres")], "−0.34%", "#pres after Back");
  return "ok";
});

await check("Paste phone 400x860: sample and messy results fit, no page overflow", async () => {
  const { page } = await open("/", { viewport: PHONE });
  const out = [];
  for (const [what, mix] of [["sample", SAMPLE], ["messy", MESSY_MIX]]) {
    await priceIt(page, mix);
    assert(await fits(page), `${what}: page overflows`);
    const { sw, cw, off } = await fitsIn(page, "#s-paste");
    assert(sw <= cw, `${what}: #s-paste content ${sw}px in ${cw}px`);
    assert(!off.length, `${what}: ladder labels off screen: ` + off.slice(0, 5).join(" | "));
    out.push(`${what} ${sw} <= ${cw}`);
  }
  return out.join("; ");
});

/* ---------- every MS-DRG (#s-drgs) ---------- */
const DRG_N = Object.keys(DRGS).length;   // 791: every row CMS lists in either table
const BAND = "rgb(230, 240, 251)";   // --band, #e6f0fb: an October reset
/** The table's drawn rows (not the detail rows) and its count line. */
const readDt = (page) => page.evaluate(() => ({
  count: document.querySelector("#dn").textContent.trim(),
  rows: [...document.querySelectorAll("#dt tbody tr.r")].map((tr) => ({ code: tr.cells[0].innerText.trim(),
    title: tr.cells[1].innerText.trim(), cells: [...tr.cells].map((c) => c.innerText.trim()) })),
}));
async function searchDrgs(page, q) {
  await page.locator("#dq").fill(q);
  await page.waitForFunction((q) => document.querySelector("#dt").dataset.q === q, q);
}
/** Open DRG `code`'s row (it must be drawn) and return its detail row's text. */
async function openDrg(page, code) {
  const btn = page.locator(`#dt tr.r[data-c="${code}"] .rowbtn`);
  await btn.click();
  assert(await btn.getAttribute("aria-expanded") === "true", `${code}: aria-expanded is not true`);
  const det = page.locator("#" + await btn.getAttribute("aria-controls"));
  assert(await det.isVisible(), `${code}: the detail row is not shown`);
  return det;
}

await check("DRG table: \"sepsis\" filters to 870-872 and the count says 3; numbers search too", async () => {
  const { page } = await open("/");
  let t = await readDt(page);
  assert(t.count === `${DRG_N} of ${DRG_N} DRGs`, "unfiltered count: " + t.count);
  assert(await page.locator('label[for="dq"]').count() === 1, "the search box has no label");
  assert(await page.locator("#dn").getAttribute("aria-live") === "polite", "the count is not a polite live region");
  await searchDrgs(page, "sepsis");
  t = await readDt(page);
  assert(t.rows.map((r) => r.code).join() === "870,871,872", "sepsis rows: " + t.rows.map((r) => r.code).join());
  assert(t.rows.every((r) => /sepsis/i.test(r.title)), "a row's title lacks sepsis");
  assert(t.count === `3 of ${DRG_N} DRGs`, "sepsis count: " + t.count);
  await searchDrgs(page, "871");
  t = await readDt(page);
  assert(t.rows.map((r) => r.code).join() === "871" && t.count === `1 of ${DRG_N} DRGs`, "871: " + JSON.stringify(t));
  const r871 = t.rows[0].cells;
  assert(r871.slice(2).join("|") === "1.9425|4.8|−0.54%|1.9320|4.8|593,267", "871 cells: " + r871.join("|"));
  await searchDrgs(page, "77");
  t = await readDt(page);
  assert(t.rows[0].code === "077" && t.rows.slice(1).every((r) => r.code.startsWith("77")), "77: " + t.rows.map((r) => r.code).join());
  await searchDrgs(page, "96");   // numbers first (096, the 960s), then the ">96 hours" titles
  t = await readDt(page);
  const byNum = t.rows.filter((r) => r.code.startsWith("96") || r.code === "096"), rest = t.rows.slice(byNum.length);
  assert(byNum.length && ["870", "871", "872"].every((c) => rest.some((r) => r.code === c)) && rest.every((r) => r.title.includes("96")),
    "96: " + t.rows.map((r) => r.code).join());
  await searchDrgs(page, "");
  await page.locator("#dall").click();
  t = await readDt(page);
  assert(t.rows.length === DRG_N && !(await text(page, "#dmore")).trim(), `Show all drew ${t.rows.length} rows`);
  assert(await page.evaluate(() => document.activeElement.closest("tr.r")?.dataset.c) === t.rows[50].code, "focus did not move to the first new row");
  await searchDrgs(page, "zzzz");
  t = await readDt(page);
  assert(t.count === `0 of ${DRG_N} DRGs` && (await text(page, "#dt tbody")).includes("No DRG matches"), "no match: " + t.count);
  const head = await page.locator("#dt thead th").allInnerTexts();
  assert(head[7].trim() === "FY2025 Medicare cases", "cases header: " + head[7]);
  return "sepsis 3, 871 1, 77 and 077, 96 by title";
});

await check("DRG table: after Show all and a scroll inside it, a new search shows its best match at the top", async () => {
  const { page } = await open("/");
  await page.locator("#dall").click();
  await page.waitForFunction(() => !document.querySelector("#dall"));
  const wrap = page.locator("#s-drgs .table-wrap");
  await wrap.scrollIntoViewIfNeeded();
  await wrap.evaluate((w) => { w.scrollTop = 4000; });
  assert(await wrap.evaluate((w) => w.scrollTop) > 1000, "the wrap did not scroll");
  await searchDrgs(page, "96");
  const r = await page.evaluate(() => {
    const w = document.querySelector("#s-drgs .table-wrap"), tr = document.querySelector("#dt tbody tr.r");
    const a = w.getBoundingClientRect(), b = tr.getBoundingClientRect(), head = document.querySelector("#dt thead").getBoundingClientRect();
    return { code: tr.dataset.c, top: b.top, bottom: b.bottom, wTop: a.top, wBottom: a.bottom, headBottom: head.bottom, st: w.scrollTop };
  });
  assert(r.code === "096", "first row " + r.code);
  assert(r.top >= Math.max(r.wTop, r.headBottom) - 0.5 && r.bottom <= r.wBottom + 0.5,
    `096 is not visible inside the wrap: row ${Math.round(r.top)}-${Math.round(r.bottom)}, wrap ${Math.round(r.wTop)}-${Math.round(r.wBottom)}, scrollTop ${r.st}`);
  return `scrollTop ${r.st}`;
});

await check("DRG table: the change column is the one colored gutter, pale blue, with signed percents", async () => {
  const { page } = await open("/");
  await page.mouse.move(0, 0);
  const g = await page.evaluate(() => {
    const bg = (el) => getComputedStyle(el).backgroundColor;
    const head = [...document.querySelectorAll("#dt thead th")];
    const rows = [...document.querySelectorAll("#dt tbody tr.r")];
    return {
      gutHead: head.map((th, i) => th.classList.contains("gut") ? i : -1).filter((i) => i >= 0),
      headBg: head.map(bg),
      gutCol: rows.map((tr) => [...tr.cells].findIndex((td) => td.classList.contains("gut"))),
      gutBg: rows.map((tr) => bg(tr.querySelector("td.gut"))),
      otherBg: [...new Set(rows.flatMap((tr) => [...tr.cells].filter((td) => !td.classList.contains("gut")).map(bg)))],
      gutText: rows.map((tr) => tr.querySelector("td.gut").innerText.trim()),
      n: rows.length,
    };
  });
  assert(g.n >= 50, `${g.n} rows drawn`);
  assert(g.gutHead.join() === "4", "gutter header columns: " + g.gutHead.join());
  assert(g.headBg[4] === BAND, "gutter header background " + g.headBg[4]);
  assert(g.headBg.filter((b, i) => i !== 4).every((b) => b !== BAND), "another header is pale blue");
  assert(g.gutCol.every((i) => i === 4), "gutter cells not all in column 5");
  assert(g.gutBg.every((b) => b === BAND), "gutter cell backgrounds: " + [...new Set(g.gutBg)].join());
  assert(g.otherBg.every((b) => b === "rgba(0, 0, 0, 0)"), "other cells are colored: " + g.otherBg.join());
  const bad = g.gutText.filter((t) => !/^≈?([+−]\d+\.\d\d|0\.00)%$/.test(t));
  assert(!bad.length, "gutter text not a signed percent: " + bad.slice(0, 5).join(", "));
  assert(g.gutText.some((t) => t.includes("+")) && g.gutText.some((t) => t.includes("−")), "no sign variety in the gutter");
  return `${g.n} rows, all ${BAND}`;
});

await check("DRG table: opening 871 shows its family's ladder with the 871/872 step; 870 (no family) a plain line", async () => {
  const { page } = await open("/");
  await searchDrgs(page, "sepsis");
  assert(await page.locator("#dt tr.det").count() === 0, "detail rows are drawn before any row is opened");
  const det = await openDrg(page, "871");
  const lad = det.locator("article.lad");
  assert(await lad.count() === 1, `${await lad.count()} ladders in 871's row`);
  assert((await lad.locator("h3").innerText()).trim() === "Septicemia or severe sepsis without MV >96 hours", "ladder name");
  has([await lad.locator("svg").getAttribute("aria-label")], "MCC step: 0.9254 weight, up from 0.9192", "871 ladder");
  const t = await det.innerText();
  has([t], "MCC step, DRG 871 over 872: 0.9192 to 0.9254 (+0.0062)", "871 detail");
  const gut = await det.locator("td.gut").evaluate((td) => getComputedStyle(td).backgroundColor);
  assert(gut === BAND, "the gutter breaks in the detail row: " + gut);
  const d870 = await openDrg(page, "870");
  assert(await d870.locator("article.lad").count() === 0, "870 draws a ladder");
  has([await d870.innerText()], "No severity split", "870 detail");
  // closing it again, and opening it once more, reuses the one detail row
  await page.locator('#dt tr.r[data-c="871"] .rowbtn').click();
  assert(!(await det.isVisible()), "871 did not close");
  await openDrg(page, "871");
  assert(await page.locator("#dt tr.det").count() === 2, `${await page.locator("#dt tr.det").count()} detail rows for two opened DRGs`);
  return "ok";
});

await check("DRG table: estimated rows carry ≈ and say why; no \"est.\" anywhere on the page", async () => {
  const { page } = await open("/?h=220071");
  await searchDrgs(page, "pacemaker");
  const t = await readDt(page);
  const r258 = t.rows.find((r) => r.code === "258"), r210 = t.rows.find((r) => r.code === "210");
  // 258 was deleted for FY2027: its FY2027 weight and GMLOS are estimated; 210 is new: its FY2026 side is
  assert(r258 && r258.cells.slice(2, 7).join("|") === "3.1421|5.4|≈−0.45%|≈3.1280|≈5.3", "258: " + r258?.cells.join("|"));
  assert(r210 && r210.cells.slice(2, 7).join("|") === "≈3.2787|≈5.5|≈−0.45%|3.2640|5.4", "210: " + r210?.cells.join("|"));
  const plain = t.rows.filter((r) => !["210", "211", "258", "259", "260", "261", "262"].includes(r.code));
  assert(plain.every((r) => !r.cells.join("").includes("≈")), "≈ on a published row");
  has([await (await openDrg(page, "258")).innerText()], "Deleted for FY2027", "258 detail");
  const dek = await text(page, "#s-drgs .dek");
  has([dek], "≈ marks", "the table's intro");
  has([dek], "Cases are CMS's national count of FY2025 Medicare claims grouped under the FY2027 MS-DRGs. A DRG deleted for FY2027 shows its count under the FY2026 MS-DRGs.", "the table's intro");
  // no sentence in the intro runs past 30 words
  const long = dek.split(/(?<=\.)\s+/).filter((x) => x.split(/\s+/).length > 30);
  assert(!long.length, "a long sentence in the table's intro: " + long.join(" | "));
  // 258 (deleted for FY2027) shows its FY2026-grouper count; 210 (new) its FY2027 one
  assert(r258.cells[7] === "35" && r210.cells[7] === "2,944", `cases: 258 ${r258.cells[7]}, 210 ${r210.cells[7]}`);
  await priceIt(page, MESSY_MIX);   // the paste tables hold 077, an estimate
  const html = await page.evaluate(() => document.documentElement.outerHTML);
  const body = await text(page);
  assert(!/\best\./i.test(body) && !/\best\./i.test(html), "\"est.\" on the page: " + (html.match(/.{40}\best\..{20}/i) || [""])[0]);
  assert(await page.locator(".est").count() === 0, "an .est tag remains");
  // #s-movers shows MGH's estimated 460 and 454 with ≈, and says what ≈ means (the landing check: no ≈, no key)
  const sm = await text(page, "#s-movers");
  assert(/≈\d/.test(sm) && sm.includes(EST_KEY), "#s-movers shows ≈ without its key: " + (sm.match(/.{30}≈.{10}/) || [""])[0]);
  const tip = await page.locator("#movers tr[title]").first().getAttribute("title");
  assert(tip && / to /.test(tip), "the #movers tooltip: " + tip);
  return "258 and 210 ok; " + tip;
});

await check("DRG table: a hospital pick does not rebuild it; an open row stays open", async () => {
  const { page } = await open("/?h=370100");
  await searchDrgs(page, "sepsis");
  await openDrg(page, "871");
  await page.evaluate(() => { window.__row = document.querySelector('#dt tr.r[data-c="871"]'); });
  await page.locator('[data-pick][data-ccn="220071"]').click();
  await expectView(page, "220071", MGH, "after the pick");
  const same = await page.evaluate(() => window.__row.isConnected && window.__row === document.querySelector('#dt tr.r[data-c="871"]'));
  assert(same, "the DRG table was rebuilt on a hospital pick");
  assert(await page.locator('#dt tr.r[data-c="871"] .rowbtn').getAttribute("aria-expanded") === "true", "871 closed on the pick");
  assert(await page.locator("#dq").inputValue() === "sepsis", "the DRG search was cleared");
  return "ok";
});

await check("DRG table: an open row stays open through a new search that still shows it, and closes once one drops it", async () => {
  const { page } = await open("/");
  await searchDrgs(page, "sepsis");
  await openDrg(page, "871");
  const state = () => page.evaluate(() => {
    const btn = document.querySelector('#dt tr.r[data-c="871"] .rowbtn'), det = document.getElementById("dd-871");
    return btn ? `${btn.getAttribute("aria-expanded")}/${det ? (det.hidden ? "hidden" : "shown") : "none"}` : "gone";
  });
  for (const q of ["87", "septicemia", "871"]) {
    await searchDrgs(page, q);
    assert(await state() === "true/shown", `"${q}": 871 reads ${await state()}`);
  }
  assert(await page.locator("#dd-871 article.lad").count() === 1, "the reopened detail row has no ladder");
  await page.locator('#dt tr.r[data-c="871"] .rowbtn').click();   // closed by the reader: stays closed
  await searchDrgs(page, "87");
  assert(await state() === "false/none", "a closed 871 came back open: " + await state());
  await openDrg(page, "871");
  await searchDrgs(page, "heart");   // 871 drops out of the results
  await searchDrgs(page, "871");
  assert(await state() === "false/none", "871 reopened after a search that dropped it: " + await state());
  return "ok";
});

await check("DRG table phone 400x860: the table scrolls inside .table-wrap, no page overflow", async () => {
  const { page } = await open("/?h=370100", { viewport: PHONE });
  await searchDrgs(page, "sepsis");
  await openDrg(page, "871");
  assert(await fits(page), "the page overflows");
  const { sw, cw } = await fitsIn(page, "#s-drgs .table-wrap");
  assert(sw > cw, `the table does not scroll inside .table-wrap (${sw} in ${cw})`);
  const s = await fitsIn(page, "#s-drgs");
  assert(s.sw <= s.cw, `#s-drgs content ${s.sw}px in ${s.cw}px`);
  return `${sw}px table in ${cw}px`;
});

/* ---------- Task 11: sources, footer, share image, 404 ---------- */

const repoFile = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
/** [id, url] for every file the pipeline downloads: pipeline/sources.py, the list fetch.py reads (the lock file
 *  holds only each id's hash and date). */
const SOURCES = JSON.parse(execFileSync("python3", ["-c", "import json, sources; print(json.dumps([s[:2] for s in sources.SOURCES]))"],
  { cwd: repoFile("pipeline"), encoding: "utf8" }));

await check("Sources: #sources links every file the pipeline downloads and states the limits", async () => {
  const { page } = await open("/");
  const hrefs = await page.locator("#sources a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  const lock = JSON.parse(fs.readFileSync(repoFile("data/sources.lock.json"), "utf8"));
  for (const [id, url] of SOURCES) {
    assert(lock[id], `${id} has no hash in data/sources.lock.json`);
    assert(hrefs.includes(url), `#sources does not link ${id}: ${url}`);
  }
  const t = (await text(page, "#sources")).replace(/\s+/g, " ");
  for (const s of ["FY2027 IPPS final rule", "Table 5", "impact file", "Medicare Inpatient Hospitals by Provider and Service",
    "depends on the conditions documented and coded", "base payment before IME, DSH, outliers and other add-ons: an estimate", "at that rate without CMS's MS-DRG budget-neutrality factors", "Maryland's hospitals are not paid under the IPPS", "does not by itself hold payment level",
    "an estimate, not a payment forecast"]) {
    assert(t.includes(s), `#sources lacks "${s}"`);
  }
  // the grade thresholds in the copy are report.js's
  const { TH } = await import("../site/js/report.js");
  const share = { 0.5: "half", 0.25: "a quarter" };
  const grades = [0, 1].map((i) => `${(TH.dd[i] * 100).toFixed(2)} percentage points.*${share[TH.cov[i]]} of.*${Math.round(TH.gap[i] * 100)}%`);
  assert(new RegExp(grades.join(".*")).test(t), "#sources: the grade thresholds do not match report.js TH");
  assert(!NEVER.test(t), "#sources names a hospital it must not");
  return `${SOURCES.length} files linked`;
});

await check("Grouper said once: \"grouper\" is in the visible text once on landing and once on 370100, in #answer", async () => {
  const out = [];
  for (const url of ["/", "/?h=370100"]) {
    const { page } = await open(url);
    const all = [...(await text(page)).matchAll(/[^.\n]*grouper[^.\n]*/gi)].map((m) => m[0].trim());
    assert(all.length === 1, `${url}: "grouper" ${all.length} times: ${JSON.stringify(all)}`);
    assert((await text(page, "#answer")).includes(all[0]), `${url}: the one mention is not in #answer`);
    out.push(url);
  }
  return out.join(", ");
});

/** The footer's four items, in order: [exact text, its one link or null]. */
const FOOT = [["Built by Dalton Haslam, MD, MBA", "https://www.linkedin.com/in/dalton-haslam"], ["Built with Claude Code", null],
  ["More Medicare payment explainers", "https://paidandpenalized.org"], ["Send feedback", FEEDBACK_URL]];
async function footer(page) {
  const items = await page.locator("footer.foot .foot-i").evaluateAll((els) => els.map((e) => ({
    text: e.textContent.replace(/\s+/g, " ").trim(),
    hrefs: (e.matches("a") ? [e] : [...e.querySelectorAll("a")]).map((a) => a.getAttribute("href")),
  })));
  assert(items.length === FOOT.length, `footer has ${items.length} items: ${JSON.stringify(items.map((i) => i.text))}`);
  FOOT.forEach(([want, href], i) => {
    assert(items[i].text === want, `footer item ${i + 1} reads "${items[i].text}", not "${want}"`);
    assert(JSON.stringify(items[i].hrefs) === JSON.stringify(href ? [href] : []), `footer item "${want}" links ${JSON.stringify(items[i].hrefs)}`);
  });
}

await check("Footer: four items with exact text and links; the byline is at the top", async () => {
  const { page } = await open("/");
  await footer(page);
  const by = page.locator("header.top .byline");
  assert((await by.innerText()).trim() === FOOT[0][0], "top byline: " + await by.innerText());
  assert(await by.locator("a").getAttribute("href") === FOOT[0][1], "top byline link");
  return "ok";
});

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file) {
  const b = fs.readFileSync(file);
  assert(b.toString("latin1", 1, 4) === "PNG" && b.toString("latin1", 12, 16) === "IHDR", file + " is not a PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

await check("Share image: og:image and twitter:image are /og.png at 1200x630; the alt text describes the national finding", async () => {
  const { page } = await open("/");
  const meta = (sel) => page.locator(`meta[${sel}]`).getAttribute("content");
  for (const sel of ['property="og:image"', 'name="twitter:image"']) {
    const u = new URL(await meta(sel));
    assert(u.origin === SITE_URL && u.pathname === "/og.png", `${sel} is ${u}`);
  }
  const [w, h] = pngSize(repoFile("site/og.png"));
  assert(w === 1200 && h === 630, `site/og.png is ${w}x${h}`);
  for (const sel of ['property="og:image:alt"', 'name="twitter:image:alt"']) {
    const alt = await meta(sel) || "";
    for (const s of ["2,354 of 3,075", "−0.33%", "1.91"]) assert(alt.includes(s), `${sel} lacks "${s}": ${alt}`);
    assert(!/\bwall\b/i.test(alt) && !NEVER.test(alt), `${sel}: ${alt}`);
  }
  // tools/og.html renders the image: every file it loads exists, and it names no hospital
  const og = fs.readFileSync(repoFile("tools/og.html"), "utf8");
  assert(!NEVER.test(og), "tools/og.html names a hospital it must not");
  const refs = [...og.matchAll(/(?:from |href=|src=|url\()"(\.\.\/[^"]+)"/g)].map((m) => m[1]);
  assert(refs.length, "tools/og.html loads nothing from ../site/");
  for (const r of refs) assert(fs.existsSync(repoFile("tools/" + r)), "tools/og.html loads a missing file: " + r);
  return `${w}x${h}`;
});

await check("404: 404.html renders in the October shell with no console errors; an unknown path gets it (desk, phone)", async () => {
  for (const vp of [DESK, PHONE]) {
    const { page } = await open("/404.html", { viewport: vp, wait: false });
    await page.evaluate(() => document.fonts.ready);
    assert((await text(page, "h1")).trim() === "There is no page at this address", "h1: " + await text(page, "h1"));
    assert(await page.locator('meta[name="theme-color"]').getAttribute("content") === "#ffffff", "theme-color is not white");
    const look = await page.evaluate(() => ({
      bg: getComputedStyle(document.body).backgroundColor,
      h1: getComputedStyle(document.querySelector("h1")).fontFamily,
      text: getComputedStyle(document.body).fontFamily,
      top: getComputedStyle(document.querySelector("header.top")).borderBottomStyle,
      fonts: [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, "")),
    }));
    assert(look.bg === "rgb(255, 255, 255)", "background " + look.bg);
    assert(/^"?Spectral/.test(look.h1) && /^"?Karla/.test(look.text), `fonts ${look.h1} / ${look.text}`);
    assert(look.fonts.includes("Spectral") && look.fonts.includes("Karla"), "fonts loaded: " + look.fonts.join(", "));
    assert(look.top === "solid", "the shell's header is unstyled");
    assert(await page.locator('header.top a.brand[href="/"]').count() === 1, "no brand link home");
    assert(await page.locator('main a[href="/"]').count() >= 1, "no link to the home page in main");
    assert(await fits(page), `404 overflows at ${vp.width}`);
    await footer(page);
  }
  // an unknown, nested path: status 404 with the same page, and every file it loads arrives (the document's own
  // 404 is the one console error expected)
  const got = [];
  const { page } = await open("/no/such/page", { wait: false, allowConsole: [/status of 404/],
    setup: (p) => p.on("response", (r) => got.push([new URL(r.url()).pathname, r.status()])) });
  await page.evaluate(() => document.fonts.ready);
  assert(JSON.stringify(got[0]) === JSON.stringify(["/no/such/page", 404]), "first response: " + JSON.stringify(got[0]));
  const bad = got.slice(1).filter(([p, s]) => s !== 200 && !p.startsWith("/_vercel/insights/"));
  assert(!bad.length, "files that did not load: " + JSON.stringify(bad));
  assert((await text(page, "h1")).trim() === "There is no page at this address", "unknown path h1: " + await text(page, "h1"));
  return `${got.length - 1} files loaded under an unknown path`;
});

/* ============================== end CHECKS ============================== */

await finish();
