export type Edv = "low" | "medium" | "high" | "very high";

export interface Hospital {
  id: string;
  name: string;
  state: string;
  city: string;
  lat: number;
  lon: number;
  edv: Edv;
  edvAssumed: boolean;
  op18b: number | null;
  neighbors: { id: string; minutes: number }[];
}

export interface Options {
  offline: string[];
  threshold: number;
  demand: number;
  roadSlowdown: number;
  hours: number;
}

export interface Move { from: string; to: string; patients: number; addedMinutes: number; wave: number; }

export interface Result {
  moves: Move[];
  overloaded: string[];
  unserved: number;
}

export interface Ranked { id: string; name: string; unserved: number; addedPatientMinutes: number; overloadedCount: number; }
