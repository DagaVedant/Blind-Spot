# Overflow

[![CI](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml/badge.svg)](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml)

When a hospital is taken offline by a cyberattack, see where its ambulances go and which neighbors overload.

Built for the Blind Spot hackathon, December 12-13, 2026.

A demonstration only: the numbers are estimates and simulated limits. Do not use it for dispatch or care decisions.

Live at https://overflow-blindspot.vercel.app/

## Run the web app

Needs Node 24 or newer.

```
cd frontend
npm ci
npm run dev
```

Then open http://localhost:3000.

## Deploy

The app is a static export: there is no server, database or API key.

```
cd frontend
npm ci
npm run build
```

Upload `frontend/out` to any static host (on Vercel, set the root directory to `frontend`). Outside Vercel, set
`SITE_URL` to the public address when building so link previews get the right image URL.

To roll back, redeploy the previous commit.

## Test

Run `npm ci` in `frontend/`, `backend/` and `tests/` first.

```
cd frontend
npm test                 # app unit tests
npm run build
cd ../tests
npm test                 # end to end (first time: npx playwright install chromium)
npm run test:backend     # simulation and MCP server
npm run test:issues      # one test per reported issue
```

In `backend/`, `npm run typecheck` checks the simulation and `npm run mcp` starts the MCP server.

## Layout

| Path | What it is |
| --- | --- |
| `frontend/` | Next.js app and its in-browser simulation (`frontend/lib/sim.ts`) |
| `backend/` | Python data scripts, plus the simulation and MCP server for AI tools (`sim/`, `mcp/`) |
| `data/` | All data: `site/` is what the app serves, `cache/` is the local HTTP cache |
| `tests/` | All tests |

## Routing

"Plan it for me" solves the plan exactly (a minimum-cost flow in `frontend/lib/sim.ts`): as many ambulances as
possible stay within every hospital's limit, with the least total driving. If there is not enough room, the rest is
shared among nearby hospitals by size. A graph neural net (`frontend/lib/net.ts`, about 150k weights) is trained
on those exact plans and drafts its own in the browser. In testing its draft drove 0.4% more than the optimum on
average and matched it exactly 43% of the time, so the solver always decides the plan and the panel shows how far
off the draft was. To retrain, see `scripts/plans.mjs` and `scripts/train-net.py`.

## Data

- Hospitals: CMS Provider Data. Locations: U.S. Census Geocoder and OpenStreetMap.
- Road routes: OSRM, using data (c) OpenStreetMap contributors.
- Map tiles and aerial photos: Esri.

To rebuild: `python backend/build_web.py`, then `python backend/highways.py`. Both use public services, cache every
response in `data/cache/` and pause between route requests. No routing calls happen while the app runs.
