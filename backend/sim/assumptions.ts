import type { Edv } from "./types";

// Every number the simulation relies on lives here. Change a value and nothing else needs to change.
// PLACEHOLDER means nobody has sourced it yet; the briefing says so out loud.

/** Yearly ED visits for each CMS volume band. PLACEHOLDER (CMS publishes only the band, not the count). */
export const YEARLY_VISITS: Record<Edv, number> = {
  "low": 15000,
  "medium": 30000,
  "high": 50000,
  "very high": 75000,
};

/** Share of ED visits that arrive by ambulance. PLACEHOLDER. */
export const AMBULANCE_SHARE = 0.15;

/** Farthest receiving hospital, in minutes of driving after the road slowdown. Our choice, not a standard. */
export const MAX_DRIVE_MINUTES = 90;

/** Distance penalty: a receiver's pull is volume / minutes^exponent. Our choice, not fitted to data. */
export const GRAVITY_EXPONENT = 2;

export interface Assumption { name: string; meaning: string; value: string; source: string; placeholder: boolean; }

export const ASSUMPTIONS: Assumption[] = [
  {
    name: "YEARLY_VISITS",
    meaning: "Yearly ED visits for each CMS volume band",
    value: (Object.keys(YEARLY_VISITS) as Edv[]).map((k) => `${k} ${YEARLY_VISITS[k].toLocaleString("en-US")}`).join(", "),
    source: "PLACEHOLDER (CMS publishes the band, not the count)",
    placeholder: true,
  },
  {
    name: "AMBULANCE_SHARE",
    meaning: "Share of ED visits that arrive by ambulance",
    value: String(AMBULANCE_SHARE),
    source: "PLACEHOLDER",
    placeholder: true,
  },
  {
    name: "MAX_DRIVE_MINUTES",
    meaning: "Farthest receiving hospital (after road slowdown)",
    value: String(MAX_DRIVE_MINUTES),
    source: "Our choice",
    placeholder: false,
  },
  {
    name: "GRAVITY_EXPONENT",
    meaning: "Distance penalty: pull = volume / minutes^exponent",
    value: String(GRAVITY_EXPONENT),
    source: "Our choice",
    placeholder: false,
  },
];
