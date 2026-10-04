# Project State — SOL Monitor (AI Lead Generation System)

**As of:** 2026-10-02 · **Repo:** `YasenK90/sol-monitor` (private, GitHub) · **Branch:** `main` @ `cece759`

SOL Monitor is a single-user, full-loop AI lead generation system: discover leads from public sources, enrich and score them with AI, draft personalized outreach, send through your own SMTP, detect replies over IMAP, and manage everything on a CRM-style pipeline with analytics. It is feature-complete against its original plan ([`.omc/plans/ai-lead-gen-system.md`](../.omc/plans/ai-lead-gen-system.md), written 2026-09-30), with every acceptance criterion verified green.

## Status at a glance

| Area | State |
|---|---|
| Features | Complete per PRD — all 7 implementation phases done, all acceptance criteria met |
| Quality gates | `pnpm gate` (lint + tsc + vitest) **110/110** · scraper **26 pytest + ruff clean** · E2E **29/29** · screenshots suite clean |
| CI | GitHub Actions (`.github/workflows/ci.yml`): `web` job (gate against Postgres 17) + `scraper` job (pytest + ruff) on every push/PR to `main` |
| Runtime | Docker Compose, 7 services, all healthy; app at http://localhost:3000 |
| Git | Pushed to private GitHub; working tree clean at `cece759` |
| UI | Custom "Dark Solar Console" design system across all pages, including branded 404/error pages |
| Known rough edges | E2E needs the full compose stack + mock AI running; GreenMail is test-only (auth disabled); single-user by design |

## Feature inventory

### Discovery & sources
- Five source adapters behind one interface: **Greenhouse**, **Lever**, **Ashby** (public job-board JSON APIs), **Bing web search**, and **first-party company-site crawls** (about/team/contact pages, mailto and pattern-email extraction, markdown capture for later enrichment).
- `/sources` page: pick adapter, fill query, run, live job status with per-job logs; re-running the same job does not duplicate leads.
- **Deduplication:** unique on `(adapter, externalId)`; cross-source merges by normalized email, falling back to domain+name heuristic.
- Per-source error isolation with raw snapshot storage for debugging; sources fail independently.

### AI enrichment & scoring
- **Multi-provider abstraction** (OpenAI, Anthropic, Google) with a **per-task model map** — copy, score, enrich, and classify each run on their own configured model.
- Enrichment fills company/contact fields with **required `source_url` citations**; outputs are **Zod-validated** with exactly one retry on parse failure; emails are never invented (site-found or `first@domain` pattern guesses carry a confidence enum).
- Scoring returns an integer 0–100 plus rationale, tags, and disqualifiers, driven by a per-campaign rubric — the system is use-case agnostic.
- **Cost control:** every call writes an `AiRun` ledger row (provider, model, tokens, cost, latency, status); a configurable **daily budget cap** is enforced before a job starts; failures surface visibly in Analytics.

### Campaigns & outreach
- Campaign CRUD with **per-campaign targeting query** (queues a scrape), rubric, tone, subject/body **templates with tokens** (`{{first_name}}`, `{{company}}`, `{{unsubscribe_url}}`, …), send cap, warmup settings, and status lifecycle (`DRAFT → ACTIVE → PAUSED → COMPLETED`).
- AI **draft generation** per lead, stored on `ContactState`; nothing sends without a human: **review queue** with edit → approve/reject before scheduling (auto-send exists but defaults off).
- Lead suppression is checked again at approval time (unsubscribed leads cannot be re-approved).

### Sending & reply handling
- **Throttle pipeline:** daily send caps, warmup ramp, business-hours window, randomized interval jitter.
- **Safety rails before every send:** suppression-list check (unsubscribed / bounced / replied), and **Message-ID idempotency ledger** per contact+campaign to prevent duplicate sends.
- **CAN-SPAM footer** with configurable identity and physical address, plus a signed, expiring **one-click unsubscribe link** on every message.
- **Reply detection:** worker polls IMAP every 60s, threads replies via `In-Reply-To`/`References` (fallback: normalized subject + sender), and runs an AI classifier (`interested | not_interested | auto_reply | other`). Any reply pauses sending for that contact; auto-replies are not treated as interest.

### Pipeline & analytics
- **Kanban board** (`/pipeline`) across stages `discovered → enriched → scored → ready → sent → replied → qualified → won/lost`, with drag-and-drop, a lead drawer, and bulk actions.
- **Analytics** (`/analytics`): 30-day sends, replies, reply rate, AI spend by task/model, scrape-job success rate; failed jobs are retained (capped at the 100 most recent per queue) rather than swallowed.
- Lead detail pages show research notes with clickable citations, score + rationale, and the AI run history with cost.

### Settings & configuration
- `/settings` stores (encrypted at rest, never in `.env`): AI provider keys + per-task model map + daily budget; SMTP/IMAP credentials with **test buttons**; send limits, warmup schedule, business hours; footer identity + unsubscribe base URL.

### Auth & security
- Single credential: bcrypt hash from `AUTH_PASSWORD`; session = signed HTTP-only cookie (jose HS256, `AUTH_SECRET`, 7-day expiry) guarded by middleware; wrong password returns a generic 401.
- Settings encrypted with `AUTH_SECRET`; unsubscribe tokens are signed and scoped per lead.

### UI/UX
- Custom **"Dark Solar Console"** design system — amber solar accents on a dark instrument-panel look, with shared `.panel`/`.btn`/`.chip` component classes in `globals.css` applied across every page.
- 12 pages: `dashboard`, `sources`, `leads` + `leads/[id]`, `pipeline`, `campaigns` + `new` + `[id]` (review queue), `analytics`, `settings`, `login`, root redirect — plus **branded `not-found` and `error` boundary pages** (the Next 16 error boundary uses the `retry` prop).
- Loading states, empty states, and error toasts throughout.

## Architecture & stack

```
browser ──► http://localhost:3000
┌ docker compose ────────────────────────────────────────────────┐
│  scraper (FastAPI + Scrapling :8000) ◄──► web (Next.js 16 :3000)│
│  web ──prisma──► postgres :5432                                 │
│  web ──BullMQ──► redis :6379 ◄── worker (enrich/score/copy/     │
│                                        send + 60s reply poll)   │
│  outbound SMTP ──► mailpit :1025 (dev inbox, UI :8025)          │
│  worker IMAP  ──► greenmail :3143 (E2E mailbox, UI :18080)      │
│  outbound HTTP ──► internet (boards, sites, AI providers)       │
└─────────────────────────────────────────────────────────────────┘
```

| Piece | Choice |
|---|---|
| Web | Next.js 16 (App Router), TypeScript, Tailwind, Prisma 7 |
| Data | PostgreSQL 17 |
| Queues | Redis 7 + BullMQ, separate Node worker process (`pnpm worker`) |
| Scraper | FastAPI + Scrapling (Python, uv), stateless job API: `POST /scrape-jobs` → poll → web writes the DB |
| Email | nodemailer (SMTP), imapflow (IMAP polling) |
| AI | Provider interface → OpenAI / Anthropic / Google adapters, all calls through `withCostTracking` |
| Auth | jose HS256 session cookie + bcrypt; no framework auth |
| Deploy | Docker Compose (web, worker, scraper, postgres, redis, mailpit, greenmail) |
| Testing | vitest, pytest + ruff, Playwright E2E + screenshots (repo-resident in `e2e/`) |

**Key design choices:** the web service owns all database writes (the scraper is stateless behind an HTTP contract); BullMQ workers share the web codebase but run as a separate process; auth is deliberately minimal for a single-user tool.

## Data model (11 Prisma models)

| Model | Role |
|---|---|
| `Company` | Firms (domain unique, industry, size, socials, raw JSON) |
| `Lead` | People — stage, score + rationale, email confidence, suppression |
| `LeadSourceRecord` | Dedup anchor per (adapter, externalId) with raw source payload |
| `Research` | AI research notes + citation array (`claim`, `sourceUrl`) |
| `AiRun` | Cost ledger: provider, model, task, tokens, cost, latency, status |
| `Campaign` | Targeting query, rubric, tone, templates, caps, warmup, status |
| `ContactState` | Per-campaign lead lifecycle (queued → drafted → approved → … → replied/suppressed) |
| `EmailMessage` | Sent/received messages; `messageId` unique, `inReplyTo` threading |
| `ScrapeJob` | Adapter runs: params, status, counts, error, log |
| `Suppression` | Global do-not-mail list (reason enum), written by unsubscribe/bounce |
| `Setting` | Encrypted key/value JSON: AI keys, models, SMTP/IMAP, budgets, footer |

## Background job pipeline

| Queue / loop | Does |
|---|---|
| `scrape-orchestrate` | Polls the scraper service, ingests results, dedup+merge, inserts `Lead`/`LeadSourceRecord`, then chains enrich → score |
| `enrich` | Company/contact enrichment with citations → `Research` + `AiRun` |
| `score` | Rubric-based 0–100 scoring → `Lead.score`/rationale |
| `copy` | Personalized subject/body drafts → `ContactState` (review queue) |
| `send` | Throttle → suppression check → idempotency → SMTP send → `EmailMessage` |
| reply poll (60s loop) | IMAP fetch → thread match → AI classify → stage `REPLIED`, pause sending |

## Verification & testing evidence

All of the following were run and green as of 2026-10-02:

| Check | Command | Result |
|---|---|---|
| Lint + types + unit/integration | `pnpm gate` | **110/110 tests, exit 0** |
| Scraper suite | `uv run --project services/scraper pytest services/scraper/tests` | **26 passed** |
| Scraper lint | `uv run --project services/scraper ruff check services/scraper` | **clean** |
| End-to-end happy path | `cd e2e && node prep-settings.mjs && node e2e-full.mjs` | **29/29 checks, exit 0** |
| CI | `.github/workflows/ci.yml` on push/PR | gate + scraper jobs (E2E stays local — needs the compose stack) |
| Visual + console health | `cd e2e && node shots.mjs` | **zero page/console errors** |
| Stack health | `docker ps` + `GET /health` | 7/7 healthy, HTTP 200 |

The E2E suite (`e2e/`, see [e2e/README.md](../e2e/README.md)) covers the full loop against the real compose stack with a **mock AI server** (reached via an `ANTHROPIC_BASE_URL` override), a fixture site, Mailpit for SMTP, and GreenMail for IMAP: login → scrape → enrich → score → campaign → draft → approve → send → reply detected → classified `interested` → unsubscribe → suppression enforced. A compose `down`/`up` recreate was verified on 2026-10-02, including GreenMail rejoining the network automatically.

## Documentation map

| Document | Covers |
|---|---|
| [README.md](../README.md) | Setup, architecture, env reference, commands, troubleshooting |
| [docs/deliverability.md](deliverability.md) | SPF/DKIM/DMARC, warmup strategy, CAN-SPAM checklist |
| [docs/adapters.md](adapters.md) | Adding a source adapter (Python service + web registration) |
| [e2e/README.md](../e2e/README.md) | Running the E2E suite (mock AI, fixtures, Mailpit, GreenMail) |
| `.omc/plans/ai-lead-gen-system.md` | Original PRD: requirements, acceptance criteria, risks |

## Compliance & guardrails

- **No LinkedIn scraping** — out of scope by policy; sources are public job-board APIs, public search, and first-party site crawls.
- **`robots.txt` respected** — enforced by a regression test; crawl-delay honored.
- **Unsubscribe is mandatory** — signed expiring token on every message, global suppression list re-checked before every send.
- **CAN-SPAM footer** — configurable sender identity + physical address; send caps, warmup, and business-hours windows by default.
- **AI safety** — schema validation, required citations, budget cap, max-token/retry limits; no silent failures (failed jobs surfaced in Analytics).

## Out of scope for v1 (deliberate cuts)

Multi-tenancy · Stripe/payments · Gmail OAuth (plain SMTP/IMAP only) · multi-mailbox rotation · A/B testing · LinkedIn · calendar booking · webhooks/Zapier · browser extension · CSV/JSON export (deferred to v1.1).

## Known limitations

- **Single-user by design** — no multi-account, roles, or sharing.
- **Manual configuration** — AI keys, SMTP/IMAP, and footer identity must be set in Settings before real sends; nothing works "out of the box" against real providers without them.
- **E2E requires the full stack** — the suite expects compose running plus the mock AI server on the host; CI runs the unit/integration gate and scraper suite, but not the Playwright E2E (deliberate — it needs Docker-in-runner orchestration).
- **GreenMail is test infrastructure** — bundled with auth disabled for the E2E mailbox; use a real IMAP mailbox for production reply detection.
- **Host-bound deployment** — single-machine Docker Compose; no HA/scaling story (not needed for single-user).

## Recent development history

- **2026-09-30** — PRD drafted from a requirements interview; implementation ran through the plan's seven phases (scaffold → auth/schema → scraper → AI layer → campaigns → sending/replies → pipeline/analytics → verification).
- **2026-10-01** — Repo pushed to private GitHub; Dark Solar Console redesign (whole-UI pass after the default styling was rejected as generic); E2E harness ported from scratch space into `e2e/`; GreenMail promoted to a compose service; test-isolation fixes; docs updated.
- **2026-10-02** — Full compose `down`/`up` recreate exposed that the GreenMail service had never accepted logins (a bare `-Dgreenmail.auth.disabled` flag parses as `false` in Java) plus a 2s startup-bind flake — both fixed in compose; themed `not-found`/`error` pages added with permanent shot coverage; GitHub Actions CI added (gate + scraper); `restart: unless-stopped` on all 7 services; E2E extended to 29 checks with SMTP/IMAP settings-test coverage; all suites re-verified green. This document written.
