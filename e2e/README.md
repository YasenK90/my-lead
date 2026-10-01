# End-to-end tests

Drives the full compose stack through scrape → enrich → score → draft → send →
reply → classify → unsubscribe → suppression (27 checks) using a local mock AI
server, a fixture website, Mailpit (outbound) and GreenMail (inbound).

## Prerequisites

- Stack healthy: `docker compose up -d --build` (includes `mailpit` + `greenmail`)
- Root `.env` with `AUTH_SECRET`, `AUTH_PASSWORD`, and
  `ANTHROPIC_BASE_URL=http://host.docker.internal:19000` (points worker AI calls
  at the mock server; unset it to use the real Anthropic API)
- `pnpm install --ignore-workspace` once inside this directory (installs
  Playwright; the flag keeps the install standalone — `e2e/` is not a workspace
  package)

## Run

```sh
python3 mock-ai.py &          # deterministic AI responses on :19000
pnpm prep                     # E2E settings: mail hosts, footer, budget
pnpm test                     # 27 checks; artifacts land in e2e/out/
```

`pnpm shots` captures UI screenshots of every page (env: `BASE`, `OUT`,
`PREFIX`).

## Notes

- `prep-settings.mjs` writes compose service names (`mailpit:1025`,
  `greenmail:3143`) because the worker sends and polls from inside the compose
  network.
- `e2e-full.mjs` binds the fixture site to the docker bridge gateway so the
  scraper container can reach it; the suite must run on a host with Docker and
  the compose project (`sol-monitor`) present.
- Artifacts (`e2e/out/`, git-ignored): screenshots, reply `.eml` files, logs.
