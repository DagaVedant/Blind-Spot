"""Road lines for the sandbox's highway jams: one OSRM request per interstate. Run from the repo root."""
import json
from build import OSRM, OUT, fetch, simplify

# (lat, lon) towns the interstate passes, New England only for now
ROADS = {
    "I-95": [(41.03, -73.62), (41.30, -72.93), (41.36, -72.10), (41.82, -71.42), (42.23, -71.17), (42.50, -71.20),
             (43.08, -70.77), (43.66, -70.33), (44.34, -69.79), (44.80, -68.80), (46.13, -67.84)],
    "I-93": [(42.20, -71.10), (42.36, -71.06), (42.76, -71.22), (43.21, -71.54), (44.30, -71.77), (44.43, -72.02)],
    "I-91": [(41.30, -72.92), (41.77, -72.68), (42.10, -72.59), (42.85, -72.56), (43.65, -72.32), (44.42, -72.01)],
    "I-90": [(42.33, -73.37), (42.10, -72.59), (42.20, -71.84), (42.35, -71.06)],
}

out = {}
for name, stops in ROADS.items():
    points = ";".join(f"{lon},{lat}" for lat, lon in stops)
    url = f"{OSRM}route/v1/driving/{points}?overview=full&geometries=geojson&continue_straight=true"
    line = json.loads(fetch(url, pause=1.1))["routes"][0]["geometry"]["coordinates"]
    out[name] = [[round(lat, 4), round(lon, 4)] for lon, lat in simplify(line, 0.002)]
    print(name, len(out[name]))
(OUT / "highways.json").write_text(json.dumps(out, separators=(",", ":")))
