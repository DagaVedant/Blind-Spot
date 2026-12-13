# CyberDivert

When a hospital is taken offline by a cyberattack, see where its ambulances go and which neighbors overload.

Built for the Blind Spot hackathon, December 12-13, 2026.

A demonstration only: the numbers are estimates and simulated limits. Do not use it for dispatch or care decisions.

## Run the web app

Needs Node 24 or newer.

```
cd web
npm ci
npm run dev
```

Then open http://localhost:3000.

## Deploy

The app is a static export: there is no server, database or API key.

```
cd web
npm ci
npm run build
```

Upload `web/out` to any static host (on Vercel, set the root directory to `web`). Outside Vercel, set
`SITE_URL` to the public address when building so link previews get the right image URL.

To roll back, redeploy the previous commit.

## Test

```
cd web
npm test                 # unit tests
npm run build
npm run test:e2e         # end to end (first time: npx playwright install chromium)
npm run test:issues      # one test per reported issue
```

The simulation and MCP server in the repo root: `npm ci`, then `npm test`, `npm run typecheck` or `npm run mcp`.

## Layout

| Path | What it is |
| --- | --- |
| `web/` | Next.js app and its simulation (`web/lib/sim.ts`) |
| `web/public/data/` | Prebuilt hospital, route and highway data |
| `data/` | Python scripts that build that data |
| `sim/`, `mcp/` | Simulation and MCP server for AI tools |

## Data

- Hospitals: CMS Provider Data. Locations: U.S. Census Geocoder and OpenStreetMap.
- Road routes: OSRM, using data (c) OpenStreetMap contributors.
- Map tiles and aerial photos: Esri.

To rebuild: `python data/build_web.py`, then `python data/highways.py`. Both use public services, cache every
response in `data/cache/` and pause between route requests. No routing calls happen while the app runs.
