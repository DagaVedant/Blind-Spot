/*
 * Project notes
 *
 * CyberDivert shows where ambulances go when a hospital is taken offline by a cyberattack,
 * and which neighbors overload. A first-time visitor should know what to do without help.
 * Live demo on a laptop; must also work at 375 px.
 *
 * Screen: full street map, hospital pins, ambulances always driving. One side panel plans
 * where the offline hospital's ambulances go (by slider or "Plan it for me"). The Sandbox
 * drops events on the map (flu, storms, traffic, road breaks).
 *
 * Style: calm map app. White surfaces, neutral grays, one blue accent, light only, Lucide
 * icons, Lora and Work Sans.
 *
 * Code: lib/sim.ts is the model, lib/events.ts the sandbox events, scenario state lives in
 * the URL. data/build.py downloads hospitals and routes. No live routing calls in the app.
 * Run `npm test` and `npm run build` before committing.
 *
 * This Next.js version has breaking changes from older ones: read the matching guide in
 * node_modules/next/dist/docs/ before writing Next-specific code.
 */

export type Edv = "low" | "medium" | "high" | "very high";

/** One entry of public/data/<STATE>.json (contract in CYBERDIVERT-TASKS.md, plus place fields). */
export interface Hospital {
  id: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
  edv: Edv;
  op18b: number | null;
  /** base is the normal drive time when an event has slowed `minutes` */
  neighbors: { id: string; minutes: number; base?: number }[];
  /** extra patients from a sandbox event, as a fraction of a normal day */
  surge?: number;
  address?: string;
  city?: string;
  edvReported?: boolean;
  geocoder?: "census" | "nominatim";
}

export interface Scenario {
  offline: string[];
  /** fraction above normal a hospital takes before it diverts */
  threshold: number;
  /** extra demand, e.g. 0.1 for flu */
  demand: number;
  /** extra drive time, e.g. 0.3 for snow */
  roadSlowdown: number;
  hours: number;
}

export interface Move {
  from: string;
  to: string;
  patients: number;
  addedMinutes: number;
  wave: number;
  /** hospitals passed on the way, both ends included, when no single cached road joins them */
  via?: string[];
}

export interface Result {
  moves: Move[];
  overloaded: string[];
  unserved: number;
}
