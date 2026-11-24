// Screenshot a local page with the installed Chrome.
//   node tools/shot.mjs <url> <out.png> [width=1280] [height=900] [--full] [--wait=ms] [--click=css] [--type=css::text] [--dark] [--scroll=px] [--sel=css]
import { chromium } from "playwright-core";
const [url, out, ...rest] = process.argv.slice(2);
const nums = rest.filter((a) => /^\d+$/.test(a)).map(Number);
const opt = (k) => (rest.find((a) => a.startsWith("--" + k + "=")) || "").split("=").slice(1).join("=");
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: nums[0] || 1280, height: nums[1] || 900 },
  colorScheme: rest.includes("--dark") ? "dark" : "light", deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
page.on("pageerror", (e) => errors.push(String(e)));
page.on("requestfailed", (r) => errors.push("failed: " + r.url()));
await page.goto(url, { waitUntil: "networkidle" });
if (opt("type")) { const [sel, text] = opt("type").split("::"); await page.fill(sel, ""); await page.type(sel, text, { delay: 20 }); }
if (opt("click")) await page.click(opt("click"));
if (opt("scroll")) await page.evaluate((y) => window.scrollTo(0, y), Number(opt("scroll")));
if (opt("sel")) await page.evaluate((q) => { const el = document.querySelector(q); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 20); }, opt("sel"));
await page.waitForTimeout(Number(opt("wait") || 400));
await page.screenshot({ path: out, fullPage: rest.includes("--full") });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log(JSON.stringify({ out, overflowX: overflow, errors }));
await browser.close();
