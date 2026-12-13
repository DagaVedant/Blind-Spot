# Overflow
## Built by Vedant Daga and Ananjay Sharma for the Blind Spot 2026

[![CI](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml/badge.svg)](https://github.com/DagaVedant/Overflow/actions/workflows/ci.yml)

**See which hospitals a cyberattack would overwhelm, before it happens.**

Take any of 4,467 U.S. emergency hospitals offline and see where its ambulances could go and which neighbors overload.


**Live demo: https://overflow-blindspot.vercel.app/**

![Overflow with Concord Hospital offline, showing nearby hospitals on the map](frontend/public/og.png)

## The blind spot

A hospital cyberattack makes headlines, but after the news the harm keeps spreading to neighboring emergency rooms,
which can see extra patients for up to four weeks
([Abouk and Powell, JAMA, 2024](https://jamanetwork.com/journals/jama/fullarticle/2819300)) with little attention.
Overflow helps solve this by showing which hospitals are most likely to be overwhelmed when a cyberattack occurs so
that hospitals can prepare before time.

## Inspiration

Every year, ransomware attacks target more & more hospitals. After the news, the patients still need help, & affected hospitals can't give them that care. That problem was our inspiration to build Overflow to help hospitals figure out how to distribute these patients to nearby hospitals efficiently, without forcing nearby ERs to absorb a huge influx.

## Why It Matters & Its Affects

In a 2021 San Diego attack, ambulance arrivals at two nearby emergency rooms rose 35% ([Dameff et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC10167570/)). This causes slowdowns, inefficient routing, & risks lives. For over twenty years, the Institute of Medicine has warned that U.S. emergency care is at "the breaking point," with about 500,000 ambulance diversions a year. Today, ransomware adds to the strain: from 2016 to 2021, 374 attacks hit U.S. healthcare, exposing nearly 42 million patients' records (Neprash, JAMA Health Forum, 2022).

## Background research

Ransomware attacks on U.S. health care providers more than doubled from 2016 to 2021, and almost half disrupted care ([Neprash et al., JAMA Health Forum, 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9856685/)). In a 2021 San Diego attack, ambulance arrivals at two nearby ERs rose 35% ([Dameff et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC10167570/)), and after attacks in California, ER visits at nearby hospitals rose by about 7% ([Abouk and Powell, JAMA, 2024](https://jamanetwork.com/journals/jama/article-abstract/2819300)). The damage from these attacks reaches far past the hospital that was hit. That matters because heart attack patients died more often when their nearest ER turned ambulances away for 12 hours or more in a day ([Shen and Hsia, JAMA, 2011](https://pmc.ncbi.nlm.nih.gov/articles/PMC4109302/)).

Today's answers are Excel spreadsheets, checklists and recommendations, with nothing that focuses on the ripple effect of an attack. We checked papers, government programs and vendor products, and did not find a free software tool that lets county planners and hospital staff simulate these attacks and prepare ahead of time.

## How Overflow Works

In Overflow, you can select any of the 4,467 hospitals & set its status to offline. Its ambulances are immediately redirected to a nearby center, routed based on size & driving time. If a hospital becomes overloaded, hospitals pass the excess on, displaying stress spreading in waves. You can also modify a sandbox with conditions like natural disasters, or request an AI-powered routing plan. AI agents can also run these tests through our MCP server. And all of this runs on public CMS, Census & OpenStreetMap data.

## Features

- Take one or more hospitals offline and watch ambulances move to nearby ones, shared by hospital size and drive time.
- See stress spread in waves: a hospital over its limit passes the excess on.
- **Plan it for me**: an exact routing plan with the least total driving.
- Sandbox: draw flu outbreaks, snow, ice, hurricanes, tornadoes, traffic or road closures, add highway jams, and
  change demand, road speed and the capacity limit.
- Share a scenario by copying the page address.
- MCP server, so AI agents can run the same kinds of tests.

## How to use it

1. Open the live demo and click a hospital.
2. Take it offline. The panel shows how many ambulances need a new destination each day.
3. Adjust the ambulances sent to each neighbor, or press **Plan it for me**.
4. Open **Sandbox** to add disasters or traffic and see how the plan changes.

## How It’s Unique & What’s Next

While systems such as ReddiNet report & model these diversions, we didn't find any open tool that lets hospital staff rehearse an attack before it happens to prepare. We plan to improve accuracy with live bed data, traffic estimates, & weather API-based delay tracking, & see how a hospital would use Overflow through genuine case testing.

## Tech stack

| Used for | Tools |
| --- | --- |
| Static web app | ![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white) ![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=white) ![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white) ![Leaflet](https://img.shields.io/badge/Leaflet-199900?logo=leaflet&logoColor=white) |
| Data building and model training | ![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white) |
| MCP server | ![Model Context Protocol SDK](https://img.shields.io/badge/MCP_SDK-000000?logo=modelcontextprotocol&logoColor=white) ![Zod](https://img.shields.io/badge/Zod-3E67B1?logo=zod&logoColor=white) |
| Tests | ![Node test runner](https://img.shields.io/badge/Node_test_runner-3C873A?logo=nodedotjs&logoColor=white) ![Playwright](https://img.shields.io/badge/Playwright-2EAD33) |

## Routing

A solver works out the exact plan (a minimum-cost flow in `frontend/lib/sim.ts`): as many ambulances as
possible stay within every hospital's limit, with the least total driving. If there is not enough room, the rest is
shared among nearby hospitals by size.

"Plan it for me" routes with the graph neural net in `neural-network/` (about 800k weights), trained on those
exact plans. Its plan is used when it places as many patients with at most 5% more total driving than the exact one;
otherwise the exact plan is used. On its own, in testing, the net drove 0.15% more than the optimum on average and
matched it exactly 66% of the time. To retrain, see `neural-network/plans.mjs` and
`neural-network/train-net.py`.

## Data

- Hospitals: CMS Provider Data. Locations: U.S. Census Geocoder and OpenStreetMap.
- Road routes: OSRM, using data (c) OpenStreetMap contributors.
- Map tiles and aerial photos: Esri.

To rebuild: `pip install -r backend/requirements.txt`, then `python backend/build_web.py` and
`python backend/highways.py`. Both use public services, cache every
response in `data/cache/` and pause between route requests. No routing calls happen while the app runs.

## Challenges

- Making the routing plan exact: ambulances are placed with a minimum-cost flow, and rounding must never strand
  one or push a hospital past its limit.
- Keeping the map responsive with thousands of hospitals, while running entirely in the browser.

## Limitations

- Ambulance counts are estimated from CMS emergency volume bands, and capacity limits are simulated.
- No live bed, staffing or traffic data.
- Not validated against a real outage or with hospital staff.

## Run the web app

Needs Node 24 or newer.

```
npm ci
npm run dev
```

Then open http://localhost:3000.

## Configuration

No API keys or `.env` file are needed.

## MCP server

AI agents can use the simulation through five tools: `find_hospital`, `run_scenario`, `reroute_plan`,
`rank_critical` and `write_briefing`. The server sends agents instructions on how to run a simulation when they
connect. It answers with the same routing the map uses. It needs the `npm ci` above, and runs from the repo root.

Each client has its own folder:

| Client | Folder | Setup |
| --- | --- | --- |
| Claude Code | `claude-mcp/` | Run `claude --mcp-config claude-mcp/mcp.json`. |
| Codex | `codex-mcp/` | Run `codex mcp add overflow -- node node_modules/tsx/dist/cli.mjs backend/mcp/server.ts`. |
| Cursor | `cursor-mcp/` | Copy `mcp.json` into `.cursor/`, then enable `overflow` in the MCP settings. |
| GitHub Copilot in VS Code | `copilot-mcp/` | Copy `mcp.json` into `.vscode/`, start `overflow` and use agent mode. |
| GitHub Copilot CLI | | Run `/mcp add`, type `local`, command `node node_modules/tsx/dist/cli.mjs backend/mcp/server.ts`. |
| Ollama | `ollama-mcp/` | Ollama has no MCP support of its own. Use a bridge such as [ollmcp](https://github.com/jonigl/mcp-client-for-ollama) with a model that can call tools: `uvx ollmcp --servers-json ollama-mcp/mcp.json --model qwen3` |

Any other MCP client can run the same `node` command over stdio. `npm run test:mcp` starts the server from each
checked-in config.

## Layout

| Path | What it is |
| --- | --- |
| `frontend/` | Next.js app, its in-browser simulation (`frontend/lib/sim.ts`) and the data it serves (`frontend/public/data/`) |
| `neural-network/` | The route network: model code, weights (`net.json`) and training scripts |
| `backend/` | Python data scripts and the MCP server for AI tools (`mcp/`) |
| `data/` | Manual location overrides and the local HTTP cache |
| `scripts/` | Build step and the static server used by tests |
| `tests/` | Unit, MCP and browser tests |

## Tests

```
npm test
npm run test:mcp
npx playwright install chromium
npm run test:e2e
```

## AI Use

We used Gemini & Claude to help us research & used Github Copilot & local Ollama models to assist us with code, managing conflicting PRs, & finding bugs for us to fix issues.

## License

[MIT](LICENSE). The bundled Lora and Work Sans fonts use the SIL Open Font License, and hospital, route and map data keep their providers' terms.
