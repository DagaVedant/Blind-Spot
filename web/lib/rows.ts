import { dailyAmbulances, received } from "./sim.ts";
import type { Hospital, Result, Scenario } from "./types.ts";

export type Status = "Full" | "Near limit" | "Open";
/** Yellow means at least half of the spare room up to the overload line is used. */
export const statusOf = (full: boolean, abovePercent: number, s: Scenario): Status =>
  full ? "Full" : abovePercent >= (s.threshold - s.demand) * 50 ? "Near limit" : "Open";

/** One row per hospital that receives diverted ambulances. */
export function impactRows(hospitals: Hospital[], result: Result, s: Scenario) {
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  return [...received(result, hospitals, s)].map(([id, added]) => {
    const h = byId.get(id)!;
    const inbound = result.moves.filter((m) => m.to === id);
    const patients = inbound.reduce((a, m) => a + m.patients, 0);
    return {
      id,
      name: h.name,
      town: `${h.city}, ${h.state}`,
      added,
      above: (added / dailyAmbulances(h)) * 100,
      minutes: inbound.reduce((a, m) => a + m.patients * m.addedMinutes, 0) / patients,
      full: result.overloaded.includes(id),
      status: statusOf(result.overloaded.includes(id), (added / dailyAmbulances(h)) * 100, s),
    };
  });
}
export type Row = ReturnType<typeof impactRows>[number];
