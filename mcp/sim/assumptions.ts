import type { Edv } from "./types";

export const YEARLY_VISITS: Record<Edv, number> = {
  "low": 15000,
  "medium": 30000,
  "high": 50000,
  "very high": 75000,
};

export const AMBULANCE_SHARE = 0.15;

export const MAX_DRIVE_MINUTES = 90;

export const GRAVITY_EXPONENT = 2;

interface Assumption { name: string; meaning: string; value: string; source: string; placeholder: boolean; }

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
