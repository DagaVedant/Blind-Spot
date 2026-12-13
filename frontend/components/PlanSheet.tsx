"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { apportionTenths, count, floorTenth, tenth } from "./shared";
import { KINDS } from "../lib/events.ts";
import { MAX_MINUTES, averageDrive, dailyAmbulances, drives, reroutePlan } from "../lib/sim.ts";
import { useScenario } from "../lib/store";
import { guess, type Net } from "../lib/net.ts";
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
  const planParam = useSearchParams().get("plan") ?? "";
  const [draftKey, setDraftKey] = useState<string | null>(null);
  if (draftKey !== null && draftKey === planParam) setDraftKey(null);
  const pinned: Pin[] = parsePlan(draftKey ?? planParam, off, known);

  const save = (next: Pin[]) => {
    const q = new URLSearchParams(query({}));
    const value = planValue(next.map((p) => ({ ...p, patients: tenth(p.patients) })));
    setDraftKey(value);
    if (value) q.set("plan", value);
    else q.delete("plan");
    window.history.replaceState(null, "", `?${q.toString().replaceAll("%2C", ",").replaceAll("%3A", ":")}`);
  };

  const got = new Map<string, number>();
  for (const p of pinned) got.set(p.to, (got.get(p.to) ?? 0) + p.patients);
  const room = (id: string) =>
    Math.max(0, scenario.threshold - scenario.demand - (byId.get(id)!.surge ?? 0)) * dailyAmbulances(byId.get(id)!);
  const over = [...got.keys()].filter((id) => got.get(id)! > room(id) + 0.001);
  const keptReach = useRef<{ byId: typeof byId; reach: Map<string, ReturnType<typeof drives>> } | null>(null);
  const reach = useMemo(() => {
    const previous = keptReach.current?.byId === byId ? keptReach.current.reach : undefined;
    const next = new Map<string, ReturnType<typeof drives>>();
    for (const id of off) {
      if (!byId.has(id)) continue;
      next.set(id, previous?.get(id) ?? drives(byId, id));
    }
    keptReach.current = { byId, reach: next };
    return next;
  }, [byId, offlineKey]);
  const moves = pinned.map((p) => {
    const d = reach.get(p.from)!.get(p.to);
    return {
      ...p,
      addedMinutes: (d?.minutes ?? 0) * (1 + scenario.roadSlowdown),
      wave: 1,
      via: d && d.path.length > 2 ? d.path : undefined,
    };
  });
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

const PLAN_WINDOW = 40;
const PLAN_CAP = 12;
const SECTION_ESTIMATE = 720;

function planScroller(node: HTMLElement): HTMLElement {
  const panel = node.closest(".panel");
  if (panel instanceof HTMLElement) return panel;
  return document.documentElement;
}

function usePlanFrame(ids: string[], ref: React.RefObject<HTMLDivElement | null>, on: boolean) {
  const heights = useRef(new Map<string, number>());
  const [frame, setFrame] = useState({ start: 0, end: PLAN_CAP, padTop: 0, padBottom: 0 });
  const key = ids.join("|");

  useLayoutEffect(() => {
    if (!on) return;
    const list = ref.current;
    if (!list) return;
    const update = () => {
      const el = ref.current;
      if (!el) return;
      for (const child of el.children) {
        if (!(child instanceof HTMLElement)) continue;
        const id = child.dataset.hid;
        const h = Math.round(child.getBoundingClientRect().height);
        if (id && h > 0) heights.current.set(id, h);
      }
      const scroller = planScroller(el);
      const scrollerRect = scroller.getBoundingClientRect();
      const listRect = el.getBoundingClientRect();
      const listTop = scroller.scrollTop + listRect.top - scrollerRect.top;
      const viewStart = scroller.scrollTop - listTop;
      const viewEnd = viewStart + Math.max(scroller.clientHeight, 1);
      const overscan = 280;
      let y = 0;
      const tops: number[] = [];
      const hs: number[] = [];
      for (const id of ids) {
        tops.push(y);
        const h = heights.current.get(id) ?? SECTION_ESTIMATE;
        hs.push(h);
        y += h;
      }
      const total = y;
      let start = 0;
      while (start < ids.length && tops[start] + hs[start] < viewStart - overscan) start++;
      let end = start;
      while (end < ids.length && tops[end] < viewEnd + overscan) end++;
      if (end === start && ids.length) end = Math.min(ids.length, start + 1);
      if (end - start > PLAN_CAP) end = start + PLAN_CAP;
      const padTop = Math.round(tops[start] ?? 0);
      const padBottom = Math.round(Math.max(0, total - (tops[end] ?? total)));
      setFrame((prev) =>
        prev.start === start &&
        prev.end === end &&
        Math.abs(prev.padTop - padTop) < 1 &&
        Math.abs(prev.padBottom - padBottom) < 1
          ? prev
          : { start, end, padTop, padBottom },
      );
    };
    update();
    const scroller = planScroller(list);
    scroller.addEventListener("scroll", update, { passive: true });
    window.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(scroller);
    ro.observe(list);
    return () => {
      scroller.removeEventListener("scroll", update);
      window.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [on, key, ref]);

  if (!on) return { start: 0, end: ids.length, padTop: 0, padBottom: 0 };
  const start = Math.min(frame.start, ids.length);
  let end = Math.min(ids.length, Math.max(frame.end, start));
  if (end - start > PLAN_CAP) end = start + PLAN_CAP;
  if (end === start && ids.length) end = Math.min(ids.length, start + 1);
  return { start, end, padTop: frame.padTop, padBottom: frame.padBottom };
}

export function PlanSheet({
  plan,
  onFocus,
  onThinking,
}: {
  plan: ReturnType<typeof usePlan>;
  onFocus?: (id: string) => void;
  onThinking?: (thinking: boolean) => void;
}) {
  const { hospitals, zones } = useWorld();
  const { scenario, set } = useScenario();
  const [thinking, setThinking] = useState(false);
  const planButton = useRef<HTMLButtonElement>(null);
  const wasThinking = useRef(false);
  useEffect(() => {
    if (wasThinking.current && !thinking) planButton.current?.focus();
    wasThinking.current = thinking;
  }, [thinking]);
  const [deferZeros, setDeferZeros] = useState(false);
  useEffect(() => {
    if (!deferZeros) return;
    const id = requestAnimationFrame(() => setDeferZeros(false));
    return () => cancelAnimationFrame(id);
  }, [deferZeros]);
  useEffect(() => {
    onThinking?.(thinking);
    return () => onThinking?.(false);
  }, [thinking, onThinking]);
  const [samePlan, setSamePlan] = useState(false);
  const [draft, setDraft] = useState<{ key: string; percent: number } | null>(null);
  const [unplaced, setUnplaced] = useState<number | null>(null);
  const { pinned, save, got, room, over, moves, reach } = plan;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const off = scenario.offline;
  const listRef = useRef<HTMLDivElement>(null);
  const sliding = useRef(false);
  const dragged = useRef<{ id: string; value: number } | null>(null);
  const [thumb, setThumb] = useState<{ id: string; value: number } | null>(null);
  const windowed = off.length >= PLAN_WINDOW || off.length > PLAN_CAP;
  const frame = usePlanFrame(off, listRef, windowed);
  const offlineKey = off.join(",");
  const [drawnKey, setDrawnKey] = useState<string | null>(null);
  useEffect(() => {
    if (windowed) return;
    const frameId = requestAnimationFrame(() => setDrawnKey(offlineKey));
    return () => cancelAnimationFrame(frameId);
  }, [offlineKey, windowed]);
  const drawRows = windowed || drawnKey === offlineKey;

  const total = (from: string) =>
    dailyAmbulances(byId.get(from)!) * (1 + scenario.demand + (byId.get(from)!.surge ?? 0));
  const placed = (from: string) => pinned.filter((p) => p.from === from).reduce((a, p) => a + p.patients, 0);
  const all = off.reduce((a, from) => a + total(from), 0);
  const left = off.reduce((a, from) => a + Math.max(0, total(from) - placed(from)), 0);
  const settled = off.every((from) => !byId.has(from) || total(from) - placed(from) < 0.05);
  const routesFailed = typeof document !== "undefined" && document.documentElement.dataset.routesFailed === "1";

  const auto = () => {
    const prev = new URLSearchParams(window.location.search).get("plan") ?? "";
    const result = reroutePlan(hospitals, scenario, settled ? [] : pinned, reach);
    const budget = new Map(hospitals.map((h) => [h.id, Math.floor(room(h.id) * 10 + 1e-9)]));
    const grouped = new Map<string, number[]>();
    result.moves.forEach((move, index) => {
      const list = grouped.get(move.from);
      if (list) list.push(index);
      else grouped.set(move.from, [index]);
    });
    const patients = result.moves.map((move) => move.patients);
    for (const [from, indexes] of grouped) {
      // a hospital the plan already takes past its limit has no cap, or rounding would strand ambulances
      const maxes = indexes.map((index) =>
        result.overloaded.includes(result.moves[index].to) ? Infinity : (budget.get(result.moves[index].to) ?? 0),
      );
      const shares = apportionTenths(
        indexes.map((index) => result.moves[index].patients),
        total(from),
        maxes,
      );
      indexes.forEach((index, i) => {
        const share = shares[i] ?? 0;
        patients[index] = share;
        const to = result.moves[index].to;
        budget.set(to, (budget.get(to) ?? 0) - Math.round(share * 10));
      });
    }
    save(result.moves.map((move, index) => ({ from: move.from, to: move.to, patients: patients[index] })));
    const next = new URLSearchParams(window.location.search).get("plan") ?? "";
    setDraft(null);
    // a megabyte of weights, fetched only when a plan is asked for
    import("../lib/net.json").then((m) => setDraft(netGap(m.default as unknown as Net, result, next)));
    const stuck = result.moves.length === 0 && result.unserved > 0.05;
    setUnplaced(stuck ? result.unserved : null);
    setSamePlan(prev.length > 0 && prev === next);
  };

  // How much more driving the network's own plan would need than the exact one just applied.
  const netGap = (net: Net, result: ReturnType<typeof reroutePlan>, key: string) => {
    const sources = off
      .filter((from) => byId.has(from))
      .map((from) => ({
        from,
        demand: total(from),
        near: [...(reach.get(from) ?? [])]
          .filter(([id]) => !off.includes(id))
          .map(([id, d]) => ({ id, minutes: d.minutes }))
          .sort((a, b) => a.minutes - b.minutes),
      }));
    const mine = guess(net, sources, (id) => Math.floor(room(id) * 10 + 1e-9) / 10);
    const placed = result.moves.reduce((a, m) => a + m.patients, 0);
    const best = result.moves.reduce((a, m) => a + m.patients * m.addedMinutes, 0) / (1 + scenario.roadSlowdown);
    // only comparable when both place the same patients within every limit
    if (result.overloaded.length || best <= 0 || Math.abs(mine.patients - placed) > 0.05) return null;
    return { key, percent: Math.max(0, Math.round((mine.minutes / best - 1) * 100)) };
  };

  const send = (from: string, to: string, wanted: number) => {
    const mine = pinned.find((p) => p.from === from && p.to === to)?.patients ?? 0;
    const free = mine + Math.max(0, total(from) - placed(from));
    setSamePlan(false);
    const patients = Math.min(Math.max(0, tenth(wanted)), floorTenth(free));
    save([...pinned.filter((p) => p.from !== from || p.to !== to), { from, to, patients }]);
  };

  const optimize = () => {
    setThinking(true);
    setTimeout(() => {
      if (!new URLSearchParams(window.location.search).get("off")) {
        setThinking(false);
        return;
      }
      setDeferZeros(true);
      setThinking(false);
      const now = new URLSearchParams(window.location.search).get("off") ?? "";
      if (off.some((id) => now.split(",").includes(id))) auto();
    }, 100);
  };

  const fluSpare =
    zones.some((z) => z.kind === "flu") &&
    off.some((from) =>
      [...(reach.get(from) ?? [])].some(([id, d]) => {
        if (off.includes(id)) return false;
        if (d.minutes > MAX_MINUTES && !pinned.some((p) => p.from === from && p.to === id)) return false;
        const used = got.get(id) ?? 0;
        return used <= room(id) + 0.001 && room(id) < 0.05;
      }),
    );

  const looksPast90 = off.some((from) => {
    const near = reach.get(from);
    if (!near || !byId.has(from)) return false;
    let spare = 0;
    let farther = false;
    for (const [id, drive] of near) {
      if (off.includes(id) || !byId.has(id)) continue;
      if (drive.minutes <= MAX_MINUTES) spare += room(id);
      else if (room(id) > 0.001) farther = true;
    }
    return farther && spare < total(from);
  });

  return (
    <section className="sheet plan" aria-label="Response plan">
      <header>
        <div>
          <h2>
            {off.length} {off.length > 1 ? "hospitals" : "hospital"} offline
          </h2>
          <p>
            {unplaced != null ? (
              <>No hospital can be reached from here. {count(unplaced)} ambulances a day stay unplaced.</>
            ) : pinned.length ? (
              <>
                <b>{count(all - left)}</b> of {count(all)} ambulances a day placed,{" "}
                {Math.round(averageDrive({ moves, overloaded: [], unserved: left }))} min average drive
                {over.length === 1 && byId.get(over[0]) ? (
                  <b className="red">, 1 hospital over its spare, {byId.get(over[0])!.name}</b>
                ) : (
                  over.length > 0 && <b className="red">, {over.length} over their limit</b>
                )}
              </>
            ) : (
              <>
                <b>{count(all)} ambulances</b> needed a day
              </>
            )}
          </p>
          {samePlan && <p>Same plan</p>}
          {draft && typeof window !== "undefined" && new URLSearchParams(window.location.search).get("plan") === draft.key && (
            <p>
              Least total drive, solved exactly. Our neural net's guess:{" "}
              {draft.percent ? `${draft.percent}% more driving` : "the same driving"}.
            </p>
          )}
          {pinned.length > 0 &&
            left > 0.05 &&
            zones
              .filter((zone) => zone.kind === "flu" && zone.power > 0)
              .map((zone, index) => (
                <p key={`${zone.lat}:${zone.lon}:${zone.power}:${index}`}>
                  {`${KINDS[zone.kind].name} added ${zone.power}% more patients.`}
                </p>
              ))}
        </div>
      </header>
      <button id="plan-it" ref={planButton} className="button primary wide" onClick={optimize} disabled={thinking}>
        {settled || unplaced != null ? (routesFailed ? "Plan again" : "Start over") : "Plan it for me"}
      </button>
      {looksPast90 && <p>{`Plan it for me will look past ${MAX_MINUTES} minutes.`}</p>}
      {thinking &&
        createPortal(
          <div className="thinking" role="status">
            <i aria-hidden="true" />
            Planning routes
          </div>,
          document.body,
        )}
      {fluSpare && <p>The flu used up the spare room nearby.</p>}
      <div
        className="plan-list"
        ref={listRef}
        style={windowed ? { paddingTop: frame.padTop, paddingBottom: frame.padBottom } : undefined}
      >
              {off.slice(frame.start, frame.end).map((from) => (
                <div key={from} data-hid={from}>
                  <h3>
                    <button
                      type="button"
                      className="send-from"
                      onClick={() => {
                        set({ sel: from });
                        onFocus?.(from);
                      }}
                    >
                      Send from {byId.get(from)!.name}
                    </button>
                  </h3>
                  <button type="button" className="button" onClick={() => set({ off: off.filter((x) => x !== from), sel: null })}>
                    Bring back online
                  </button>
                  {drawRows && reach.get(from) ? (
                  <ul>
                    {[...reach.get(from)!]
                      .map(([id, d]) => ({ id, minutes: d.minutes }))
                      .filter((n) => {
                        if (deferZeros && (pinned.find((p) => p.from === from && p.to === n.id)?.patients ?? 0) <= 1e-9)
                          return false;
                        return (
                          !off.includes(n.id) &&
                          (n.minutes <= MAX_MINUTES ||
                            pinned.some((p) => p.from === from && p.to === n.id) ||
                            byId.get(from)!.neighbors.some((nb) => nb.id === n.id && (nb.base ?? nb.minutes) <= MAX_MINUTES))
                        );
                      })
                      .sort((a, b) => {
                        const rank = (id: string) =>
                          ((pinned.find((p) => p.from === from && p.to === id)?.patients ?? 0) > 0 ? 0 : 1);
                        return rank(a.id) - rank(b.id) || a.minutes - b.minutes;
                      })
                      .map((n) => {
                        const h = byId.get(n.id)!;
                        const mine = pinned.find((p) => p.from === from && p.to === n.id)?.patients ?? 0;
                        const used = got.get(n.id) ?? 0;
                        const full = used > room(n.id) + 0.001;
                        const max = Math.ceil(total(from) * 10) / 10;
                        const at = (v: number) => `${Math.min(100, (v / max) * 100)}%`;
                        const driveMinutes = Math.round(n.minutes * (1 + scenario.roadSlowdown));
                        const sliderId = `${from}-${n.id}`;
                        const shown = thumb?.id === sliderId ? thumb.value : mine;
                        const stepped = thumb?.id === sliderId ? thumb.value : tenth(mine);
                        return (
                          <li key={n.id} className={full ? "over" : ""}>
                            <label htmlFor={`${from}-${n.id}`}>
                              {h.name}
                              <small>
                                {n.minutes === 0 && h.address && h.address === byId.get(from)?.address
                                  ? "Same address"
                                  : driveMinutes > MAX_MINUTES
                                    ? "Over 90 min"
                                    : `${driveMinutes} min drive`}
                              </small>
                            </label>
                            <output>{count(mine)}</output>
                            <div className="slide">
                              <button
                                className="round"
                                aria-label={`One fewer to ${h.name} from ${byId.get(from)!.name}`}
                                disabled={mine <= 0}
                                title={mine <= 0 ? "Already at zero" : undefined}
                                onClick={() => send(from, n.id, Math.max(0, tenth(mine - 0.1)))}
                              >
                                <Minus aria-hidden="true" />
                              </button>
                              <input
                                id={sliderId}
                                type="range"
                                min={0}
                                max={max}
                                step={0.1}
                                value={stepped}
                                aria-valuetext={`${count(shown)} ambulances a day`}
                                style={{ "--at": at(stepped), "--cap": at(room(n.id) - (used - mine)) } as React.CSSProperties}
                                onKeyDown={() => {
                                  sliding.current = false;
                                }}
                                onPointerDown={(e) => {
                                  sliding.current = true;
                                  dragged.current = null;
                                  const input = e.currentTarget;
                                  const fromId = from;
                                  const toId = n.id;
                                  const finish = () => {
                                    window.removeEventListener("pointerup", finish);
                                    window.removeEventListener("pointercancel", finish);
                                    if (!sliding.current) return;
                                    sliding.current = false;
                                    const pending = dragged.current;
                                    dragged.current = null;
                                    setThumb(null);
                                    const value =
                                      pending && pending.id === `${fromId}-${toId}` ? pending.value : Number(input.value);
                                    send(fromId, toId, value);
                                  };
                                  window.addEventListener("pointerup", finish);
                                  window.addEventListener("pointercancel", finish);
                                }}
                                onChange={(e) => {
                                  const value = Number(e.currentTarget.value);
                                  if (sliding.current) {
                                    const next = { id: sliderId, value };
                                    dragged.current = next;
                                    setThumb(next);
                                    return;
                                  }
                                  send(from, n.id, value);
                                }}
                              />
                              <button
                                className="round"
                                aria-label={`One more to ${h.name} from ${byId.get(from)!.name}`}
                                disabled={total(from) - placed(from) < 0.001}
                                title={
                                  total(from) - placed(from) < 0.001
                                    ? `All ${count(total(from))} ambulances are already placed.`
                                    : undefined
                                }
                                onClick={() => send(from, n.id, tenth(mine + 0.1))}
                              >
                                <Plus aria-hidden="true" />
                              </button>
                            </div>
                            <small className="note">
                              {full
                                ? `${count(used - room(n.id))} ambulances over the 20% spare${(() => {
                                    const sentBy = off
                                      .filter((id) =>
                                        pinned.some((p) => p.from === id && p.to === n.id && p.patients > 0),
                                      )
                                      .map((id) => byId.get(id)!.name);
                                    if (!sentBy.length) return "";
                                    const list =
                                      sentBy.length === 1
                                        ? sentBy[0]
                                        : `${sentBy.slice(0, -1).join(", ")} and ${sentBy[sentBy.length - 1]}`;
                                    return `, including ${list}`;
                                  })()}`
                                : room(n.id) < 0.05
                                  ? "At its limit"
                                  : room(n.id) - used < 0.05
                                    ? "At its limit"
                                  : (() => {
                                      const tenth = Math.floor((room(n.id) - used) * 10 + 1e-9) / 10;
                                      return tenth < 0.1 ? "At its limit" : `Room for ${tenth.toFixed(1)} more`;
                                    })()}
                            </small>
                          </li>
                        );
                      })}
                  </ul>
                  ) : null}
                </div>
              ))}
      </div>
      <footer>
        {pinned.length > 0 && (
          <button className="link" onClick={() => { setSamePlan(false); save([]); }}>
            Clear plan
          </button>
        )}
        <button className="button danger wide" onClick={() => set({ off: [], sel: null })}>
          Bring all back online
        </button>
      </footer>
    </section>
  );
}
