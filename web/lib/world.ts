"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { affected, decode, encode, type Highways, type Zone } from "./events.ts";
import { useHospitals } from "./store";
import { validJams } from "./url.ts";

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
  const hospitals = useMemo(() => affected(base, zones, jams, highways), [base, zones, jams, highways]);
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
