"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { count } from "./shared";
import { MAX_MINUTES, averageDrive, dailyAmbulances, drives, reroutePlan } from "../lib/sim.ts";
import { useScenario } from "../lib/store";
import { useWorld } from "../lib/world";
import { parsePlan, planValue } from "../lib/url.ts";

type Pin = { from: string; to: string; patients: number };


export function usePlan() {
  const { hospitals } = useWorld();
  const { scenario, query } = useScenario();
  const byId = useMemo(() => new Map(hospitals.map((h) => [h.id, h])), [hospitals]);
  const offlineKey = scenario.offline.join(",");
  const off = scenario.offline;
  const known = useMemo(() => new Set(hospitals.map((h) => h.id)), [hospitals]);
  const pinned: Pin[] = parsePlan(useSearchParams().get("plan"), off, known);

  const save = (next: Pin[]) => {
    const q = new URLSearchParams(query({}));
    const value = planValue(next);
    if (value) q.set("plan", value);
    else q.delete("plan");
    window.history.replaceState(null, "", `?${q.toString().replaceAll("%2C", ",").replaceAll("%3A", ":")}`);
  };

  const got = new Map<string, number>();
  for (const p of pinned) got.set(p.to, (got.get(p.to) ?? 0) + p.patients);
  const room = (id: string) =>
    Math.max(0, scenario.threshold - scenario.demand - (byId.get(id)!.surge ?? 0)) * dailyAmbulances(byId.get(id)!);
  const over = [...got.keys()].filter((id) => got.get(id)! > room(id) + 0.001);
  const reach = useMemo(
    () => new Map(off.filter((id) => byId.has(id)).map((id) => [id, drives(byId, id)])),
    [byId, offlineKey],
  );
  const moves = pinned.map((p) => {
    const d = reach.get(p.from)!.get(p.to);
    return {
      ...p,
      addedMinutes: (d?.minutes ?? 0) * (1 + scenario.roadSlowdown),
      wave: 1,
      via: d && d.path.length > 2 ? d.path : undefined,
    };
  });
  // solved: every displaced ambulance has a place and nobody is over their limit
  const solved =
    pinned.length > 0 &&
    !over.length &&
    off.every((from) => {
      const h = byId.get(from);
      const placed = pinned.filter((p) => p.from === from).reduce((a, p) => a + p.patients, 0);
      return !h || dailyAmbulances(h) * (1 + scenario.demand + (h.surge ?? 0)) - placed < 0.05;
    });
  return { pinned, save, got, room, over, moves, reach, solved };
}

export function PlanSheet({ plan }: { plan: ReturnType<typeof usePlan> }) {
  const { hospitals } = useWorld();
  const { scenario, set } = useScenario();
  const [thinking, setThinking] = useState(false);
  const planButton = useRef<HTMLButtonElement>(null);
  const wasThinking = useRef(false);
  useEffect(() => {
    if (wasThinking.current && !thinking) planButton.current?.focus();
    wasThinking.current = thinking;
  }, [thinking]);
  const { pinned, save, got, room, over, moves, reach } = plan;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const off = scenario.offline;

  const total = (from: string) =>
    dailyAmbulances(byId.get(from)!) * (1 + scenario.demand + (byId.get(from)!.surge ?? 0));
  const placed = (from: string) => pinned.filter((p) => p.from === from).reduce((a, p) => a + p.patients, 0);
  const all = off.reduce((a, from) => a + total(from), 0);
  const left = off.reduce((a, from) => a + Math.max(0, total(from) - placed(from)), 0);
  
  
  const auto = () => save(reroutePlan(hospitals, scenario, left < 0.05 ? [] : pinned).moves);

  const send = (from: string, to: string, wanted: number) => {
    const mine = pinned.find((p) => p.from === from && p.to === to)?.patients ?? 0;
    const free = mine + Math.max(0, total(from) - placed(from));
    
    const patients = wanted > free - 0.1 ? free : wanted;
    save([...pinned.filter((p) => p.from !== from || p.to !== to), { from, to, patients }]);
  };

  const optimize = () => {
    setThinking(true);
    setTimeout(() => {
      setThinking(false);
      // skip if everything was brought back online while planning
      const now = new URLSearchParams(window.location.search).get("off") ?? "";
      if (off.some((id) => now.split(",").includes(id))) auto();
    }, 1800);
  };

  return (
    <section className="sheet plan" aria-label="Response plan">
      <header>
        <div>
          <h2>
            {off.length} {off.length > 1 ? "hospitals" : "hospital"} offline
          </h2>
          <p>
            {pinned.length ? (
              <>
                <b>{count(all - left)}</b> of {count(all)} ambulances a day placed,{" "}
                {Math.round(averageDrive({ moves, overloaded: [], unserved: 0 }))} min average drive
                {over.length > 0 && <b className="red">, {over.length} over their limit</b>}
              </>
            ) : (
              <>
                <b>{count(all)} ambulances</b> needed a day
              </>
            )}
          </p>
        </div>
      </header>
      <button id="plan-it" ref={planButton} className="button primary wide" onClick={optimize} disabled={thinking}>
        {left < 0.05 ? "Plan again" : "Plan it for me"}
      </button>
      {thinking &&
        createPortal(
          <div className="thinking" role="status">
            <i aria-hidden="true" />
            AI is optimizing the routes
          </div>,
          document.body,
        )}
      <div className="plan-list">
              {off.map((from) => (
                <div key={from}>
                  <h3>Send from {byId.get(from)!.name}</h3>
                  <ul>
                    {[...reach.get(from)!]
                      
                      .map(([id, d]) => ({ id, minutes: d.minutes }))
                      .filter(
                        (n) =>
                          !off.includes(n.id) &&
                          (n.minutes <= MAX_MINUTES || pinned.some((p) => p.from === from && p.to === n.id)),
                      )
                      .sort((a, b) => a.minutes - b.minutes)
                      .map((n) => {
                        const h = byId.get(n.id)!;
                        const mine = pinned.find((p) => p.from === from && p.to === n.id)?.patients ?? 0;
                        const used = got.get(n.id) ?? 0;
                        const full = used > room(n.id) + 0.001;
                        const max = Math.ceil(total(from) * 10) / 10;
                        const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
                        return (
                          <li key={n.id} className={full ? "over" : ""}>
                            <label htmlFor={`${from}-${n.id}`}>
                              {h.name}
                              <small>{Math.round(n.minutes * (1 + scenario.roadSlowdown))} min drive</small>
                            </label>
                            <output>{count(mine)}</output>
                            <div className="slide">
                              <button
                                className="round"
                                aria-label={`One fewer to ${h.name}`}
                                disabled={mine <= 0}
                                onClick={() => send(from, n.id, Math.max(0, mine - 1))}
                              >
                                <Minus aria-hidden="true" />
                              </button>
                              <input
                                id={`${from}-${n.id}`}
                                type="range"
                                min={0}
                                max={max}
                                step={0.1}
                                value={mine}
                                aria-valuetext={`${count(mine)} ambulances a day`}
                                style={{ "--at": at(mine), "--cap": at(room(n.id) - (used - mine)) } as React.CSSProperties}
                                onChange={(e) => send(from, n.id, Number(e.target.value))}
                              />
                              <button
                                className="round"
                                aria-label={`One more to ${h.name}`}
                                disabled={total(from) - placed(from) < 0.001}
                                onClick={() => send(from, n.id, mine + 1)}
                              >
                                <Plus aria-hidden="true" />
                              </button>
                            </div>
                            <small className="note">
                              {full
                                ? `${count(used - room(n.id))} over its limit`
                                : room(n.id) < 0.05
                                  ? "Already full"
                                  : room(n.id) - used < 0.05
                                    ? "At its limit"
                                  : `Room for ${count(room(n.id) - used)} more`}
                            </small>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))}
      </div>
      <footer>
        {pinned.length > 0 && (
          <button className="link" onClick={() => save([])}>
            Clear plan
          </button>
        )}
        <button className="link" onClick={() => set({ off: [], sel: null })}>
          Bring all back online
        </button>
      </footer>
    </section>
  );
}
