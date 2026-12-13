"""Build web/public/data/NH.json (the whole US; the name is from the NH-only start) and road routes. Standard library only.

Run from the repo root: python data/build_web.py
Every HTTP response is cached in data/cache/, so reruns are free.
"""
import bisect, csv, hashlib, io, json, math, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")  

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "cache"
OUT = ROOT / "web" / "public" / "data"
CMS = "https://data.cms.gov/provider-data/api/1/datastore/query/"
OSRM = "https://router.project-osrm.org/"
UA = {"User-Agent": "cyberdivert-hackathon/1.0"}

STATES = ("NH VT ME MA RI CT NY NJ PA DE MD DC VA WV NC SC GA FL OH MI IN IL WI MN IA MO KY TN AL MS AR LA "
          "TX OK KS NE SD ND MT WY CO NM AZ UT NV ID WA OR CA AK HI").split()
MAX_MINUTES = 90        
KEEP = 12               
CLOSED = {              
    "CARNEY HOSPITAL", "NASHOBA VALLEY MEDICAL CENTER", "NORWOOD HOSPITAL",
}

ISLANDS = ("NANTUCKET COTTAGE", "MARTHA'S VINEYARD")


def fetch(url, data=None, headers=None, key=None, pause=0.0):
    path = CACHE / hashlib.sha1((key or url).encode()).hexdigest()
    if path.exists():
        return path.read_bytes()
    time.sleep(pause)
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, data=data, headers={**(UA if "nominatim" in url else {}), **(headers or {})})
            body = urllib.request.urlopen(req, timeout=600).read()
            break
        except Exception:
            if attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))
    CACHE.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    return body


def cms(dataset, state, measure=None):
    cond = [("state", state)] + ([("measure_id", measure)] if measure else [])
    rows = []
    while True:
        q = {"limit": 500}
        if rows:
            q["offset"] = len(rows)
        for i, (prop, value) in enumerate(cond):
            q[f"conditions[{i}][property]"] = prop
            q[f"conditions[{i}][value]"] = value
        page = json.loads(fetch(f"{CMS}{dataset}/0?{urllib.parse.urlencode(q)}"))["results"]
        rows += page
        if len(page) < 500:
            return rows


def title(s):
    s = re.sub(r",\s*THE$|[\s-]+$", "", s.strip(), flags=re.I)
    small = {"and", "of", "the", "at", "for"}
    words = [w if w in ("VA", "UMass", "LLC", "NH") else w.capitalize() for w in s.split()]
    words = [w.lower() if i and w.lower() in small else w for i, w in enumerate(words)]
    out = " ".join(words)
    out = re.sub(r"-\s*(\w)", lambda m: "-" + m[1].upper(), out)
    return re.sub(r"\bMc(\w)", lambda m: "Mc" + m[1].upper(), out).replace("Umass", "UMass")


def load_hospitals():
    hospitals = []
    for state in STATES:
        measures = {m: {r["facility_id"]: r["score"] for r in cms("yv7e-xc69", state, m)}
                    for m in ("EDV", "OP_18b")}
        for r in cms("xubh-q36u", state):
            edv = measures["EDV"].get(r["facility_id"], "")
            reported = edv in ("low", "medium", "high", "very high")
            
            if r["emergency_services"] != "Yes" and not reported:
                continue
            if r["hospital_type"] == "Psychiatric" or r["facility_name"] in CLOSED:
                continue
            op18b = measures["OP_18b"].get(r["facility_id"], "")
            hospitals.append({
                "id": r["facility_id"], "name": title(r["facility_name"]), "state": state,
                "address": title(r["address"]), "city": title(r["citytown"]), "zip": r["zip_code"],
                "edv": edv if reported else "low", "edvReported": reported,
                "op18b": int(op18b) if op18b.isdigit() else None,
            })
    return hospitals


def census(hospitals):
    buf = io.StringIO()
    csv.writer(buf).writerows(
        [h["id"], h["address"], h["city"], h["state"], h["zip"]] for h in hospitals)
    bound = "cyberdivert"
    body = (f"--{bound}\r\nContent-Disposition: form-data; name=\"benchmark\"\r\n\r\nPublic_AR_Current\r\n"
            f"--{bound}\r\nContent-Disposition: form-data; name=\"addressFile\"; filename=\"a.csv\"\r\n"
            f"Content-Type: text/csv\r\n\r\n{buf.getvalue()}\r\n--{bound}--\r\n").encode()
    res = fetch("https://geocoding.geo.census.gov/geocoder/locations/addressbatch", body,
                {"Content-Type": f"multipart/form-data; boundary={bound}"},
                key="census:" + buf.getvalue()).decode()
    found = {}
    for row in csv.reader(io.StringIO(res)):
        if len(row) > 5 and row[2] == "Match":
            lon, lat = row[5].split(",")
            found[row[0]] = (float(lat), float(lon))
    return found


def in_zip(hit, zip_code):
    """Rejects a namesake elsewhere in the country: the hit's postcode must share the ZIP's first two digits."""
    parts = hit["display_name"].split(", ")
    post = parts[-2] if len(parts) > 1 else ""
    return not re.match(r"\d{5}", post) or post[:2] == zip_code[:2]


def nominatim(h, taken):
    """Name, then street address, then any hospital in town, then the town itself."""
    # "Mountain Home, TN" is a VA campus in Johnson City that Nominatim places far away
    city = "Johnson City" if (h["city"], h["state"]) == ("Mountain Home", "TN") else h["city"]
    town = f"{city}, {h['state']}"
    street = re.sub(r"(?i)\bp\.? ?o\.? box \d+,? *", "", h["address"])
    tries = [("name", f"{h['name']}, {town}"), ("address", street and f"{street}, {town}"),
             ("hospital", f"hospital, {town}"), ("city", town)]
    for how, query in tries:
        if not query:
            continue
        url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
            {"q": query, "format": "json", "limit": 1, "countrycodes": "us"})
        for hit in json.loads(fetch(url, pause=1.1)):
            spot = (float(hit["lat"]), float(hit["lon"]))
            # a generic "hospital" hit on a spot already in use is some other hospital
            if in_zip(hit, h["zip"]) and not (how == "hospital" and spot in taken):
                return spot, how
    return None


def geocode(hospitals):
    """Census batch geocoder, then OpenStreetMap Nominatim for the addresses it misses."""
    found = {}
    for i in range(0, len(hospitals), 1000):
        found.update(census(hospitals[i:i + 1000]))
        print(f"  geocoded {min(i + 1000, len(hospitals))}/{len(hospitals)}", flush=True)
    taken = set(found.values())
    for h in hospitals:
        if h["id"] in found:
            h["lat"], h["lon"], h["geocoder"] = *found[h["id"]], "census"
            continue
        hit = nominatim(h, taken)
        if hit:
            (h["lat"], h["lon"]), how = hit
            h["geocoder"] = "city" if how == "city" else "nominatim"
            taken.add(hit[0])
            print(f"  census missed, {how}:", h["name"], h["state"])
        else:
            print("  UNMATCHED, dropped:", h["name"], h["address"], h["city"], h["state"])
    return [h for h in hospitals if "lat" in h]


def km(a, b):
    dlat = (a["lat"] - b["lat"]) * 111
    dlon = (a["lon"] - b["lon"]) * 111 * math.cos(math.radians(a["lat"]))
    return math.hypot(dlat, dlon)


def coords(hs):
    return ";".join(f"{h['lon']:.6f},{h['lat']:.6f}" for h in hs)


def add_neighbors(hs):
    """Drive times to the 30 closest by straight line. Nearby hospitals share one table request,
    which the server caps at 100 places."""
    by_lat = sorted(hs, key=lambda h: h["lat"])
    lats = [h["lat"] for h in by_lat]
    near = {}
    for h in hs:
        band = by_lat[bisect.bisect_left(lats, h["lat"] - 1.4):bisect.bisect_right(lats, h["lat"] + 1.4)]
        near[h["id"]] = sorted((o for o in band if o is not h and km(h, o) <= 150 and not (h["island"] or o["island"])),
                               key=lambda o: km(h, o))[:30]
        h["neighbors"] = []
    done = 0
    batch, places = [], {}
    
    queue = sorted(hs, key=lambda h: (round(h["lat"] * 2), h["lon"]))
    for i, h in enumerate(queue + [None]):
        more = {o["id"]: o for o in [h] + near[h["id"]]} if h else {}
        if batch and (not h or len(places.keys() | more.keys()) > 100):
            done += len(batch)
            table(batch, list(places.values()), near)
            print(f"  tables {done}/{len(hs)}", flush=True)
            batch, places = [], {}
        if h:
            batch.append(h)
            places.update(more)


def table(batch, places, near):
    if len(places) < 2:
        return
    index = {o["id"]: i for i, o in enumerate(places)}
    sources = ";".join(str(index[h["id"]]) for h in batch)
    try:
        res = json.loads(fetch(f"{OSRM}table/v1/driving/{coords(places)}"
                               f"?annotations=duration&sources={sources}", pause=1.1))
    except Exception as e:
        print("  no table:", batch[0]["name"], e, flush=True)
        return
    for h, row in zip(batch, res["durations"]):
        found = sorted((row[index[o["id"]]] / 60, o["id"]) for o in near[h["id"]]
                       if row[index[o["id"]]] is not None and row[index[o["id"]]] / 60 <= MAX_MINUTES)
        h["neighbors"] = [{"id": i, "minutes": round(m, 1)} for m, i in found[:KEEP]]


def simplify(points, tol=0.0004):
    """Douglas-Peucker, about 40 m, so routes still sit on the road when zoomed in."""
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        (ax, ay), (bx, by) = points[a], points[b]
        dx, dy = bx - ax, by - ay
        norm = math.hypot(dx, dy)
        worst, at = 0.0, 0
        for i in range(a + 1, b):
            px, py = points[i]
            d = abs(dx * (ay - py) - dy * (ax - px)) / norm if norm else math.hypot(px - ax, py - ay)
            if d > worst:
                worst, at = d, i
        if worst > tol:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(points, keep) if k]


def split(line, legs):
    """Cuts one line through several stops back into one line per leg."""
    at = 0
    for leg in legs:
        n = len(leg["annotation"]["distance"])
        yield line[at:at + n + 1]
        at += n


def write_routes(hs, keep=8):
    """Road lines to each hospital's closest neighbors: one request per hospital,
    driving out to each neighbor and back again."""
    by_id = {h["id"]: h for h in hs}
    (OUT / "routes").mkdir(parents=True, exist_ok=True)
    for count, h in enumerate(hs, 1):
        near = [by_id[n["id"]] for n in h["neighbors"][:keep]]
        if count % 50 == 0:
            print(f"  routes {count}/{len(hs)}", flush=True)
        if not near:
            continue
        stops = [h] + [x for o in near for x in (o, h)]
        url = (f"{OSRM}route/v1/driving/{coords(stops)}"
               "?overview=full&geometries=geojson&annotations=distance&continue_straight=false")
        try:
            res = json.loads(fetch(url, pause=1.1))["routes"][0]
        except Exception as e:
            print("  no route:", h["name"], e, flush=True)
            continue
        lines = list(split(res["geometry"]["coordinates"], res["legs"]))[::2]
        routes = {o["id"]: [[round(lat, 5), round(lon, 5)] for lon, lat in simplify(line, 0.0002)]
                  for o, line in zip(near, lines)}
        (OUT / "routes" / f"{h['id']}.json").write_text(json.dumps(routes, separators=(",", ":")))


def main():
    hs = geocode(load_hospitals())
    for h in hs:
        del h["zip"]
        h["island"] = any(name in h["name"].upper() for name in ISLANDS)
    add_neighbors(hs)
    for h in hs:
        del h["island"]
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "NH.json").write_text(json.dumps(hs, separators=(",", ":")))
    print(f"{len(hs)} hospitals", flush=True)
    write_routes(hs)
    print("done")


if __name__ == "__main__":
    assert simplify([(0, 0), (1, 0.00001), (2, 0)]) == [(0, 0), (2, 0)]
    assert list(split([0, 1, 2, 3], [{"annotation": {"distance": [1, 1]}}, {"annotation": {"distance": [1]}}])) == [[0, 1, 2], [2, 3]]
    assert not in_zip({"display_name": "A, Washington, 98001, United States"}, "81641")
    assert title("CONCORD HOSPITAL- LACONIA") == "Concord Hospital-Laconia"
    main()
