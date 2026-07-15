# LinkedIn Co-pilot

A **human-in-the-loop** LinkedIn growth co-pilot. It automates the tedious
parts — finding on-target people and posts, scoring them against your goals,
de-duplicating against your CRM, and drafting thoughtful comments and
connection notes — and leaves the one part that matters to you: a quick
**weekly review** and the actual click.

> This tool **never logs into LinkedIn and never acts on your behalf.** It does
> not scrape, auto-like, auto-comment, or auto-connect. That deliberate choice
> keeps your account compliant with the
> [LinkedIn User Agreement](https://www.linkedin.com/legal/user-agreement)
> (which prohibits bots and automated activity) and protects it from
> restriction or a permanent ban. You review a queue and post with one click.

## Why it's built this way

Fully autonomous LinkedIn bots that like/comment/connect for you require driving
a browser with your session and are explicitly against LinkedIn's terms — the
single fastest way to get the account you're trying to grow suspended.
Auto-generated engagement at scale also reads as spam to both LinkedIn's
filters and the humans you want to build relationships with.

So this co-pilot automates **everything up to the point of acting**, then puts a
human in the loop once a week. You get most of the leverage with none of the
account risk, and your engagement stays genuine.

## What it does

- **Targeting** — configure audiences (pre-seeded with **Belgium**,
  **Luxembourg**, **Cisco**, and **Splunk**), topic keywords, weekly volume
  caps, and your writing voice.
- **Import** — bring your own candidates (e.g. a LinkedIn Sales Navigator
  export, a list of posts worth engaging with, people you met at an event), or
  load a demo dataset to explore. Nothing is scraped.
- **Generate** — one click (or a weekly cron) turns candidates into a scored,
  drafted queue of suggested **likes**, **comments**, and **connection
  requests**, respecting your weekly caps and skipping anyone already in your
  CRM.
- **Weekly review** — approve, edit, or reject each drafted item. Approved items
  get an **“Open in LinkedIn ↗”** button and a **“Copy draft”** button so you
  post in seconds. Mark them done as you go.
- **Network CRM** — every person becomes a tracked contact whose status
  (queued → invite sent → connected → nurturing) updates automatically as you
  act.

## AI drafting (optional)

Drafting works out of the box using high-quality templates. To have an LLM write
comments and connection notes in your voice, provide an OpenAI-compatible
endpoint via environment variables (see `.env.example`). The API key is read
**only** from the environment — it is never stored in the database or sent to
the browser.

## Tech stack

- [Next.js](https://nextjs.org) (App Router) + React + TypeScript
- Tailwind CSS
- SQLite via `better-sqlite3` (a local file under `./data/`, git-ignored)
- `zod` for input validation

## Getting started

```bash
# 1. Install dependencies
npm install

# 2. (optional) configure AI drafting
cp .env.example .env.local   # then add OPENAI_API_KEY

# 3. Run the dev server
npm run dev
```

Open <http://localhost:3000>, then:

1. Go to **Import** and click **Load demo candidates** (or paste your own).
2. Go to **This Week** and click **Generate queue**.
3. Review, approve, and act on the drafted items.

## Scripts

| Command             | Description                          |
| ------------------- | ------------------------------------ |
| `npm run dev`       | Start the dev server                 |
| `npm run build`     | Production build                     |
| `npm run start`     | Run the production build             |
| `npm run lint`      | ESLint                               |
| `npm run typecheck` | TypeScript type checking             |

## Automating the weekly generation

The `POST /api/generate` endpoint is safe to call on a schedule (e.g. a Monday
cron job) to build each week's queue automatically:

```bash
curl -X POST http://localhost:3000/api/generate
```

You'll still review the result in the app — that's the point.

## Data & privacy

All data lives in a local SQLite file (`./data/copilot.db` by default,
configurable via `DATABASE_PATH`). There are no third-party calls except the
optional LLM endpoint you configure.
