const BASE = process.env.BASE || "http://127.0.0.1:3000";

const res = await fetch(`${BASE}/api/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ password: process.env.E2E_PASSWORD || "devpass" }),
});
if (!res.ok) throw new Error(`login failed: ${res.status}`);
const cookie = (res.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");

const cur = await fetch(`${BASE}/api/settings`, { headers: { cookie } });
if (!cur.ok) throw new Error(`settings GET failed: ${cur.status}`);
const settings = await cur.json();

settings["ai.providerKeys"] = { openai: "", anthropic: "e2e-mock-key", google: "" };
settings["ai.budgetDailyUsd"] = 100;
// Hostnames are compose service names: the worker sends and polls from inside
// the compose network, where `localhost` is the worker container itself.
settings.smtp = {
  host: "mailpit",
  port: 1025,
  user: "",
  pass: "",
  from: "E2E Outreach <e2e@leadgen.test>",
};
settings.imap = { host: "greenmail", port: 3143, user: "e2e", pass: "e2e" };
settings.sending = {
  sendCapDaily: 200,
  warmupDays: 0,
  businessHoursStart: 0,
  businessHoursEnd: 24,
  minIntervalSec: 1,
  maxIntervalSec: 2,
};
settings.footer = {
  name: "E2E Corp",
  address: "1 Test St, Test City, TC 12345",
  unsubscribeBaseUrl: "http://127.0.0.1:3000",
};

const put = await fetch(`${BASE}/api/settings`, {
  method: "PUT",
  headers: { "Content-Type": "application/json", cookie },
  body: JSON.stringify(settings),
});
const text = await put.text();
if (!put.ok) throw new Error(`settings PUT failed: ${put.status} ${text.slice(0, 300)}`);
console.log("settings updated OK");
console.log(text.slice(0, 400));
