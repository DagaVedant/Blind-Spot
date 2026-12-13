

export type Edv = "low" | "medium" | "high" | "very high";


export interface Hospital {
  id: string;
  name: string;
  state: string;
  lat: number;
  lon: number;
  edv: Edv;
  op18b: number | null;
  
  neighbors: { id: string; minutes: number; base?: number }[];
  
  surge?: number;
  address?: string;
  city?: string;
  edvReported?: boolean;
  geocoder?: "census" | "nominatim";
}

export interface Scenario {
  offline: string[];
  threshold: number;
  demand: number;
  roadSlowdown: number;
  hours?: number;
}

export interface Move {
  from: string;
  to: string;
  patients: number;
  addedMinutes: number;
  wave: number;
  
  via?: string[];
}

export interface Result {
  moves: Move[];
  overloaded: string[];
  unserved: number;
}
