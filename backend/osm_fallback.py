"""Coordinates from OpenStreetMap Nominatim for hospitals the Census geocoder missed.

  python3 data/osm_fallback.py     (needs data/build_report.txt from a build; resumes from data/cache/osm.json)

At most 1 request per second. A result is kept only if OpenStreetMap places it in the
hospital's own state. Everything it finds is listed in the build report as "OpenStreetMap".
"""
import json
import re
import subprocess
import sys
import time
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "cache" / "osm.json"
sys.path.insert(0, str(ROOT / "backend"))
import build  # noqa: E402


def lookup(query, state):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": query, "format": "jsonv2", "countrycodes": "us", "addressdetails": 1, "limit": 3})
    out = subprocess.run(["curl", "-s", "-m", "30", "-A", "cyberdivert-hackathon", url],
                         capture_output=True, text=True).stdout
    try:
        results = json.loads(out)
    except ValueError:
        return "error"
    for r in results:
        if r.get("address", {}).get("ISO3166-2-lvl4", "") == "US-" + state:
            return {"lat": float(r["lat"]), "lon": float(r["lon"]), "found": r["display_name"]}
    return None


def main():
    rep = {k: [] for k in ("edv_only", "unmatched", "no_zip_match", "overridden", "unknown_edv",
                           "unknown_op18b", "assumed")}
    rep.update(no_ed=0, psychiatric=0, types=build.Counter())
    hospitals = build.load_hospitals(rep)
    got = {}
    cache = json.loads(CACHE.read_text()) if CACHE.exists() else {}
    todo = [h for h in build.geocode(hospitals, rep) and [] or hospitals if "lat" not in h]
    for n, h in enumerate(todo):
        if h["id"] in cache:
            continue
        for q in (f"{h['name']}, {h['city']}, {h['state']}", f"{h['address']}, {h['city']}, {h['state']} {h['zip']}"):
            time.sleep(1.1)
            r = lookup(q, h["state"])
            if r == "error":
                time.sleep(5)
                r = lookup(q, h["state"])
            if isinstance(r, dict):
                r["query"] = q
                break
        cache[h["id"]] = r if isinstance(r, dict) else None
        CACHE.write_text(json.dumps(cache, indent=0))
        print(f"{n + 1}/{len(todo)} {h['id']} {h['name']}: {'found' if cache[h['id']] else 'none'}", flush=True)


if __name__ == "__main__":
    main()
