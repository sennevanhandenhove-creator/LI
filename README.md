# Umbra - dark web monitoring platform

Umbra is a self-hostable dark web monitoring platform modelled on the capabilities of
[SOCRadar's Dark Web Monitoring](https://socradar.io/products/dark-web-monitoring/): it collects public
underground chatter, leaks and ransomware postings, matches everything against your watchlist (domains, brands,
executives, BINs, IBANs, IP ranges...), raises explainable alerts and gives analysts the workflow to triage,
respond and report.

![Dashboard](docs/screenshots/02-dashboard.png)

It ships with a deterministic **synthetic demo dataset** (a fictional bank, "Northwind Financial", all domains
under `.example`) so every feature can be explored offline. Nothing in the seed is real stolen data.

| Alert detail | Dark web search |
| --- | --- |
| ![Alert](docs/screenshots/04-alert-detail.png) | ![Search](docs/screenshots/09-search.png) |

## Quick start

Requires Node 20+ (22 recommended).

```bash
npm install
npm run build
npm start            # http://localhost:8080
```

Sign in with `admin@umbra.local` / `umbra-admin`. The first start seeds ~3,000 items, 36 sources, 22 threat
actors, 16 watchlist assets and ~390 alerts. Other demo accounts: `sara.whitfield@umbra.local` and
`jonas.weber@umbra.local` / `umbra-analyst`, `viewer@umbra.local` / `umbra-viewer`.

Development with hot reload (API on :8080, UI on :5173):

```bash
npm run dev
```

Docker:

```bash
cp .env.example .env     # set DATA_KEY first
docker compose up --build            # http://localhost:8080
docker compose --profile tor up      # also start a Tor SOCKS proxy for the crawler connector
```

Other commands: `npm test` (52 tests), `npm run typecheck`, `npm run seed -- --reset` (re-seed), and
`BASE_URL=http://localhost:8080 OUT=./shots node scripts/e2e.mjs` (browser smoke test and screenshots; needs
Chrome, see `CHROME_PATH`).

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `DB_PATH` | `../data/umbra.db` (dev), `data/umbra.db` (prod) | SQLite file |
| `DATA_KEY` | dev key | Derives the AES-256-GCM key for stored passwords and integration secrets. **Change it.** |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | `admin@umbra.local`, `umbra-admin` | Bootstrap administrator |
| `DEMO_SEED` | `true` | Seed synthetic data on first start. `false` gives an empty install |
| `LIVE_CONNECTORS` | `false` | Also create ransomware.live and HIBP sources enabled |
| `WORKER_ENABLED` | `true` | Run the scheduler (collectors, delivery queue, report schedules, retention) |
| `SECURE_COOKIES` | `false` | Set `true` behind HTTPS |

## Capabilities

| SOCRadar capability | In Umbra | Status |
| --- | --- | --- |
| Coverage counters (channels, servers, forums, data points, credentials, stealer logs, actors, IoCs) | Dashboard counter strip | Implemented (demo-scale, see below) |
| Stealer logs and leaked credentials with session cookies, correlated to your domains | Ingest pipeline extracts credentials per domain, `Exposures` page, stealer family and cookie flags, listing snapshot | Implemented |
| Reacquire stealer logs | `reacquire_logs` request workflow with brief, audit trail | Workflow only |
| Match credentials to Entra ID / AD accounts, verify, revoke sessions, force reset | Alert-level identity remediation; mock directory or Microsoft Graph | Implemented; Graph mode untested against a real tenant |
| Ransomware leak site tracking | ransomware.live connector, tracker with groups, sectors, countries, victim matching | Implemented (live API tested) |
| Data leaks, combolists, breach databases, source code, PII | Item kinds, HIBP connector, detectors for emails, IBAN, SSN, cards | Implemented |
| Forums, Telegram, Discord, IRC, news chatter | Connectors: `telegram_public`, `discord_bot`, `irc`, `rss`, `tor_crawler` | Implemented; Tor/IRC/Discord tested against local fixtures only |
| VIP monitoring | `vip` assets: name, aliases, e-mails, phones | Implemented |
| Alerts by actor, forum, severity, with history | Alerts with filters, bulk actions, score breakdown, assignment, comments, timeline | Implemented |
| Download data for reporting | CSV/JSON export for alerts, search, credentials, reports | Implemented |
| Cards, BIN and SWIFT monitoring | Luhn-validated PAN detection with redaction (only BIN + last 4 stored); `bin`, `swift`, `iban` assets | Implemented |
| Engage threat actors securely | `actor_engagement` request with briefing and audit trail | Workflow only: contact is performed by human analysts outside the platform |
| Dark web search (domains, VIP, IBAN, SSN, IP, hashes, URLs, BTC) | FTS5 search with operators, facets, snippets, export | Implemented |
| Configurable keyword and source monitoring | Assets with excludes, aliases, regex, source scoping | Implemented |
| Masked vs clear-text credentials | Policy in Settings, enforced in the API, reveals audited | Implemented |
| Takedown | Request workflow with generated abuse notice and state machine | Workflow only: the notice is not sent to providers automatically |
| Threat actor profiles | Profiles, aliases, reputation, TTPs, activity, linked alerts | Implemented (auto-profiled from observed activity) |
| Reports | Executive, credentials, ransomware, actors; HTML/CSV/JSON; schedules | Implemented |
| Integrations | Email, Slack, Teams, Discord, signed webhook, Splunk HEC, syslog/CEF; REST API with keys; ingest API | Implemented; third-party SaaS endpoints tested with local mocks |
| 6,000+ monitored sources | 36 sources (30 synthetic + connectors) | Not replicated: SOCRadar's collection infrastructure is a commercial data asset |

### Why some items are workflow-only or demo-scale

* Human services (negotiating with actors, recovering logs) and takedown submission are tracked as requests with
  templates and an audit log; Umbra does not contact criminals or send provider notices on your behalf.
* Listing "screenshots" are rendered text snapshots of the captured content, not browser captures of onion sites.
* The collectors only use lawful, authorised access: public APIs, public web previews, feeds, accounts you own and
  an operator-configured crawler. There are no bundled credentials, no log-in to closed communities and no
  purchased data.

## Architecture

```
collectors (demo, ransomware.live, HIBP, Telegram, Tor crawler, IRC, Discord, RSS, ingest API)
        |  RawItem
        v
ingest pipeline: dedupe -> refang -> indicator extraction -> redaction -> encrypted credential store
        |            -> FTS5 index -> actor profiling -> specialised rows (credentials, cards, ransomware)
        v
matching engine (watchlist assets) -> scored, explainable alert -> notifications queue (retry/backoff) -> SSE bus
        |
        v
REST API (Fastify, zod, RBAC, audit)  <->  React UI (Vite)          scheduler: collectors, deliveries, reports, retention
```

* **Backend** (`server/`): Node 22, TypeScript, Fastify 5, better-sqlite3 (WAL, FTS5), vitest.
* **Frontend** (`web/`): React 18, Vite, React Router, Recharts, hand-written dark theme.
* **Security**: scrypt password hashing, HttpOnly SameSite=Strict session cookie, hashed API keys, RBAC
  (viewer / analyst / admin), login rate limiting, audit log, AES-256-GCM for stored passwords and secrets, PAN and
  SSN redaction before storage, HMAC-signed webhooks (`X-Umbra-Signature`).

### Matching and scoring

Each asset type has its own matcher (domains incl. sub-domains and e-mails, word-boundary keywords with aliases,
excludes and regex, VIP names/e-mails/phones, BINs, IBANs, SWIFT, CIDR ranges, code repositories, products). A match
gets a score from a transparent breakdown (category base, offered for sale, actor reputation, freshness, asset
boost, match specificity) that maps to critical / high / medium / low. The breakdown is shown on every alert.

## Connectors

Add or edit sources under **Sources**. Every connector declares its configuration fields and a note on lawful use.

| Connector | What it does | Notes |
| --- | --- | --- |
| `ransomware_live` | Public victim feed from api.ransomware.live | Works without a key |
| `hibp` | HIBP breach catalog; breached-domain lookups with an API key | Key optional |
| `telegram_public` | Reads `t.me/s/<channel>` public previews | Public channels only, no login |
| `tor_crawler` | Crawls operator-supplied URLs through a SOCKS5 proxy | Disabled by default; allow-list, robots.txt, delays, CSS selectors |
| `irc` | Passive listener for IRC channels (TLS supported) | |
| `discord_bot` | Reads channels where your own bot is a member | Operator bot token |
| `rss` | RSS/Atom feeds such as dark web news | |
| `ingest` | `POST /api/v1/ingest` to push items from your own collectors | Requires an analyst API key |
| `demo` | Deterministic synthetic generator | Clearly labelled synthetic |

## API

All endpoints live under `/api/v1` and accept either the session cookie or an API key
(`X-API-Key: umb_...` or `Authorization: Bearer umb_...`). Highlights:

```
GET  /dashboard            GET/PATCH /alerts[/:id]     POST /alerts/bulk      POST /alerts/:id/identity
GET  /search?q=            GET /exposures/{summary,credentials,cards,items}
GET/POST/PATCH /assets     POST /assets/preview        POST /assets/:id/backfill
GET/POST /sources          POST /sources/:id/run       GET /actors[/:id]      GET /ransomware/{overview,victims}
GET/POST/PATCH /requests   GET/POST /reports           GET/POST /channels     POST /channels/:id/test
POST /ingest               GET /stream (server-sent events for live alerts)
```

Example: push an item with an API key.

```bash
curl -X POST http://localhost:8080/api/v1/ingest -H "X-API-Key: $UMBRA_KEY" -H 'content-type: application/json' \
  -d '{"source_id":"<ingest source id>","items":[{"externalId":"1","kind":"forum_post","title":"selling VPN access","content":"..."}]}'
```

## Search syntax

`domain:`, `email:`, `ip:`, `url:`, `hash:`, `iban:`, `bin:`, `ssn:`, `btc:`, `swift:` match extracted indicators exactly;
`kind:`, `actor:`, `source:` filter; `"exact phrase"`, `-exclude`, `a OR b` work on full text.
SSNs are never stored in clear: only a SHA-256 token is kept so `ssn:` search still works.

## Legal and ethical use

Umbra is a defensive tool for monitoring your own organisation's exposure. Accessing, buying or downloading stolen
data may be illegal in your jurisdiction. Use only sources you are authorised to access, keep the credential
display policy on **masked** unless you must act on a value, and involve legal counsel before engaging actors or
operating crawlers against onion services.
