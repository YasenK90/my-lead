import { chromium } from "playwright";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = `${HERE}out/`;
mkdirSync(OUT_DIR, { recursive: true });

const BASE = "http://127.0.0.1:3000";
const RUN = "r" + Date.now();
const FIXTURE_PORT = 19002;
// The scraper runs in the compose bridge network, so it cannot reach the host's
// 127.0.0.1 — bind the fixture to the docker gateway instead (host-local only).
const GATEWAY =
  execFileSync(
    "docker",
    ["network", "inspect", "sol-monitor_default", "-f", "{{(index .IPAM.Config 0).Gateway}}"],
    { encoding: "utf8" },
  ).trim() || "172.25.0.1";
const DRAFT_SUBJECT = "Quick question for your team";
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });

const fixtureHtml = `<!DOCTYPE html>
<html><head><title>Fixture Labs</title></head><body>
<h1>Fixture Labs team</h1>
<ul>
<li><a href="mailto:maya.${RUN}@fixture.test">Maya Chen</a> — VP Engineering</li>
<li><a href="mailto:leo.${RUN}@fixture.test">Leo Park</a> — Head of Growth</li>
</ul>
<p>General inbox: hello.${RUN}@fixture.test</p>
</body></html>`;

const fixture = createServer((req, res) => {
  if (req.url.startsWith("/robots.txt")) {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("User-agent: *\nAllow: /\n");
    return;
  }
  res.writeHead(200, { "Content-Type": "text/html" });
  res.end(fixtureHtml);
});
await new Promise((resolve) => fixture.listen(FIXTURE_PORT, GATEWAY, resolve));

execFileSync("docker", [
  "exec",
  "sol-monitor-postgres-1",
  "psql",
  "-U",
  "leadgen",
  "-d",
  "leadgen",
  "-c",
  `DELETE FROM "Suppression" WHERE email LIKE '%@fixture.test'; DELETE FROM "Lead" WHERE email LIKE '%@fixture.test';`,
]);

const browser = await chromium.launch();
const page = await browser.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e)));

const body = () => page.textContent("body");
const waitText = (re, timeout = 30000) =>
  page.waitForFunction(
    (rx) => new RegExp(rx).test(document.body.textContent ?? ""),
    re.source,
    { timeout },
  );
const waitTextReload = async (re, timeout, interval = 5000) => {
  const deadline = Date.now() + timeout;
  let lastErr = "";
  while (Date.now() < deadline) {
    try {
      if (new RegExp(re.source).test((await body()) ?? "")) return true;
      // Right after reload() the body is only the SSR shell ("Loading lead…");
      // sample the hydrated DOM for up to `interval` before forcing another reload,
      // otherwise every check lands in the shell window and never matches.
      await page.waitForFunction(
        (rx) => new RegExp(rx).test(document.body.textContent ?? ""),
        re.source,
        { timeout: Math.max(1000, Math.min(interval, deadline - Date.now())) },
      );
      return true;
    } catch (e) {
      lastErr = String(e);
    }
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => {});
  }
  throw new Error(`waitTextReload ${re} timed out after ${timeout}ms ${lastErr}`);
};

const leadEmail = `maya.${RUN}@fixture.test`;
let text = "";

try {
  // ── login ──────────────────────────────────────────────────────────────
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle", timeout: 90000 });
  const loginResponse = page.waitForResponse(
    (r) => r.url().includes("/api/login") && r.request().method() === "POST",
    { timeout: 20000 },
  );
  await page.fill('input[type="password"]', "devpass");
  await page.click('button[type="submit"]');
  check("login", (await loginResponse).status() === 200);
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });

  const smtpTest = await page.evaluate(async () =>
    (
      await fetch("/api/settings/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "smtp" }),
      })
    ).json(),
  );
  const imapTest = await page.evaluate(async () =>
    (
      await fetch("/api/settings/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "imap" }),
      })
    ).json(),
  );
  check("settings SMTP test OK", smtpTest.ok === true, smtpTest.error ?? smtpTest.message ?? "");
  check("settings IMAP test OK", imapTest.ok === true, imapTest.error ?? imapTest.message ?? "");

  // ── scrape (fixture mode) ─────────────────────────────────────────────
  await page.goto(`${BASE}/sources`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await waitText(/Adapter/, 90000);
  const jobRows = page
    .locator("section", { has: page.locator('header:text-is("Jobs")') })
    .locator("ul > li");
  const rowsBefore = await jobRows.count();
  await page.getByLabel("Adapter").selectOption("company_crawl");
  await page.getByLabel("Start URL").fill(`http://${GATEWAY}:${FIXTURE_PORT}/`);
  await page.getByRole("button", { name: "Run scrape" }).click();
  await page.waitForFunction(
    (n) => {
      const sec = [...document.querySelectorAll("section")].find(
        (s) => s.querySelector("header")?.textContent?.trim() === "Jobs",
      );
      const ul = sec?.querySelector("ul");
      return ul ? ul.querySelectorAll(":scope > li").length > n : false;
    },
    rowsBefore,
    { timeout: 90000 },
  );
  check("scrape job row appeared", true);
  await jobRows
    .first()
    .locator("span", { hasText: /^DONE$/ })
    .waitFor({ timeout: 90000 });
  check("scrape job DONE", true);
  const logSection = page.locator("section", {
    has: page.locator('header:text-is("Log")'),
  });
  await logSection
    .locator("li", { hasText: "ingested: 3 created" })
    .waitFor({ timeout: 30000 });
  check("3 leads ingested", true);

  // ── lead detail: enrich + score ───────────────────────────────────────
  await page.goto(`${BASE}/leads`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await waitText(new RegExp(`${RUN}@fixture\\.test`), 90000);
  await page
    .locator("tr", { hasText: leadEmail })
    .getByRole("link")
    .first()
    .click();
  await waitText(/DISCOVERED/, 60000);
  check("new lead starts DISCOVERED", true);

  await page.getByRole("button", { name: "Enrich", exact: true }).click();
  await waitTextReload(/ENRICHED/, 60000, 3000);
  text = (await body()) ?? "";
  check("enrich → ENRICHED", true);
  check("enrich applied mock company", text.includes("Fixture Labs"));

  await page.getByRole("button", { name: "Score", exact: true }).click();
  await waitTextReload(/SCORED/, 60000, 3000);
  text = (await body()) ?? "";
  check("score → SCORED", text.includes("SCORED"));
  check("score is mock 88", text.includes("88"));

  // ── campaign: create, draft, approve, activate ────────────────────────
  await page.goto(`${BASE}/campaigns/new`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await waitText(/Create campaign/, 90000);
  await page.locator("#cf-name").fill("US-015 E2E Campaign");
  await page.locator("#cf-subject").fill("Hi {{first_name}}");
  await page.locator("#cf-body").fill("Hello {{first_name}}, quick note for {{company}}.");
  await page.getByRole("button", { name: "Create campaign" }).click();
  await waitText(/Review queue/, 90000);
  check("campaign created", ((await body()) ?? "").includes("US-015 E2E Campaign"));

  await page
    .locator("li", { hasText: leadEmail })
    .locator('input[type="checkbox"]')
    .first()
    .check();
  await page.getByRole("button", { name: /Create drafts/ }).click();
  await waitText(/DRAFTED/, 60000);
  text = (await body()) ?? "";
  check("draft created (DRAFTED)", text.includes("DRAFTED"));
  check("draft subject from mock copy", text.includes(DRAFT_SUBJECT));

  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  await waitText(/approved \d/, 60000);
  text = (await body()) ?? "";
  check("approve → APPROVED", text.includes("APPROVED") && /approved \d/.test(text));

  await page.getByRole("button", { name: "Activate" }).click();
  await waitText(/ACTIVE/, 30000);
  check("campaign ACTIVE", true);

  // ── send (drain runs every 60s) ───────────────────────────────────────
  await waitTextReload(/SENT/, 160000);
  text = (await body()) ?? "";
  check("contact state SENT", /SENT/.test(text));

  // ── verify outbound in Mailpit ────────────────────────────────────────
  // Scope to this run's recipient: the mock draft subject is constant across runs,
  // so a subject-only match could pick up a stale message from an earlier run.
  const mpList = await (await fetch("http://localhost:8025/api/v1/messages?limit=25")).json();
  const sentMsg = (mpList.messages ?? []).find(
    (m) => m.Subject === DRAFT_SUBJECT && JSON.stringify(m.To ?? []).includes(leadEmail),
  );
  check("sent email in Mailpit", !!sentMsg, sentMsg?.Subject ?? "not found");
  let outboundMid = null;
  let unsubUrl = null;
  if (sentMsg) {
    const det = await (
      await fetch(`http://localhost:8025/api/v1/message/${sentMsg.ID}`)
    ).json();
    outboundMid = det.MessageID;
    check("outbound Message-ID present", !!outboundMid, String(outboundMid));
    check("footer identity in body", (det.Text ?? "").includes("E2E Corp"));
    const m = (det.Text ?? "").match(/https?:\/\/[^\s"']*\/api\/unsubscribe\?token=[^\s"']+/);
    unsubUrl = m ? m[0].replace(/[.,)]+$/, "") : null;
    check("unsubscribe link in body", !!unsubUrl, unsubUrl ?? "none");
  }

  // ── reply lands in GreenMail, worker matches it ───────────────────────
  if (outboundMid) {
    const mid = outboundMid.startsWith("<") ? outboundMid : `<${outboundMid}>`;
    const raw = [
      `From: Maya Chen <${leadEmail}>`,
      "To: E2E Outreach <e2e@leadgen.test>",
      `Subject: Re: ${DRAFT_SUBJECT}`,
      `In-Reply-To: ${mid}`,
      `References: ${mid}`,
      `<e2e-reply-${Date.now()}@fixture.test>`,
      `Date: ${new Date().toUTCString()}`,
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Interested — please send pricing details.",
      "",
    ].join("\r\n");
    const rawPath = `${OUT_DIR}reply-${RUN}.eml`;
    writeFileSync(rawPath, raw);
    execFileSync("python3", [
      `${HERE}imap-append.py`,
      "127.0.0.1",
      "13143",
      "e2e",
      "e2e",
      rawPath,
    ]);
    check("reply appended to GreenMail", true);

    await page.goto(`${BASE}/leads`, { waitUntil: "domcontentloaded", timeout: 90000 });
    await waitText(new RegExp(`${RUN}@fixture\\.test`), 90000);
    await page
      .locator("tr", { hasText: leadEmail })
      .getByRole("link")
      .first()
      .click();
    await waitTextReload(/REPLIED/, 160000, 8000);
    text = (await body()) ?? "";
    check("lead stage REPLIED", /REPLIED/.test(text));
    check("inbound message recorded", (await page.locator('[data-testid="message-inbound"]').count()) > 0);
    check("reply classified interested", text.includes("interested"));
  }

  // ── unsubscribe ───────────────────────────────────────────────────────
  if (unsubUrl) {
    await page.goto(unsubUrl, { waitUntil: "domcontentloaded", timeout: 60000 });
    await waitText(/You have been unsubscribed/, 30000);
    text = (await body()) ?? "";
    check("unsubscribe confirmation shown", text.includes(leadEmail));
  }

  // ── suppression enforced on next approve ──────────────────────────────
  // Campaign candidates must be SCORED/READY; this lead is now REPLIED (was SENT
  // after the send), so move it back to READY via the board's bulk move — a
  // supported manual pipeline operation — to make it offerable again.
  await page.goto(`${BASE}/pipeline`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForSelector('[data-testid="pipeline-board"]', { timeout: 60000 });
  await page.getByLabel("Select E2E Contact").check();
  await page.locator('[data-testid="bulk-move-select"]').selectOption("READY");
  await page.locator('[data-testid="bulk-move-apply"]').click();
  await page.waitForFunction(
    () => {
      const col = document.querySelector('[data-testid="col-READY"]');
      return !!col && (col.textContent ?? "").includes("E2E Contact");
    },
    null,
    { timeout: 30000 },
  );
  check("lead moved back to READY via pipeline", true);

  await page.goto(`${BASE}/campaigns/new`, { waitUntil: "domcontentloaded", timeout: 90000 });
  await waitText(/Create campaign/, 90000);
  await page.locator("#cf-name").fill("US-015 Suppression Check");
  await page.locator("#cf-subject").fill("Second touch {{first_name}}");
  await page.locator("#cf-body").fill("Second note for {{first_name}} at {{company}}.");
  await page.getByRole("button", { name: "Create campaign" }).click();
  await waitText(/Review queue/, 90000);
  await page
    .locator("li", { hasText: leadEmail })
    .locator('input[type="checkbox"]')
    .first()
    .check();
  await page.getByRole("button", { name: /Create drafts/ }).click();
  await waitText(/DRAFTED/, 60000);
  await page.getByRole("button", { name: "Approve", exact: true }).first().click();
  await waitText(/suppressed/i, 30000);
  text = (await body()) ?? "";
  check(
    "approve blocked: lead suppressed",
    /lead email is suppressed/i.test(text),
    text.match(/lead email is suppressed[^<]*/i)?.[0] ?? "",
  );

  check("no page errors", pageErrors.length === 0, pageErrors.join(" | ").slice(0, 300));
  await page.screenshot({ path: `${OUT_DIR}final.png`, fullPage: true });
} catch (e) {
  check("script completed without exception", false, String(e).slice(0, 500));
  try {
    await page.screenshot({ path: `${OUT_DIR}fail.png`, fullPage: true });
  } catch {}
} finally {
  await browser.close();
  fixture.close();
}

const failed = results.filter((r) => !r.ok);
for (const r of results)
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.detail ? "  — " + r.detail : ""}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
