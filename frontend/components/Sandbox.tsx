"use client";

import { Biohazard, Circle, Construction, Droplet, SlidersHorizontal, Snowflake, Square, Tornado, TrafficCone, Wind, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { KINDS, type Kind } from "../lib/events.ts";
import { useScenario } from "../lib/store";
import type { useWorld } from "../lib/world";

const ICONS = { flu: Biohazard, snow: Snowflake, ice: Droplet, hurricane: Wind, tornado: Tornado, traffic: TrafficCone, closed: Construction };

export function Sandbox({
  world,
  drawing,
  setDrawing,
  rect,
  setRect,
}: {
  world: ReturnType<typeof useWorld>;
  drawing: Kind | null;
  setDrawing: (kind: Kind | null) => void;
  rect: boolean;
  setRect: (rect: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const { zones, jams, highways, set } = world;
  const { line, flu, snow, set: setScenario } = useScenario();
  const sliders = [
    { key: "flu", name: "Extra demand", value: flu, min: 0, max: 40 },
    { key: "snow", name: "Roads slower", value: snow, min: 0, max: 80 },
    { key: "line", name: "Capacity line", value: line, min: 10, max: 35 },
  ];
  const [picked, setPicked] = useState<string[] | null>(null);
  const shownJams = picked ?? jams;
  const count = zones.length + shownJams.length;
  const setWorld = useRef(set);
  setWorld.current = set;
  const jamGen = useRef(0);
  const close = (restoreFocus = false) => {
    setDrawing(null);
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    popover.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: PointerEvent) => {
      if (drawing) return;
      if (!root.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open, drawing]);

  // Escape works from anywhere on the page while the menu is open or a shape is being drawn
  useEffect(() => {
    if (!open && !drawing) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [open, drawing]);
  useEffect(() => {
    setPicked((cur) => (cur && cur.join(",") === jams.join(",") ? null : cur));
  }, [jams]);

  return (
    <div
      ref={root}
      className="chips"
      onKeyDown={(e) => {
        // keep Tab inside the menu while it is open
        if (e.key !== "Tab" || !open || drawing) return;
        const items = [trigger.current, ...(popover.current?.querySelectorAll<HTMLElement>("button, input") ?? [])].filter(
          (x): x is HTMLElement => !!x,
        );
        const [first, last] = [items[0], items[items.length - 1]];
        if (e.shiftKey && document.activeElement === first) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-controls="sandbox-options"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close(true) : (setDrawing(null), setOpen(true)))}
      >
        <SlidersHorizontal aria-hidden="true" />
        Sandbox{count > 0 && ` (${count})`}
      </button>
      {drawing && (
        <p className="draw-hint" role="status">
          Drag on the map to draw the {KINDS[drawing].name.toLowerCase()}, or use the arrow keys to move it, plus and minus to resize, and Enter to place it. Escape cancels.
        </p>
      )}
      
      {open && !drawing && (
        <div ref={popover} id="sandbox-options" className="popover sandbox" role="dialog" aria-label="Sandbox options">
          <div className="scenario-controls">
            {sliders.map((s) => (
              <label key={s.key}>
                {s.name} {s.value}%
                <input
                  type="range"
                  min={s.min}
                  max={s.max}
                  value={s.value}
                  aria-valuetext={`${s.value}%`}
                  style={{ "--at": `${((s.value - s.min) / (s.max - s.min)) * 100}%`, "--cap": "0%" } as React.CSSProperties}
                  onChange={(e) => setScenario({ [s.key]: Number(e.target.value) })}
                />
              </label>
            ))}
          </div>
          <div className="kinds" role="group" aria-label="Shape to draw">
            {[false, true].map((box) => (
              <button type="button" key={String(box)} aria-pressed={rect === box} onClick={() => setRect(box)}>
                {box ? <Square aria-hidden="true" /> : <Circle aria-hidden="true" />}
                {box ? "Rectangle" : "Circle"}
              </button>
            ))}
          </div>
          <div className="kinds">
            {(Object.keys(KINDS) as Kind[]).map((kind) => {
              const Icon = ICONS[kind];
              return (
                <button
                  type="button"
                  key={kind}
                  aria-pressed={drawing === kind}
                  onClick={() => {
                    setOpen(false);
                    setDrawing(kind);
                  }}
                >
                  <Icon aria-hidden="true" />
                  {KINDS[kind].name}
                </button>
              );
            })}
          </div>
          {zones.map((z, i) => {
            const outbreaks = z.kind === "flu" ? zones.filter((o) => o.kind === "flu") : [];
            const number = outbreaks.length > 1 ? outbreaks.indexOf(z) + 1 : 0;
            const title = number ? `${KINDS[z.kind].name} ${number}` : KINDS[z.kind].name;
            const removeLabel = number ? `Remove ${KINDS[z.kind].name.toLowerCase()} ${number}` : `Remove ${KINDS[z.kind].name}`;
            return (
            <div className="zone" key={`${i}${z.kind}${z.lat}`}>
              <b style={{ color: KINDS[z.kind].color }}>
                {title} {Math.round(z.km)} km
              </b>
              <button
                className="round"
                aria-label={removeLabel}
                onClick={() => set({ zones: zones.filter((_, k) => k !== i) })}
              >
                <X aria-hidden="true" />
              </button>
              {z.kind !== "closed" && (
                <label>
                  {z.power}% {KINDS[z.kind].unit}
                  <input
                    type="range"
                    min={0}
                    max={500}
                    step={10}
                    value={z.power}
                    onChange={(e) => set({ zones: zones.map((o, k) => (k === i ? { ...o, power: Number(e.target.value) } : o)) })}
                  />
                </label>
              )}
            </div>
            );
          })}
          <h3>Highway traffic jam</h3>
          <div className="kinds">
            {Object.keys(highways).map((name) => (
              <button
                key={name}
                aria-pressed={shownJams.includes(name)}
                onClick={() => {
                  const next = shownJams.includes(name) ? shownJams.filter((j) => j !== name) : [...shownJams, name];
                  const gen = ++jamGen.current;
                  flushSync(() => setPicked(next));
                  requestAnimationFrame(() => {
                    if (jamGen.current === gen) setWorld.current({ jams: next });
                  });
                }}
              >
                {name}
              </button>
            ))}
          </div>
          {count > 0 && (
            <button
              className="link"
              onClick={() => {
                jamGen.current += 1;
                flushSync(() => setPicked([]));
                set({ zones: [], jams: [] });
              }}
            >
              Clear all
            </button>
          )}
        </div>
      )}
    </div>
  );
}
