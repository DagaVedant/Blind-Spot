import type { Scenario } from "./types.ts";

export type Status = "Full" | "Near limit" | "Open";

export const statusOf = (full: boolean, abovePercent: number, s: Scenario): Status =>
  full ? "Full" : abovePercent >= (s.threshold - s.demand) * 50 ? "Near limit" : "Open";
