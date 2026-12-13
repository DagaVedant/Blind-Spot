"""Build CyberDivert hospital data.

  python3 data/build.py NH [ME ...]   build some states
  python3 data/build.py --all         build every state (over an hour the first time)

Every response is cached in data/cache/, so a stopped run resumes where it was.
If the CMS API refuses requests, download the two CSV files from the CMS dataset
pages into data/cache/cms/ and run again (see docs/BACKEND.md).
"""
import csv
import hashlib
import heapq
import io
import json
import math
import re
import subprocess
import sys
import time
from collections import Counter
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "cache"
OUT = ROOT / "web" / "public" / "data"
REPORT = ROOT / "data" / "build_report.txt"
OVERRIDES = ROOT / "data" / "overrides.json"

CMS = "https://data.cms.gov/provider-data/api/1/datastore/query/%s/0"
GEOCODER = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"
OSRM = "https://router.project-osrm.org/table/v1/driving/%s?sources=0&annotations=duration"

BANDS = {"low", "medium", "high", "very high"}
CANDIDATES = 15  # nearest by straight line, sent to OSRM
KEEP = 8         # fastest by road, kept as neighbors
STEPS = 2        # neighbor steps included in a state file

session = requests.Session()
session.headers["User-Agent"] = "cyberdivert-hackathon"


# --- CMS -------------------------------------------------------------------

def norm(column):
    """'City/Town' in the CSV and 'citytown' in the API become the same key."""
    return re.sub(r"[^a-z0-9]", "", column.lower())


def cms_csv(dataset):
    """Rows of a hand-downloaded CSV whose header matches the dataset, or None."""
    need = {"xubh-q36u": "emergencyservices", "yv7e-xc69": "measureid"}[dataset]
    for path in sorted((CACHE / "cms").glob("*.csv")):
        with open(path, newline="", encoding="utf-8-sig") as f:
            rows = csv.reader(f)
            header = [norm(c) for c in next(rows)]
            if need in header and "facilityid" in header and "state" in header:
                return path, [dict(zip(header, r)) for r in rows]
    return None


def cms_rows(dataset, measure=None):
    found = cms_csv(dataset)
    if found:
        path, rows = found
        print(f"CMS {dataset}: using {path.name}")
        return [r for r in rows if measure is None or r["measureid"] == measure]

    cache = CACHE / f"cms_{dataset}_{measure or 'all'}.json"
    if cache.exists():
        return json.loads(cache.read_text())
    rows, count = [], None
    while count is None or len(rows) < count:
        params = {"limit": 1500, "offset": len(rows)}
        if measure:
            params["conditions[0][property]"] = "measure_id"
            params["conditions[0][value]"] = measure
        r = session.get(CMS % dataset, params=params, timeout=90)
        if r.status_code == 403:
            sys.exit(f"CMS refused the request for {dataset} (HTTP 403). Download the CSV "
                     "by hand into data/cache/cms/, see docs/BACKEND.md.")
        r.raise_for_status()
        body = r.json()
        count = int(body["count"])
        if not body["results"]:
            sys.exit(f"CMS {dataset}: got {len(rows)} of {count} rows, then an empty page")
        rows += [{norm(k): v for k, v in row.items()} for row in body["results"]]
    cache.write_text(json.dumps(rows))
    return rows


def load_hospitals(rep):
    edv, op18b = {}, {}
    for row in cms_rows("yv7e-xc69", "EDV"):
        score = row["score"].strip().lower()
        if score in BANDS:
            edv[row["facilityid"]] = score
        elif score != "not available":
            rep["unknown_edv"].append(f"{row['facilityid']}: {row['score']!r}")
    for row in cms_rows("yv7e-xc69", "OP_18b"):
        score = row["score"].strip()
        if re.fullmatch(r"\d+", score):
            op18b[row["facilityid"]] = int(score)
        elif score.lower() != "not available":
            rep["unknown_op18b"].append(f"{row['facilityid']}: {row['score']!r}")

    hospitals = []
    for row in cms_rows("xubh-q36u"):
        hid, kind = row["facilityid"], row["hospitaltype"]
        has_er = row["emergencyservices"].strip().lower() == "yes"
        label = f"{hid} {row['facilityname']} ({row['citytown']}, {row['state']})"
        if not has_er and hid not in edv:
            rep["no_ed"] += 1
            continue
        if "psychiatric" in kind.lower():
            rep["psychiatric"] += 1
            continue
        if not has_er:
            rep["edv_only"].append(label)
        assumed = hid not in edv
        band = edv.get(hid) or ("low" if "critical access" in kind.lower() else "medium")
        if assumed:
            rep["assumed"].append(f"{label}: {band}")
        rep["types"][kind] += 1
        hospitals.append({
            "id": hid, "name": row["facilityname"], "state": row["state"], "city": row["citytown"],
            "edv": band, "edvAssumed": assumed, "op18b": op18b.get(hid),
            "address": row["address"], "zip": row["zipcode"],
        })
    return hospitals


# --- coordinates -----------------------------------------------------------

def geocode_batch(rows):
    """rows: [(id, street, city, state, zip)] -> {id: [lon, lat] or None}"""
    buf = io.StringIO()
    csv.writer(buf).writerows(rows)
    for wait in (2, 4, 8, None):
        try:
            r = session.post(GEOCODER, files={"addressFile": ("a.csv", buf.getvalue(), "text/csv")},
                             data={"benchmark": "Public_AR_Current"}, timeout=600)
            r.raise_for_status()
            break
        except requests.RequestException as e:
            if wait is None:
                sys.exit(f"Census geocoder failed: {e}. Run again to resume.")
            time.sleep(wait)
    out = {row[0]: None for row in rows}
    for line in csv.reader(io.StringIO(r.text)):
        if len(line) > 5 and line[2] == "Match":
            lon, lat = line[5].split(",")
            out[line[0]] = [float(lon), float(lat)]
    return out


def geocode(hospitals, rep):
    cache_file = CACHE / "geocode.json"
    cache = json.loads(cache_file.read_text()) if cache_file.exists() else {}

    def run(todo, with_zip):
        key = lambda h: "|".join([h["address"], h["city"], h["state"], h["zip"] if with_zip else ""])
        missing = [h for h in todo if key(h) not in cache]
        for i in range(0, len(missing), 1000):
            chunk = missing[i:i + 1000]
            print(f"geocoding {i + len(chunk)}/{len(missing)} (zip: {with_zip})", flush=True)
            got = geocode_batch([(h["id"], h["address"], h["city"], h["state"],
                                  h["zip"] if with_zip else "") for h in chunk])
            cache.update({key(h): got[h["id"]] for h in chunk})
            cache_file.write_text(json.dumps(cache))
        for h in todo:
            if cache[key(h)]:
                h["lon"], h["lat"] = cache[key(h)]
        return [h for h in todo if not cache[key(h)]]

    failed = run(hospitals, True)
    still = run(failed, False)
    still_ids = {h["id"] for h in still}
    rep["no_zip_match"] = [f"{h['id']} {h['name']} ({h['city']}, {h['state']})"
                           for h in failed if h["id"] not in still_ids]
    overrides = json.loads(OVERRIDES.read_text())
    for h in hospitals:
        if h["id"] in overrides:
            h["lat"], h["lon"] = overrides[h["id"]]["lat"], overrides[h["id"]]["lon"]
            rep["overridden"].append(h["id"])
    osm_file = CACHE / "osm.json"
    osm = json.loads(osm_file.read_text()) if osm_file.exists() else {}
    for h in hospitals:
        if "lat" not in h and osm.get(h["id"]):
            h["lat"], h["lon"] = osm[h["id"]]["lat"], osm[h["id"]]["lon"]
            rep["osm"].append(f"{h['id']} {h['name']} ({h['city']}, {h['state']}) -> {osm[h['id']]['found'][:90]}")
    for h in hospitals:
        if "lat" not in h:
            rep["unmatched"].append(f"{h['id']} {h['name']}: {h['address']}, {h['city']}, {h['state']} {h['zip']}")
    return [h for h in hospitals if "lat" in h]


def in_bounds(h):
    lat, lon = h["lat"], h["lon"]
    boxes = {
        "AK": [(51, 72, -180, -129), (51, 72, 172, 180)], "HI": [(18, 23, -161, -154)],
        "PR": [(17, 19, -68, -65)], "VI": [(17, 19, -66, -64)], "GU": [(13, 14, 144, 145.5)],
        "MP": [(14, 21, 144, 147)], "AS": [(-15, -10, -172, -168)],
    }.get(h["state"], [(24, 50, -125, -66)])
    return any(s <= lat <= n and w <= lon <= e for s, n, w, e in boxes)


# --- drive times -----------------------------------------------------------

def km(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    x = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(x))


last_request = 0.0


def osrm(coords):
    """OSRM response for a coordinate string, or None after retries. At most 1 request per second."""
    global last_request
    path = CACHE / "osrm" / (hashlib.sha1(coords.encode()).hexdigest() + ".json")
    if path.exists():
        return json.loads(path.read_text())
    for backoff in (2, 4, 8, None):
        time.sleep(max(0, last_request + 1.05 - time.time()))
        last_request = time.time()
        # curl, not requests: Apple's Python (LibreSSL 2.8) fails OSRM's TLS handshake
        proc = subprocess.run(["curl", "-s", "-m", "30", "-A", "cyberdivert-hackathon", "-w", "\n%{http_code}",
                               OSRM % coords], capture_output=True, text=True)
        body, _, status = proc.stdout.rpartition("\n")
        if status == "200":
            try:
                data = json.loads(body)
            except ValueError:
                data = {}
            if data.get("code") == "Ok":
                path.write_text(body)
                return data
        if status and status != "000" and status != "429" and not status.startswith("5"):
            return None
        if backoff:
            time.sleep(backoff)
    return None


def add_neighbors(h, hospitals, rep):
    if "neighbors" in h:
        return
    near = heapq.nsmallest(CANDIDATES, (o for o in hospitals if o is not h), key=lambda o: km(h, o))
    data = osrm(";".join(f"{o['lon']:.5f},{o['lat']:.5f}" for o in [h] + near))
    if data is None:
        rep["osrm_failed"].append(f"{h['id']} {h['name']} ({h['city']}, {h['state']})")
        h["neighbors"] = []
        return
    snap = data["sources"][0].get("distance", 0)
    if snap > 1000:
        rep["far_from_road"].append(f"{h['id']} {h['name']} ({h['state']}): {snap:.0f} m")
    times = [(sec, o["id"]) for sec, o in zip(data["durations"][0][1:], near) if sec is not None]
    h["neighbors"] = [{"id": i, "minutes": round(sec / 60, 1)} for sec, i in sorted(times)[:KEEP]]


# --- output ----------------------------------------------------------------

FIELDS = ("id", "name", "state", "city", "lat", "lon", "edv", "edvAssumed", "op18b", "neighbors")


def build_state(state, hospitals, by_id, rep):
    included = {h["id"] for h in hospitals if h["state"] == state}
    own, frontier = len(included), sorted(included)
    if not own:
        sys.exit(f"{state}: no hospitals, refusing to write an empty file")
    for step in range(STEPS + 1):  # the outermost step needs its own drive times too
        for n, hid in enumerate(frontier):
            add_neighbors(by_id[hid], hospitals, rep)
            if n % 25 == 0:
                print(f"{state} step {step}: {n + 1}/{len(frontier)}", flush=True)
        if step < STEPS:
            frontier = sorted({n["id"] for hid in frontier for n in by_id[hid]["neighbors"]} - included)
            included |= set(frontier)
    rows = [{f: by_id[i][f] for f in FIELDS} for i in sorted(included)]
    (OUT / f"{state}.json").write_text(json.dumps(rows, separators=(",", ":"), ensure_ascii=False))
    rep["states"][state] = (own, len(rows))


def write_report(rep):
    def section(title, rows):
        return [f"\n{title}: {len(rows)}"] + [f"  {r}" for r in rows]

    out = ["CyberDivert data build report (generated by data/build.py)", "",
           f"Hospitals included nationally: {rep['included']}",
           f"Left out, no emergency service and no volume band: {rep['no_ed']}",
           f"Left out, psychiatric: {rep['psychiatric']}",
           f"Left out, no coordinates: {len(rep['unmatched'])}",
           f"Coordinates from data/overrides.json: {len(rep['overridden'])}", "", "Included by type:"]
    out += [f"  {k}: {v}" for k, v in rep["types"].most_common()]
    out += ["", "State files in this run (own hospitals / with two neighbor steps):"]
    out += [f"  {s}: {a} / {b}" for s, (a, b) in rep["states"].items()]
    out += section("Included only because of a volume band (CMS says no emergency service)", rep["edv_only"])
    out += section("No coordinates found, left out", rep["unmatched"])
    out += section("Coordinates from OpenStreetMap, not Census: not hand-checked, spot-check on a map", rep["osm"])
    out += section("Matched only without the zip code, worth checking", rep["no_zip_match"])
    out += section("Drive times failed, hospital has NO neighbors until a rerun succeeds", rep["osrm_failed"])
    out += section("More than 1 km from the nearest road in OSRM", rep["far_from_road"])
    out += section("Unknown EDV values", rep["unknown_edv"])
    out += section("Unknown OP_18b values", rep["unknown_op18b"])
    out += section("Volume band assumed (low for Critical Access, else medium)", rep["assumed"])
    REPORT.write_text("\n".join(out) + "\n")


def main(args):
    if not args:
        sys.exit(__doc__)
    for d in (CACHE / "osrm", CACHE / "cms", OUT):
        d.mkdir(parents=True, exist_ok=True)
    rep = {k: [] for k in ("edv_only", "unmatched", "no_zip_match", "overridden", "osm", "osrm_failed",
                           "far_from_road", "unknown_edv", "unknown_op18b", "assumed")}
    rep.update(no_ed=0, psychiatric=0, included=0, types=Counter(), states={})

    hospitals = load_hospitals(rep)
    dupes = [i for i, n in Counter(h["id"] for h in hospitals).items() if n > 1]
    if dupes:
        sys.exit(f"duplicate hospital ids: {dupes}")
    wanted = None if args == ["--all"] else [a.upper() for a in args]
    if wanted and set(wanted) - {h["state"] for h in hospitals}:
        sys.exit(f"no hospitals for: {sorted(set(wanted) - {h['state'] for h in hospitals})}")

    hospitals = geocode(hospitals, rep)
    # --all covers every state that still has a hospital with coordinates; a requested state with none is an error
    states = sorted({h["state"] for h in hospitals}) if wanted is None else wanted
    rep["included"] = len(hospitals)
    outside = [f"{h['id']} {h['name']} {h['state']} {h['lat']},{h['lon']}" for h in hospitals if not in_bounds(h)]
    if outside:
        sys.exit("coordinates outside US bounds:\n" + "\n".join(outside))

    by_id = {h["id"]: h for h in hospitals}
    index = [{f: h[f] for f in ("id", "name", "state", "lat", "lon", "edv")}
             for h in sorted(hospitals, key=lambda h: h["id"])]
    (OUT / "index.json").write_text(json.dumps(index, separators=(",", ":"), ensure_ascii=False))
    for state in states:
        build_state(state, hospitals, by_id, rep)
        write_report(rep)
    print(f"done: {len(states)} state file(s), {len(hospitals)} hospitals nationally, "
          f"{len(rep['unmatched'])} without coordinates, {len(rep['osrm_failed'])} drive-time failures")


if __name__ == "__main__":
    main(sys.argv[1:])
