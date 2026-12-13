import type { Edv, Hospital } from "../../../backend/sim/types";

export function h(id: string, edv: Edv, neighbors: [string, number][] = []): Hospital {
  return {
    id, name: `Hospital ${id}`, state: "XX", city: "Town", lat: 0, lon: 0, edv, edvAssumed: false, op18b: null,
    neighbors: neighbors.map(([nid, minutes]) => ({ id: nid, minutes })),
  };
}

export const opts = (offline: string[], o: Partial<{ threshold: number; demand: number; roadSlowdown: number; hours: number }> = {}) =>
  ({ offline, threshold: 0.2, demand: 1, roadSlowdown: 1, hours: 24, ...o });
