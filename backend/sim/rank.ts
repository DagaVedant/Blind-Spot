import { buildIndex, cascade, validateSettings } from "./scenario";
import type { Hospital, Options, Ranked } from "./types";

/** Each hospital of a state, taken offline alone, ranked by how much it hurts. */
export function rankCritical(hospitals: Hospital[], state: string, opts: Omit<Options, "offline">): Ranked[] {
  validateSettings(opts);
  const index = buildIndex(hospitals);
  const ranked: Ranked[] = [];
  for (const h of hospitals) {
    if (h.state !== state) continue;
    const r = cascade(index, { ...opts, offline: [h.id] });
    ranked.push({
      id: h.id,
      name: h.name,
      unserved: r.unserved,
      addedPatientMinutes: r.moves.reduce((s, m) => s + m.patients * m.addedMinutes, 0),
      overloadedCount: r.overloaded.length,
    });
  }
  return ranked.sort((a, b) => b.unserved - a.unserved || b.addedPatientMinutes - a.addedPatientMinutes || (a.id < b.id ? -1 : 1));
}
