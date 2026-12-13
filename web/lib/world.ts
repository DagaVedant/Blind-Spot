"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { affected, decode, encode, type Highways, type Zone } from "./events.ts";
import { useHospitals } from "./store";
import { validJams } from "./url.ts";
import type { Hospital } from "./types.ts";

let roads: Promise<Highways> | undefined;


export function useWorld() {
  const base = useHospitals();
  const params = useSearchParams();
  const ev = params.get("ev") ?? "";
  const jam = params.get("jam") ?? "";
  const [highways, setHighways] = useState<Highways>({});
  useEffect(() => {
    roads ??= fetch("/data/highways.json").then((r) => (r.ok ? r.json() : {}));
    roads.then(setHighways).catch(() => (roads = undefined));
  }, []);
  const zones = useMemo(() => decode(ev), [ev]);
  const jams = useMemo(() => validJams(jam.split(",").filter(Boolean), highways), [jam, highways]);
  const jamKey = jams.join(",");
  // Zone effects stay on this render. The highway neighbor walk waits a frame so the
  // jam button and polyline can commit before every hospital is tested against the line.
  const zoneHospitals = useMemo(() => affected(base, zones, [], highways), [base, zones, highways]);
  const [jammed, setJammed] = useState<{ key: string; list: Hospital[] } | null>(null);
  useEffect(() => {
    if (!jamKey) return;
    let live = true;
    const frame = requestAnimationFrame(() => {
      if (!live) return;
      setJammed({ key: jamKey, list: affected(base, zones, jams, highways) });
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [base, zones, jamKey, highways, jams]);
  const hospitals = !jamKey ? zoneHospitals : jammed?.key === jamKey ? jammed.list : (jammed?.list ?? zoneHospitals);
  const set = (next: { zones?: Zone[]; jams?: string[] }) => {
    const q = new URLSearchParams(window.location.search);
    for (const [key, value] of [
      ["ev", encode(next.zones ?? zones)],
      ["jam", (next.jams ?? jams).join(",")],
    ])
      if (value) q.set(key, value);
      else q.delete(key);
    window.history.pushState(null, "", `?${q.toString().replaceAll("%2C", ",").replaceAll("%3A", ":")}`);
  };
  return { hospitals, zones, jams, highways, set };
}
