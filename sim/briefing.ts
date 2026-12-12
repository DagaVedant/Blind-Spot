import { ASSUMPTIONS, MAX_DRIVE_MINUTES } from "./assumptions";
import { arrivals, buildIndex, spare, validate } from "./scenario";
import type { Hospital, Options, Result } from "./types";

const n1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString("en-US");
const n0 = (x: number) => Math.round(x).toLocaleString("en-US");

export function writeBriefing(hospitals: Hospital[], opts: Options, result: Result): string {
  const index = buildIndex(hospitals);
  validate(index, opts);
  const get = (id: string) => index.byId.get(id)!;
  const name = (id: string) => (index.byId.has(id) ? get(id).name : id);
  const scale = opts.hours / 24;
  const offline = [...new Set(opts.offline)].sort();
  const L: string[] = [];

  L.push("# CyberDivert briefing: stress test of ambulance diversion", "");
  L.push(`**Inputs:** ${offline.length} hospital(s) offline for ${opts.hours} hours; overload threshold ${Math.round(opts.threshold * 100)}% of normal ambulance arrivals; demand x${opts.demand}; road slowdown x${opts.roadSlowdown}.`, "");
  L.push("This is a stress test with stated assumptions. It is not a prediction and not a dispatch tool.", "");

  L.push("## 1. Hospitals taken offline", "");
  for (const id of offline) {
    const h = get(id);
    L.push(`- ${h.name}, ${h.city}, ${h.state}: ED volume band ${h.edv}${h.edvAssumed ? " (ASSUMED, CMS published no band)" : ""}`);
  }
  L.push("");

  const displaced = (ids: string[]) => ids.reduce((s, id) => s + arrivals(get(id)) * opts.demand, 0) * scale;
  const moved = result.moves.reduce((s, m) => s + m.patients, 0);
  const minutes = result.moves.reduce((s, m) => s + m.patients * m.addedMinutes, 0);

  // A hospital closes in the first wave where its inbound patients exceed its spare room.
  const closedWave = new Map<string, number>();
  for (const id of result.overloaded) {
    const inbound = result.moves.filter((m) => m.to === id).sort((a, b) => a.wave - b.wave);
    let total = 0;
    let wave = inbound.length ? inbound[inbound.length - 1].wave : 1;
    for (let i = 0; i < inbound.length; i++) {
      total += inbound[i].patients / scale;
      if ((i + 1 === inbound.length || inbound[i + 1].wave !== inbound[i].wave) && total > spare(get(id), opts) + 1e-9) {
        wave = inbound[i].wave;
        break;
      }
    }
    closedWave.set(id, wave);
  }

  L.push("## 2. Result", "");
  L.push(`- Ambulance patients displaced from the offline hospitals over ${opts.hours} hours: **${n0(displaced(offline))}**`);
  L.push(`- Patients moved (every hop counted, so patients forwarded again by an overloaded hospital appear twice): **${n0(moved)}**`);
  L.push(`- Average added drive time per move: **${moved > 0 ? n1(minutes / moved) : "0"} minutes**`);
  L.push(`- Patients with no room within ${MAX_DRIVE_MINUTES} minutes (unserved): **${n0(result.unserved)}**`);
  L.push(`- Hospitals pushed past their threshold by the spread: **${result.overloaded.length}**`);
  const waves = [...new Set(closedWave.values())].sort((a, b) => a - b);
  for (const w of waves) {
    L.push(`  - Wave ${w}: ${[...closedWave].filter(([, x]) => x === w).map(([id]) => name(id)).sort().join("; ")}`);
  }
  L.push("");
  L.push(`"Unserved" means no room within the limit under these assumptions. It does not mean those patients get no care. In the cascade, a hospital pushed past its threshold keeps its spare room, passes the excess on to its own neighbors and takes no more; its normal patients stay with it. The reroute plan never overloads anyone and only uses the direct neighbors of the offline hospitals, so it can leave more patients unserved than the cascade.`);
  if (opts.demand - 1 >= opts.threshold) {
    L.push("", `Note: demand is raised by ${Math.round((opts.demand - 1) * 100)}%, which uses up the whole ${Math.round(opts.threshold * 100)}% threshold. Hospitals have no spare room, so any diverted patient overloads a receiver. This is intended.`);
  }
  L.push("");

  L.push("## 3. Most affected receivers", "");
  const inbound = new Map<string, number>();
  for (const m of result.moves) inbound.set(m.to, (inbound.get(m.to) ?? 0) + m.patients);
  const top = [...inbound].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
  if (top.length === 0) L.push("No patients reached a receiving hospital.");
  for (const [id, p] of top) {
    const h = get(id);
    const state = result.overloaded.includes(id) ? "overloaded: full, passed the excess on" : "held";
    L.push(`- ${h.name}, ${h.city}, ${h.state} (band ${h.edv}): +${n0(p)} patients, ${n0((p / scale / arrivals(h)) * 100)}% of its normal ambulance arrivals (${state})`);
  }
  L.push("");

  L.push("## 4. Assumptions", "");
  for (const a of ASSUMPTIONS) L.push(`- ${a.name} = ${a.value}: ${a.meaning}. Source: ${a.placeholder ? "PLACEHOLDER, not sourced yet" : a.source}.`);
  L.push("");

  L.push("## 5. Limits", "");
  L.push("- No live bed data: capacity is a share of normal ambulance arrivals, not real beds.");
  L.push("- No trauma, stroke or pediatric routing: every patient may go to any open hospital.");
  L.push("- Walk-in patients are ignored. Only ambulance patients move.");
  L.push("- Drive times are normal-day estimates, scaled by the road slowdown.");
  L.push("- Stress test only: not a forecast, and not for dispatching real patients.");
  L.push("");

  L.push("## 6. Data", "");
  L.push("CMS Provider Data (datasets xubh-q36u and yv7e-xc69); US Census Geocoder; OSRM with OpenStreetMap data (some hospital locations also from OpenStreetMap Nominatim; see data/build_report.txt).");
  return L.join("\n") + "\n";
}
