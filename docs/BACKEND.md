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
