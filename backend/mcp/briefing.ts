import { AMBULANCE_SHARE, EDV_YEARLY_VISITS, MAX_MINUTES, dailyAmbulances } from "../../frontend/lib/sim.ts";
import type { Hospital, Result, Scenario } from "../../frontend/lib/types.ts";

const LISTED = 10;
const n0 = (x: number) => Math.round(x).toLocaleString("en-US");

export function writeBriefing(hospitals: Hospital[], s: Scenario, result: Result): string {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const get = (id: string) => byId.get(id)!;
  const hours = s.hours ?? 24;
  const scale = hours / 24;
  const demand = 1 + s.demand;
  const L: string[] = [];

  L.push("# Overflow briefing: stress test of ambulance diversion", "");
  L.push(`**Inputs:** ${s.offline.length} hospital(s) offline for ${hours} hours; overload threshold ${Math.round(s.threshold * 100)}% of normal ambulance arrivals; demand x${Math.round(demand * 100) / 100}; road slowdown x${Math.round((1 + s.roadSlowdown) * 100) / 100}.`, "");
  L.push("This is a stress test with stated assumptions. It is not a prediction and not a dispatch tool.", "");

  L.push("## 1. Hospitals taken offline", "");
  for (const id of s.offline) {
    const h = get(id);
    L.push(`- ${h.name}, ${h.city}, ${h.state}: ED volume band ${h.edv}${h.edvReported === false ? " (ASSUMED, CMS published no band)" : ""}`);
  }
  L.push("");

  const moved = result.moves.reduce((a, m) => a + m.patients, 0);
  const minutes = result.moves.reduce((a, m) => a + m.patients * m.addedMinutes, 0);

  L.push("## 2. Result", "");
  L.push(`- Ambulance patients displaced from the offline hospitals over ${hours} hours: **${n0(s.offline.reduce((a, id) => a + dailyAmbulances(get(id)), 0) * demand * scale)}**`);
  L.push(`- Patients moved (every hop counted, so patients forwarded again by an overloaded hospital appear twice): **${n0(moved)}**`);
  L.push(`- Average added drive time per move: **${moved > 0 ? (Math.round((minutes / moved) * 10) / 10).toLocaleString("en-US") : "0"} minutes**`);
  L.push(`- Patients with no open neighboring hospital (unserved): **${n0(result.unserved)}**`);
  L.push(`- Hospitals pushed past their threshold by the spread: **${result.overloaded.length}**`);
  const full = new Set(result.overloaded);
  const closedWave = new Map<string, number>();
  for (const m of result.moves) if (full.has(m.to)) closedWave.set(m.to, Math.max(m.wave, closedWave.get(m.to) ?? 0));
  const waves = [...new Set(closedWave.values())].sort((a, b) => a - b);
  for (const w of waves.slice(0, LISTED)) {
    const names = [...closedWave].filter(([, x]) => x === w).map(([id]) => get(id).name).sort();
    L.push(`  - Wave ${w}: ${names.slice(0, LISTED).join("; ")}${names.length > LISTED ? ` and ${names.length - LISTED} more` : ""}`);
  }
  if (waves.length > LISTED) L.push(`  - ${waves.length - LISTED} later waves not listed`);
  L.push("");
  L.push(`"Unserved" does not mean those patients get no care. In the cascade, a hospital pushed past its threshold keeps its spare room, passes the excess on to its own neighbors and takes no more; its normal patients stay with it.`);
  if (s.demand >= s.threshold) {
    L.push("", `Note: demand is raised by ${Math.round(s.demand * 100)}%, which uses up the whole ${Math.round(s.threshold * 100)}% threshold. Hospitals have no spare room, so any diverted patient overloads a receiver. This is intended.`);
  }
  L.push("");

  L.push("## 3. Most affected receivers", "");
  const inbound = new Map<string, number>();
  for (const m of result.moves) inbound.set(m.to, (inbound.get(m.to) ?? 0) + m.patients);
  const top = [...inbound].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
  if (top.length === 0) L.push("No patients reached a receiving hospital.");
  for (const [id, p] of top) {
    const h = get(id);
    const state = full.has(id) ? "overloaded: full, passed the excess on" : "held";
    L.push(`- ${h.name}, ${h.city}, ${h.state} (band ${h.edv}): +${n0(p)} patients, ${n0((p / scale / dailyAmbulances(h)) * 100)}% of its normal ambulance arrivals (${state})`);
  }
  L.push("");

  L.push("## 4. Assumptions", "");
  L.push(`- Yearly ED visits per CMS volume band: ${Object.entries(EDV_YEARLY_VISITS).map(([band, v]) => `${band} ${v.toLocaleString("en-US")}`).join(", ")}. PLACEHOLDER (CMS publishes the band, not the count).`);
  L.push(`- Share of ED visits that arrive by ambulance: ${AMBULANCE_SHARE}. PLACEHOLDER.`);
  L.push(`- Patients go to up to 8 open neighbors within a normal-day drive of ${MAX_MINUTES} minutes, shared by volume / minutes squared. Our choice.`);
  L.push("");

  L.push("## 5. Limits", "");
  L.push("- No live bed data: capacity is a share of normal ambulance arrivals, not real beds.");
  L.push("- No trauma, stroke or pediatric routing: every patient may go to any open hospital.");
  L.push("- Walk-in patients are ignored. Only ambulance patients move.");
  L.push("- Drive times are normal-day estimates, scaled by the road slowdown.");
  L.push("- Stress test only: not a forecast, and not for dispatching real patients.");
  L.push("");

  L.push("## 6. Data", "");
  L.push("CMS Provider Data (datasets xubh-q36u and yv7e-xc69); US Census Geocoder; OSRM with OpenStreetMap data (some hospital locations also from OpenStreetMap Nominatim).");
  return L.join("\n") + "\n";
}
