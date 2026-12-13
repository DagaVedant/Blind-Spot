# Backend

## Data

Needs Python 3.9+ and `requests`.

```
python3 data/build.py NH      # one or more states
python3 data/build.py --all   # every state, over an hour the first time, resumes if stopped
```

Writes `web/public/data/<STATE>.json`, `web/public/data/index.json` and `data/build_report.txt`.

### If CMS answers HTTP 403

Open these pages in a browser and use their download button, then put the CSV files
in `data/cache/cms/` (any file name). The script uses them instead of the API.

- Hospital list: https://data.cms.gov/provider-data/dataset/xubh-q36u
- Volume and wait: https://data.cms.gov/provider-data/dataset/yv7e-xc69

### Adding coordinates by hand

Only after finding the hospital on a map. `data/overrides.json`:

```
{ "<facility_id>": { "lat": 0.0, "lon": 0.0, "source": "where you checked" } }
```

## Simulation

Pure TypeScript in `sim/`, same code in the browser and Node. Needs Node 20+.

```
npm install
npm test            # vitest
npm run typecheck
```

Every assumed number is in `sim/assumptions.ts`. `YEARLY_VISITS` and `AMBULANCE_SHARE` are
PLACEHOLDERS until `docs/SOURCES.md` has real ones; changing them needs no other code change.

Cascade rule: a receiver pushed past its spare room keeps exactly that room, passes the excess on
to its own neighbors, and takes no more. Its own normal patients stay. (The first version closed
the whole hospital and forwarded all its patients; on NH data one medium hospital offline then
overloaded 77 hospitals, which is not credible.)

## MCP server

Tools: `find_hospital`, `run_scenario`, `rank_critical`, `reroute_plan`, `write_briefing`.
It reads `web/public/data/<STATE>.json`, so build that state first.

Add it to Claude Code (one command, absolute paths; adjust the two folders if yours differ):

```
claude mcp add cyberdivert -- /Users/ananjaysharma/tools/node-v26.15.0-darwin-arm64/bin/node "/Users/ananjaysharma/blind spot/node_modules/tsx/dist/cli.mjs" "/Users/ananjaysharma/blind spot/mcp/server.ts"
```

With `node` on your PATH it is: `claude mcp add cyberdivert -- npx --prefix "<repo>" tsx "<repo>/mcp/server.ts"`.
