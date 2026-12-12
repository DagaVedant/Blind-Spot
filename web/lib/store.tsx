"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Hospital, Scenario } from "./types.ts";

export const DEFAULTS = { line: 20, flu: 0, snow: 0 };

const Data = createContext<Hospital[]>([]);
export const useHospitals = () => useContext(Data);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [hospitals, setHospitals] = useState<Hospital[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/data/NH.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((all: Hospital[]) => {
        // no road leads off an island, so no ambulance should be drawn crossing the water
        const islands = new Set(all.filter((h) => /nantucket|martha's vineyard/i.test(h.name)).map((h) => h.id));
        setHospitals(
          all.map((h) => ({ ...h, neighbors: islands.has(h.id) ? [] : h.neighbors.filter((n) => !islands.has(n.id)) })),
        );
      })
      .catch(() => setFailed(true));
  }, []);
  if (failed)
    return <p className="page" role="alert">The hospital data did not load. Reload the page to try again.</p>;
  if (!hospitals) return <p className="page muted" role="status">Loading hospitals...</p>;
  return <Data.Provider value={hospitals}>{children}</Data.Provider>;
}

type Patch = { off?: string[]; line?: number; flu?: number; snow?: number; sel?: string | null };

/**
 * The scenario lives in the URL, so it carries between pages and can be shared.
 * Compare's second scenario uses the same keys with the suffix "2".
 */
export function useScenario(side: "" | "2" = "") {
  const hospitals = useHospitals();
  const params = useSearchParams();
  const known = useMemo(() => new Set(hospitals.map((h) => h.id)), [hospitals]);
  const num = (key: keyof typeof DEFAULTS, min: number, max: number) => {
    const raw = params.get(key + side);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : DEFAULTS[key];
  };
  const line = num("line", 10, 35);
  const flu = num("flu", 0, 40);
  const snow = num("snow", 0, 80);
  const offKey = (params.get("off" + side) ?? "").split(",").filter((id) => known.has(id)).join(",");
  const sel = known.has(params.get("sel") ?? "") ? params.get("sel") : null;

  const scenario: Scenario = useMemo(
    () => ({
      offline: offKey ? offKey.split(",") : [],
      threshold: line / 100,
      demand: flu / 100,
      roadSlowdown: snow / 100,
      hours: 24,
    }),
    [offKey, line, flu, snow],
  );

  const query = (patch: Patch) => {
    const next = { off: scenario.offline, line, flu, snow, sel, ...patch };
    const q = new URLSearchParams(params);
    const put = (key: string, value: string) => (value ? q.set(key, value) : q.delete(key));
    put("off" + side, next.off.join(","));
    for (const key of ["line", "flu", "snow"] as const)
      put(key + side, next[key] === DEFAULTS[key] ? "" : String(next[key]));
    put("sel", next.sel ?? "");
    const s = q.toString().replaceAll("%2C", ",");
    return s ? `?${s}` : "";
  };
  const set = (patch: Patch) =>
    window.history.replaceState(null, "", window.location.pathname + query(patch));

  return { scenario, line, flu, snow, sel, set, query };
}
