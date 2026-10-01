import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE || "http://127.0.0.1:3000";
const OUT = process.env.OUT || fileURLToPath(new URL("./out/shots/", import.meta.url));
const PREFIX = process.env.PREFIX || "before";
mkdirSync(OUT, { recursive: true });

const ROUTES = [
  ["/dashboard", "dashboard"],
  ["/sources", "sources"],
  ["/leads", "leads"],
  ["/pipeline", "pipeline"],
  ["/campaigns", "campaigns"],
  ["/analytics", "analytics"],
  ["/settings", "settings"],
];

const errors = [];

// 1. login page (unauthenticated)
{
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`login: ${e.message}`));
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.screenshot({ path: `${OUT}/${PREFIX}-00-login.png`, fullPage: true });
  await browser.close();
}

// 2. authenticated pages
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const res = await ctx.request.post(`${BASE}/api/login`, { data: { password: "devpass" } });
if (!res.ok()) throw new Error(`login failed: ${res.status()} ${await res.text()}`);

const page = await ctx.newPage();
page.on("pageerror", (e) => errors.push(`nav: ${e.message}`));
const onConsole = (m) => { if (m.type() === "error") errors.push(`console: ${m.text()}`); };
page.on("console", onConsole);

let i = 1;
for (const [route, name] of ROUTES) {
  await page.goto(`${BASE}${route}`, { waitUntil: "networkidle", timeout: 60000 });
  await page.waitForTimeout(1200); // hydration + data polls
  await page.screenshot({ path: `${OUT}/${PREFIX}-${String(i).padStart(2, "0")}-${name}.png`, fullPage: true });
  i++;
}

// 3. first lead detail if any exist
await page.goto(`${BASE}/leads`, { waitUntil: "networkidle", timeout: 60000 });
const firstLead = page.locator('a[href^="/leads/"]').first();
if (await firstLead.count()) {
  await firstLead.click();
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${OUT}/${PREFIX}-${String(i).padStart(2, "0")}-lead-detail.png`, fullPage: true });
}

// 4. 404 page (themed not-found boundary)
{
  // the deliberate 404 navigation logs Chromium's expected "Failed to load resource" console error
  page.off("console", onConsole);
  const notFound = await page.goto(`${BASE}/no-such-page`, { waitUntil: "networkidle", timeout: 60000 });
  if (!notFound || notFound.status() !== 404) throw new Error(`expected 404 status, got ${notFound?.status()}`);
  const body = await page.textContent("body");
  if (!body.includes("Page not found")) throw new Error("404 page missing 'Page not found' copy");
  i += 1;
  await page.screenshot({ path: `${OUT}/${PREFIX}-${String(i).padStart(2, "0")}-not-found.png`, fullPage: true });
}

await browser.close();
console.log("SHOTS DONE. pageerrors/console-errors:", errors.length ? JSON.stringify(errors, null, 2) : "none");
