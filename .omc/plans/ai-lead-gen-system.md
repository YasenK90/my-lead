# Work Plan: Complete AI Lead Generation System

**Status:** DRAFT — awaiting approval
**Date:** 2026-09-30
**Mode:** Interview-mode plan (requirements gathered via user Q&A; Analyst consultation performed inline after subagent env failure)

---

## Requirements Summary

A single-user, full-loop AI lead generation web application:

**Lifecycle:** Discover leads (web scraping) → AI enrich → AI score against ICP → AI-draft personalized outreach → send via SMTP → detect replies via IMAP → manage on a CRM-style pipeline board → measure in analytics.

**Locked decisions (from user interview):**

| Dimension | Decision |
|---|---|
| Shape | SaaS-quality single-user web app (no multi-tenancy, no Stripe) |
| Scope | Full loop including email sending + reply detection |
| Stack | Next.js (App Router) + TypeScript, Postgres, Redis + BullMQ, Tailwind |
| AI | Multi-provider abstraction (OpenAI / Anthropic / Google) with per-task model config + token cost tracking |
| Lead sources | Self-scraped via **Scrapling** (Python) — no paid data APIs |
| Email | BYO generic SMTP (send) + IMAP (reply polling) |
| Deploy | Docker Compose (web, worker, postgres, redis, Python scraper, Mailpit dev inbox) |

**Requirements analysis (inline — Analyst subagent failed on env model config):**

*Hidden requirements (inferred, not stated):*
1. **Deduplication** — same person discovered via multiple sources must merge (normalize email lowercase/trim; fallback domain+name heuristic).
2. **Human-in-the-loop** — drafts require review/approve before send (auto-send mode optional, default OFF).
3. **Global suppression list** — unsubscribed / bounced / replied leads never receive mail from any campaign.
4. **AI cost control** — per-run token/cost ledger + configurable daily AI budget cap.
5. **Enrichment grounding** — every extracted fact carries a `source_url` citation; model outputs schema-validated (Zod), one retry on parse failure; AI never invents emails (only site-found or `first@domain` pattern guesses flagged with confidence).
6. **Deliverability guardrails** — daily send caps, warmup ramp, business-hours window, randomized jitter, unsubscribe link + identity footer (CAN-SPAM).
7. **Observability** — scrape job status/log UI, AI run log, failed-job surfacing; no silent failures.
8. **Configurable ICP** — targeting query, scoring rubric, and tone are per-campaign; system is use-case agnostic.

*Key edge cases:*
- Scraped selectors break / anti-bot blocks → Scrapling adaptive parsing, per-source error isolation, raw snapshot storage for debugging.
- Auto-replies / out-of-office misread as interest → AI reply classifier labels `auto_reply`, does NOT pause-as-interested (but does pause sending).
- Duplicate sends → idempotency via `Message-ID` ledger per contact+campaign.
- IMAP threading across providers → match on `In-Reply-To`/`References`, fallback normalized subject+sender.
- Enrichment hallucination → schema validation + citation requirement (above).
- AI cost runaway → budget cap + max tokens per task + retry caps.

*Risks:*
- **Deliverability (HIGH)** — low default caps (20/day), warmup ramp, Mailpit-first testing, docs for SPF/DKIM/DMARC.
- **Scraping ToS/legal (MED)** — no LinkedIn; robots.txt respected; public data only; job-board JSON APIs used where available.
- **Cold-email compliance (MED)** — CAN-SPAM footer (physical address configurable), one-click unsubscribe, GDPR-minded data source choices.
- **Target rot (MED)** — per-source adapters isolated behind one interface; adaptive selectors; sources fail independently.
- **AI cost (LOW)** — ledger + caps.

*Deliberately cut from v1:* multi-tenancy, Stripe, Gmail OAuth (plain SMTP/IMAP + docs), multi-mailbox rotation, A/B testing, LinkedIn, calendar booking, webhooks/Zapier, browser extension, CSV/JSON export (v1.1).

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│ docker-compose                                                   │
│                                                                  │
│  ┌──────────────┐   enqueue/poll   ┌─────────────────────────┐  │
│  │ Next.js web  │◄────────────────►│ scraper service          │  │
│  │ + API routes │   (HTTP+UUID)     │ FastAPI + Scrapling      │  │
│  └──────┬───────┘                   │ (asyncio job queue)      │  │
│         │                           └─────────────────────────┘  │
│         │ prisma                                                 │
│  ┌──────▼───────┐                                                │
│  │  Postgres     │◄──── both services read; web owns writes      │
│  └──────────────┘                                                │
│  ┌──────────────┐   ┌──────────────┐                             │
│  │    Redis      │   │ BullMQ worker│ (enrich/score/copy/send/   │
│  └──────────────┘   │ (node process)│  reply-poll jobs)          │
│                      └──────────────┘                             │
│  ┌──────────────┐                                                │
│  │   Mailpit     │  dev SMTP :1025 / IMAP :1143 / web UI         │
│  └──────────────┘                                                │
└─────────────────────────────────────────────────────────────────┘
```

**Key design choices:**
- **Web owns the database.** Scraper is stateless-ish: `POST /scrape-jobs` → UUID → poll `GET /scrape-jobs/{id}` → results returned to web, web writes to Postgres. No shared DB writer contention; upgrade path to Redis queue documented.
- **BullMQ workers run in a separate Node process** (`pnpm worker`), same codebase as web — jobs: `enrich`, `score`, `copy`, `send`, `reply-poll`, `scrape-orchestrate`.
- **Auth:** single credential — bcrypt hash in `AUTH_PASSWORD` env, session = signed HTTP-only cookie (jose HS256, `AUTH_SECRET`, 7-day expiry). No NextAuth complexity.
- **ORM: Prisma** — schema-first, migrations, great fit for relation-heavy CRM data and clear for executors.
- **Email:** nodemailer (SMTP), imapflow (IMAP poll every 60s).
- **AI layer:** `Provider` interface → OpenAI/Anthropic/Google adapters; every call routed through `withCostTracking(task, entity)` writing `AiRun` rows.

## Data model (prisma/schema.prisma)

- `User` (single row) / `Session` (cookie-based, optional table)
- `Company` (name, domain unique, industry, size, location, description, socials, raw JSON)
- `Lead` (company FK, name, title, email nullable, email_confidence enum, source, stage enum, score, scoreRationale JSON, suppression enum nullable)
- `LeadSourceRecord` (lead FK, sourceAdapter, externalId, sourceUrl, raw JSON) — **dedup anchor**: unique on (adapter, externalId); merge on normalized email
- `Research` (lead FK, notes, citations JSON `[{claim, sourceUrl}]`, runId FK)
- `AiRun` (provider, model, task, entityRef, tokensIn, tokensOut, costUsd, latencyMs, status, error)
- `Campaign` (name, targetQuery, rubric, tone, template subject/body, sendCapDaily, warmup state, status)
- `Sequence`/`ContactState` (campaign FK, lead FK, state enum: queued→drafted→approved→scheduled→sent→replied→paused/suppressed, unique campaign+lead)
- `EmailMessage` (contactState FK, direction, messageId unique, inReplyTo, subject, body, sentAt, status)
- `ScrapeJob` (adapter, query params JSON, status, counts, error, log)
- `Suppression` (email normalized unique, reason enum, createdAt)
- `Setting` (key/value JSON: AI providers+keys, per-task model map, SMTP/IMAP creds, daily budgets, business hours, warmup schedule, unsubscribe footer address)

---

## Acceptance Criteria (testable)

1. `docker compose up --build` → all services healthy; `localhost:3000` redirects unauthenticated users to `/login`.
2. Login with `AUTH_PASSWORD` sets HttpOnly session cookie; `/api/logout` clears it; wrong password → 401 with generic error.
3. Creating a scrape job (e.g. Greenhouse adapter, query="software engineer", location filter) completes and inserts leads; re-running the same job does NOT duplicate leads (dedup test in unit suite).
4. Enrichment job fills company/contact fields, every citation has a valid URL, and creates an `AiRun` row with cost > 0; invalid model JSON triggers exactly 1 retry then marks run failed (no crash).
5. Score run returns integer 0–100 + rationale + tags, stored on `Lead`.
6. Campaign draft generation produces subject+body per approved lead; user can edit before approving.
7. Send job against Mailpit delivers mail visible in Mailpit UI with unsubscribe link + footer; with `sendCapDaily=1`, a second send in the same window is queued (not sent).
8. Replying to a message in Mailpit marks the lead `replied` within 60s (poller), pauses sending for that contact, and threads the reply onto the original via `In-Reply-To`.
9. Clicking the unsubscribe token suppresses the email globally; subsequent campaign sends skip suppressed leads.
10. Analytics page shows sends/day, replies, reply rate, and cumulative AI cost (sum of `AiRun.costUsd`) for the last 30 days.
11. Hitting the daily AI budget cap prevents new AI jobs from starting, with a visible error.
12. Test suite green: unit (dedup normalization, throttle/warmup schedule, unsubscribe token roundtrip, cost calculation, reply classification routing), integration (enrichment schema validation with mocked provider).
13. `pnpm tsc --noEmit` and `pnpm lint` exit 0; `ruff check services/scraper` and `pytest services/scraper` exit 0.

---

## Implementation Steps

### Phase 0 — Scaffold & infrastructure
- `docker-compose.yml` (services: web, worker, scraper, postgres:17, redis:7, mailpit) + healthchecks
- `apps/web/` Next.js App Router + TS + Tailwind + Prisma init; `services/scraper/` FastAPI + uv + scrapling
- CI-less local gates: `pnpm lint`, `pnpm tsc --noEmit`, `ruff`, `pytest`
- Env contract: `.env.example` (DATABASE_URL, REDIS_URL, AUTH_SECRET, AUTH_PASSWORD, SCRAPER_URL, provider keys, SMTP/IMAP, AI_BUDGET_DAILY)

### Phase 1 — Auth + core data model
- `prisma/schema.prisma`: full schema above; migration + seed
- `apps/web/src/lib/auth.ts` (jose session, bcrypt verify), `middleware.ts` guard, `/login`, `/api/logout`
- Settings store: `app/(app)/settings/` — AI providers/keys + per-task model map, SMTP/IMAP test buttons, send limits, footer address

### Phase 2 — Scraper service + discovery pipeline
- `services/scraper/app/main.py`: `POST /scrape-jobs`, `GET /scrape-jobs/{id}`, asyncio in-process queue, per-job log
- Adapters in `services/scraper/app/sources/` behind one interface:
  1. `greenhouse.py`, `lever.py`, `ashby.py` — public job-board JSON APIs (most reliable; no anti-bot)
  2. `bing_search.py` — SERP scrape via Scrapling `StealthyFetcher`
  3. `company_crawl.py` — Scrapling `Spider` template over a company domain: about/team/contact pages → people + mailto/pattern emails; `page.markdown()` for later enrichment
- `apps/web`: `/sources` page (pick adapter, fill query, run, live status), `lib/jobs/scrapeOrchestrate.ts` — poll scraper, ingest, **dedup+merge**, insert `Lead`/`LeadSourceRecord`

### Phase 3 — AI layer (provider abstraction, enrichment, scoring, cost)
- `apps/web/src/lib/ai/`: `providers.ts` (interface + openai/anthropic/google adapters), `run.ts` (withCostTracking → `AiRun`, budget-cap check, token counting, 1 retry on Zod fail)
- `enrich.ts`: input = lead + scraped markdown (via scraper `/fetch-markdown` pasfer) → structured output (Zod: company fields, contact fields, notes, citations) using configured model (default: cheap/fast model)
- `score.ts`: rubric + lead dossier → `{score, rationale, tags, disqualifiers}` (default: mid model)
- `/leads` list + lead detail drawer: research, citations (clickable), score, run history, cost

### Phase 4 — Campaigns + copywriting + review queue
- `/campaigns`: CRUD, targeting query (→ auto scrape), rubric, tone, template, send cap, warmup schedule
- `copy.ts`: template + lead dossier → personalized subject/body (default: best model), validated, stored on `ContactState`
- Review queue view: drafts per campaign, edit → approve → schedule
- `lib/jobs/` BullMQ: `enrich`, `score`, `copy` workers; chain triggers (scrape→enrich→score → review queue)

### Phase 5 — Sending + reply detection + suppression
- `lib/email/smtp.ts` (nodemailer), `imap.ts` (imapflow poll loop in worker)
- `lib/email/throttle.ts`: daily cap, warmup ramp (settings-driven), business-hours window, interval + jitter; `send.ts` job = throttle → suppress-check → idempotency (message-id ledger) → send → log `EmailMessage`
- Unsubscribe: `GET /api/unsubscribe?token=` (signed, lead-scoped) → `Suppression` insert
- Reply job: poll IMAP, thread match (`In-Reply-To`/`References` → fallback), AI classify (`interested | not_interested | auto_reply | other`), pause sending on any reply, surface on pipeline

### Phase 6 — Pipeline board + analytics + polish
- `/pipeline`: Kanban by stage (discovered → enriched → scored → ready → sent → replied → qualified → won/lost) with drag (dnd), lead drawer, bulk actions
- `/analytics`: 30-day sends, replies, reply rate, AI spend by task/model, scrape job success rate
- Empty states, error toasts, job log viewer, loading skeletons
- Deliverability docs page: SPF/DKIM/DMARC setup guide, warmup best practices, compliance checklist (CAN-SPAM footer, physical address)

### Phase 7 — Verification hardening
- Full test suite (criteria 12), fix gaps
- E2E happy path (Playwright): login → scrape → enrich → score → campaign → approve → send to Mailpit → reply → board shows replied → unsubscribe → suppressed
- README: setup, env, architecture diagram, source-adapter authoring guide
- Final gates: `tsc --noEmit`, `lint`, `ruff`, `pytest`, `docker compose up` smoke

**Parallelization notes:** Phases 2 and 3 are independent given Phase 1 schema (can run in parallel via team). Phase 4 depends on 3; Phase 5 depends on 4; Phase 6 can start against mocked data after 1.

---

## Risks and Mitigations

| Risk | Sev | Mitigation |
|---|---|---|
| Email deliverability | HIGH | Low default caps, warmup ramp, business-hours + jitter, Mailpit-first, SPF/DKIM docs |
| Scraping targets break / blocked | MED | Per-source isolation, Scrapling adaptive selectors + stealth fetcher, raw snapshots, sources fail independently |
| Cold-email compliance (CAN-SPAM/GDPR) | MED | Unsubscribe link (signed tokens), configurable physical-address footer, no LinkedIn scraping, public data only |
| AI hallucinated enrichment | MED | Zod validation, source_url citations required, 1 retry, email confidence enum (never claim verified) |
| AI cost runaway | MED | `AiRun` ledger, daily budget cap enforced before job start, max_tokens per task |
| IMAP threading unreliability across providers | MED | Message-ID first, subject+sender fallback, manual thread-merge button |
| Scraper/web contract drift | LOW | Typed contract (OpenAPI spec for scraper, zod mirror in web, contract test) |
| Env subagent model config broken (analyst/librarian) | LOW | Analysis done inline; fix opencode model mappings if agents needed later |

---

## Verification Steps

1. `docker compose up --build` → all 6 containers healthy
2. Run gates: `pnpm lint && pnpm tsc --noEmit` (apps/web), `ruff check` + `pytest` (services/scraper), `pnpm test` (web unit/integration)
3. Playwright E2E happy path (Phase 7) — must pass in CI-like local run
4. Manual QA checklist mapped 1:1 to Acceptance Criteria 1–11
5. Re-read all touched files post-implementation for stub patterns (`TODO`, `test.skip`, empty catches) — zero tolerance

---

## Changelog
- 2026-09-30: Initial draft from interview (5 scoping questions) + inline requirements analysis (Analyst subagent failed: `ProviderModelNotFoundError anthropic/claude-opus-4-6`).
