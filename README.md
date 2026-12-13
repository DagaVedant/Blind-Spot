# Overflow

[![CI](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml/badge.svg)](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml)

**See which hospitals a cyberattack would overwhelm, before it happens.**

Take any of 4,467 U.S. emergency hospitals offline and see where its ambulances could go and which neighbors overload.
Built by Vedant Daga and Ananjay Sharma for the Blind Spot hackathon, December 12-13, 2026.

**Live demo: https://overflow-blindspot.vercel.app/**

![Overflow with Concord Hospital offline, showing nearby hospitals on the map](frontend/public/og.png)

> A demonstration only: the numbers are estimates and simulated limits. Do not use it for dispatch or care decisions.

## The blind spot

A hospital cyberattack makes headlines, but after the news the harm keeps spreading to neighboring emergency rooms,
which can see extra patients for up to four weeks
([Abouk and Powell, JAMA, 2024](https://jamanetwork.com/journals/jama/fullarticle/2819300)) with little attention.
Overflow helps solve this by showing which hospitals are most likely to be overwhelmed when a cyberattack occurs so
that hospitals can prepare before time.

## Inspiration

Every year, ransomware attacks target more hospitals. After the news, patients still need help, and affected hospitals
can't give them that care. We built Overflow to help hospitals work out how to spread those patients across nearby
hospitals without forcing a few emergency rooms to absorb a huge influx.

## Why it matters

- In a 2021 San Diego attack, ambulance arrivals at two nearby emergency departments rose 35%
  ([Dameff et al., 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10167570/)).
- In 2006 the Institute of Medicine warned that U.S. emergency care was at "the breaking point", with about 500,000
  ambulances diverted in 2003.
- From 2016 to 2021, 374 ransomware attacks hit U.S. health care delivery organizations, exposing the records of
  nearly 42 million patients (Neprash et al., JAMA Health Forum, 2022).

## Features

- Take one or more hospitals offline and watch ambulances move to nearby ones, shared by hospital size and drive time.
- See stress spread in waves: a hospital over its limit passes the excess on.
- **Plan it for me**: an exact routing plan, with a neural network's draft shown for comparison.
- Sandbox: draw flu outbreaks, snow, ice, hurricanes, tornadoes, traffic or road closures, add highway jams, and
  change demand, road speed and the capacity limit.
- Share a scenario by copying the page address.
- MCP server, so AI agents can run the same kinds of tests.

## How to use it

1. Open the live demo and click a hospital.
2. Take it offline. The panel shows how many ambulances need a new destination each day.
3. Adjust the ambulances sent to each neighbor, or press **Plan it for me**.
4. Open **Sandbox** to add disasters or traffic and see how the plan changes.

## Tech stack

Next.js, React, TypeScript and Leaflet (static site); Python for data building and model training; the Model Context
Protocol SDK and Zod for the MCP server; Node's test runner and Playwright for tests.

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

## Configuration

No API keys or `.env` file are needed.

| Variable | When to set it |
| --- | --- |
| `SITE_URL` | Building for a host other than Vercel, so link previews get the right image URL |

## MCP server

```
cd backend
npm ci
npm run mcp
```

`.mcp.json` registers it as `overflow` for Claude Code, so run `npm ci` in `backend/` and open the repo there.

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

In `backend/`, `npm run typecheck` checks the simulation.

## Layout

| Path | What it is |
| --- | --- |
| `frontend/` | Next.js app and its in-browser simulation (`frontend/lib/sim.ts`) |
| `neural-network/` | An experimental route network: model code, weights (`net.json`) and training scripts |
| `backend/` | Python data scripts, plus the simulation and MCP server for AI tools (`sim/`, `mcp/`) |
| `data/` | All data: `site/` is what the app serves, `cache/` is the local HTTP cache |
| `tests/` | All tests |

## Routing

"Plan it for me" solves the plan exactly (a minimum-cost flow in `frontend/lib/sim.ts`): as many ambulances as
possible stay within every hospital's limit, with the least total driving. If there is not enough room, the rest is
shared among nearby hospitals by size. `neural-network/` holds a graph neural net (about 150k weights) trained on those exact plans. It is an experiment
and the app does not use it: in testing its plans drove 0.4% more than the optimum on average and matched it exactly
43% of the time. To retrain, see `neural-network/plans.mjs` and `neural-network/train-net.py`.

## Data

- Hospitals: CMS Provider Data. Locations: U.S. Census Geocoder and OpenStreetMap.
- Road routes: OSRM, using data (c) OpenStreetMap contributors.
- Map tiles and aerial photos: Esri.

To rebuild: `python backend/build_web.py`, then `python backend/highways.py`. Both use public services, cache every
response in `data/cache/` and pause between route requests. No routing calls happen while the app runs.

## Challenges

- Making the routing plan exact: ambulances are placed with a minimum-cost flow, and rounding must never strand
  one or push a hospital past its limit.
- Keeping the map responsive with thousands of hospitals, while running entirely in the browser.

## Limitations

- Ambulance counts are estimated from CMS emergency volume bands, and capacity limits are simulated.
- No live bed, staffing or traffic data.
- Not validated against a real outage or with hospital staff.

## What's next

ReddiNet and similar systems report and model diversions. We did not find an open tool that lets hospital staff
rehearse an attack before it happens. Next we want to add live bed data, traffic estimates and weather-API delay
tracking, and to test Overflow on real cases with hospitals.

## AI use

We used Gemini and Claude to help us research, and GitHub Copilot and local Ollama models to help write code, manage
conflicting pull requests and find bugs for us to fix.
