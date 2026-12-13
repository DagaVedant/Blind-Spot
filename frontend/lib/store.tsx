"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Hospital, Scenario } from "./types.ts";
import { DEFAULTS, buildQuery, parseNum, parseOff } from "./url.ts";

export { DEFAULTS };

const Data = createContext<Hospital[]>([]);
export const useHospitals = () => useContext(Data);

export function DataProvider({ children }: { children: React.ReactNode }) {
  const [hospitals, setHospitals] = useState<Hospital[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    let active = true;
    // still downloading after 5 s is slow, not failed: only a real error says it did not load
    const timer = window.setTimeout(() => {
      if (active) setSlow(true);
    }, 5000);
    fetch("/data/NH.json")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((all: Hospital[]) => {
        window.clearTimeout(timer);
        if (!active) return;
        
        const islands = new Set(all.filter((h) => /nantucket|martha's vineyard/i.test(h.name)).map((h) => h.id));
        setFailed(false);
        setHospitals(
          all.map((h) => ({ ...h, neighbors: islands.has(h.id) ? [] : h.neighbors.filter((n) => !islands.has(n.id)) })),
        );
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);
  return (
    <Data.Provider value={hospitals ?? []}>
      {children}
      {!hospitals && (
        <div className="gate" role={failed ? "alert" : "status"} aria-busy={failed ? undefined : true}>
          <i className="spinner" aria-hidden="true" />
          <p>
            {failed
              ? "The hospital data did not load. Reload the page to try again."
              : slow
                ? "Still loading hospitals. Your connection looks slow."
                : "Loading hospitals..."}
          </p>
          {(failed || slow) && (
            <button type="button" className="button" onClick={() => window.location.reload()}>
              Reload
            </button>
          )}
        </div>
      )}
    </Data.Provider>
  );
}

type Patch = { off?: string[]; line?: number; flu?: number; snow?: number; sel?: string | null };

export function useScenario() {
  const hospitals = useHospitals();
  const params = useSearchParams();
  const known = useMemo(() => new Set(hospitals.map((h) => h.id)), [hospitals]);
  const line = parseNum(params.get("line"), DEFAULTS.line, 10, 35);
  const flu = parseNum(params.get("flu"), DEFAULTS.flu, 0, 40);
  const snow = parseNum(params.get("snow"), DEFAULTS.snow, 0, 80);
  const offKey = parseOff(params.get("off"), known).join(",");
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

  // Always start from the address bar so quick clicks never build on stale state.
  const query = (patch: Patch) =>
    buildQuery(typeof window === "undefined" ? params.toString() : window.location.search, patch, known);
  const set = (patch: Patch) => {
    const url = window.location.pathname + query(patch);
    // selecting and taking hospitals offline are steps Back can undo
    if ("sel" in patch || "off" in patch) window.history.pushState(null, "", url);
    else window.history.replaceState(null, "", url);
  };

  return { scenario, line, flu, snow, sel, set, query };
}
