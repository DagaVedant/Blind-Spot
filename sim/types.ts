export type Edv = "low" | "medium" | "high" | "very high";

export interface Hospital {
  id: string;            // CMS facility_id, keep leading zeros
  name: string;
  state: string;         // two letters
  city: string;
  lat: number;
  lon: number;
  edv: Edv;
  edvAssumed: boolean;   // true if CMS had no band
  op18b: number | null;  // median ED minutes
  neighbors: { id: string; minutes: number }[]; // normal-day drive time, fastest first
}

export interface Options {
  offline: string[];     // hospital ids
  threshold: number;     // 0.10 to 0.35, default 0.20
  demand: number;        // 1.0 to 1.5, default 1 (flu or heat)
  roadSlowdown: number;  // 1.0 to 2.0, default 1 (snow or flood)
  hours: number;         // 1 to 336, default 24
}

export interface Move { from: string; to: string; patients: number; addedMinutes: number; wave: number; }

export interface Result {
  moves: Move[];
  overloaded: string[];  // closed by the cascade, not the ones set offline
  unserved: number;
}

export interface Ranked { id: string; name: string; unserved: number; addedPatientMinutes: number; overloadedCount: number; }
