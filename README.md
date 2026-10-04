# AI Lead Generation System

A single-user, full-loop lead generation system: discover leads from job boards and company sites, enrich and score them with AI, draft outreach, send through your own SMTP, detect replies over IMAP, and manage everything on a Kanban pipeline with analytics.

**Stack:** Next.js 16 (App Router) · PostgreSQL + Prisma 7 · BullMQ workers on Redis · FastAPI + [Scrapling](https://github.com/D4Vinci/Scrapling) scraper service · multi-provider AI (OpenAI / Anthropic / Google).

## Architecture

```
                     browser ──► http://localhost:3000
──────────────────────────────────────────────────────────────────────────────
 docker compose
 ┌──────────────────────────────────────────────────────────────────────────┐
 │                                                                          │
 │   ┌─────────────┐   scrape-jobs    ┌─────────────┐    BullMQ jobs        │
 │   │  scraper     │◄───────────────►│    web      │◄────────┐             │
 │   │  FastAPI     │                 │  Next.js    │         │             │
 │   │  :8000       │                 │  :3000      │    ┌────▼─────┐       │
 │   │  Scrapling   │                 └──┬───────┬──┘    │  worker  │       │
 │   │  adapters    │                    │       │       │ enrich / │       │
 │   └─────────────┘                     │       │       │ score /  │       │
 │         │                             │       │       │ copy /   │       │
 │         │ HTTP (outbound)             ▼       ▼       │ send /   │       │
 │   ┌───────────┐  ┌──────────┐  ┌──────────┐ ┌─────┐   │ reply    │       │
 │   │ internet  │  │ postgres │  │  redis   │ │mail-│   │ poll     │       │
 │   │ (boards,  │  │  :5432   │  │  :6379   │ │pit  │   └────┬─────┘       │
 │   │  sites)   │  └──────────┘  └──────────┘ │:1025│        │             │
 │   └───────────┘                            │ SMTP│   SMTP ◄┘  IMAP ►     │
 │                                            └─────┘   (greenmail/IMAP)    │
 └──────────────────────────────────────────────────────────────────────────┘
```

| Container  | What it does | Ports |
|------------|--------------|-------|
| `web`      | Next.js UI + API + server actions; runs `prisma migrate deploy` on boot | 3000 |
| `worker`   | BullMQ consumers (scrape orchestrate → enrich → score → copy → send) + 60s IMAP reply poller | — |
| `scraper`  | FastAPI service; source adapters built on Scrapling (`/scrape-jobs`, `/fetch-markdown`, `/health`) | 8000 |
| `postgres` | Primary data store (Prisma) | 5432 |
| `redis`    | BullMQ queues | 6379 |
| `mailpit`  | Local SMTP sink + message UI for development | 1025 (SMTP), 8025 (UI) |
| `greenmail` | Local IMAP mailbox for reply-poll testing (E2E) | 13143 (IMAP), 18080 (UI) |

**Data flow:** Sources page → `POST /api/sources` → `ScrapeJob` row + `scrape-orchestrate` queue → worker polls the scraper service → adapter results ingested into `Lead`/`LeadSourceRecord` → AI enrich + score jobs → campaign drafts → human review/approve → send jobs over SMTP → replies fetched over IMAP and matched back to leads (stage `REPLIED`) → Analytics dashboard reads DB aggregates + BullMQ job state.

## Quickstart (Docker Compose)

```bash
cp .env.example .env
# edit .env: set AUTH_SECRET (long random) and AUTH_PASSWORD (your login)
docker compose up --build
```

Open http://localhost:3000 and log in with your `AUTH_PASSWORD`.

Then configure in **Settings** (stored encrypted in the database, not in `.env`):

1. **AI** — at least one provider key (OpenAI / Anthropic / Google) and the daily AI budget. Without a key, enrich/score/copy runs fail visibly in *Analytics → Job status*.
2. **Sending (SMTP)** — host/port/credentials + *From* identity. For local testing point at the bundled Mailpit: host `mailpit` (from inside a container) or `localhost` (from your host), port `1025`, no auth; browse captured mail at http://localhost:8025.
3. **Replies (IMAP)** — an IMAP mailbox for reply polling. Mailpit is SMTP-only; for local testing use the bundled GreenMail (host `greenmail` port `3143` inside compose, `localhost` `13143` from your host, any credentials — the E2E suite uses `e2e`/`e2e`), or connect a real mailbox.
4. **Footer identity** — sender name + postal address, and the **unsubscribe base URL** (e.g. `http://localhost:3000`). Required before any real send — see [docs/deliverability.md](docs/deliverability.md).

## Local development

```bash
pnpm install
cp .env.example .env          # DATABASE_URL/REDIS_URL default to localhost

docker compose up -d postgres redis mailpit greenmail     # infra only
pnpm db:migrate                                # prisma migrate dev
pnpm dev                                       # web on :3000
pnpm worker                                     # BullMQ workers + reply poller

# scraper (or reuse the compose one on :8000)
cd services/scraper && uv sync && uv run uvicorn app.main:app --port 8000
```

## Environment reference

Only these variables are read by the app (`.env` is loaded by Next.js; compose passes the same values to containers):

| Variable | Read by | Purpose |
|----------|---------|---------|
| `AUTH_SECRET` | web, worker | Session cookies, encrypted settings at rest, unsubscribe token signing |
| `AUTH_PASSWORD` | web | The single user's login password |
| `DATABASE_URL` | web, worker | PostgreSQL connection string |
| `REDIS_URL` | web, worker | BullMQ queues (default `redis://localhost:6379`) |
| `SCRAPER_URL` | web, worker | Scraper service base URL (default `http://localhost:8100`; compose sets `http://scraper:8000`) |
| `UNSUBSCRIBE_SECRET` | web | Optional dedicated secret for unsubscribe tokens (falls back to `AUTH_SECRET`) |
| `ANTHROPIC_BASE_URL` | web, worker | Optional Anthropic API base-URL override (the E2E mock server; leave unset for the real API) |

AI provider keys, SMTP/IMAP credentials, the AI daily budget, and the footer identity are **application settings** configured in the Settings UI — they live encrypted in the `Setting` table.

## Useful commands

| Command | What it does |
|---------|--------------|
| `pnpm gate` | lint + tsc + full vitest suite (the pre-commit gate) |
| `pnpm test` | vitest suite only |
| `pnpm db:migrate` | create/apply a dev migration |
| `pnpm worker` | run the BullMQ worker in the foreground |
| `uv run --project services/scraper pytest services/scraper/tests` | scraper test suite |
| `uv run --project services/scraper ruff check services/scraper` | scraper linter |
| `cd e2e && pnpm prep && pnpm test` | full 29-check E2E suite against the compose stack (see [e2e/README.md](e2e/README.md)) |

## Troubleshooting

- **First page load in dev takes ~60–90s** — Next.js compiles the route on first hit; subsequent loads are fast. Production builds don't have this.
- **AI tasks fail with `provider: API key not configured`** — set a provider key in *Settings → AI*. Failures are surfaced, not swallowed: see *Analytics → Job status* (failed jobs are retained, capped at the 100 most recent per queue).
- **Leads stay `QUEUED` / scrape jobs stay `QUEUED`** — the worker isn't running (`pnpm worker`), or Redis is unreachable.
- **Reply detection never fires** — IMAP is not configured (Settings) or the worker's 60s poll loop can't reach the mailbox. The bundled Mailpit has no usable IMAP for this; point Settings at the bundled GreenMail or a real mailbox.
- **Compose fails with `set AUTH_SECRET in .env`** — `.env` is missing or lacks `AUTH_SECRET`/`AUTH_PASSWORD`; compose enforces both.
- **SMTP test fails from the web container** — inside compose use host `mailpit` port `1025`, not `localhost` (localhost is the container itself).
- **Port already in use** — the stack needs 3000 (web), 5432 (postgres), 6379 (redis), 8000 (scraper), 8025/1025 (mailpit), 13025/13143/18080 (greenmail).
- **Changed `schema.prisma`?** — dev: `pnpm db:migrate` (and restart the dev server/worker so the regenerated client is picked up); compose re-runs `migrate deploy` on web boot.

## Documentation

- [docs/project-state.md](docs/project-state.md) — current project status, full feature inventory, and verification evidence
- [docs/deliverability.md](docs/deliverability.md) — SPF/DKIM/DMARC setup, warmup strategy, CAN-SPAM checklist mapped to system features
- [docs/adapters.md](docs/adapters.md) — how to add a source adapter (Python service + web registration) with a worked example
- [e2e/README.md](e2e/README.md) — running the end-to-end suite (mock AI, fixture site, Mailpit, GreenMail)

## Compliance

- **No LinkedIn scraping.** Sources are limited to public job-board JSON APIs (Greenhouse, Lever, Ashby), Bing web search, and first-party company-site crawls. There is no LinkedIn adapter and adding one is out of scope by policy.
- **`robots.txt` respected.** The company-site crawler runs with Scrapling's robots manager enabled (`CompanyCrawlSpider.robots_txt_obey = True`, enforced by a regression test); disallowed paths are skipped and any server `Crawl-delay` is honored.
- **Unsubscribe is mandatory.** Configure the footer's unsubscribe base URL in Settings before sending: every outgoing message carries a signed, expiring unsubscribe link, clicking it writes the address to the suppression list, and the send path re-checks suppression before *every* send. See [docs/deliverability.md](docs/deliverability.md).
