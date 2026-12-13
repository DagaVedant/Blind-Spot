"use client";

import { Biohazard, Circle, Construction, Droplet, SlidersHorizontal, Snowflake, Square, Tornado, TrafficCone, Wind, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { KINDS, type Kind } from "../lib/events.ts";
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
  const count = zones.length + jams.length;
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
                    setDrawing(kind);
                  }}
                >
                  <Icon aria-hidden="true" />
                  {KINDS[kind].name}
                </button>
              );
            })}
          </div>
          {zones.map((z, i) => (
            <div className="zone" key={`${i}${z.kind}${z.lat}`}>
              <b style={{ color: KINDS[z.kind].color }}>{KINDS[z.kind].name}</b>
              <button
                className="round"
                aria-label={`Remove ${KINDS[z.kind].name}`}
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
          ))}
          <h3>Highway traffic jam</h3>
          <div className="kinds">
            {Object.keys(highways).map((name) => (
              <button
                key={name}
                aria-pressed={jams.includes(name)}
                onClick={() => set({ jams: jams.includes(name) ? jams.filter((j) => j !== name) : [...jams, name] })}
              >
                {name}
              </button>
            ))}
          </div>
          {count > 0 && (
            <button className="link" onClick={() => set({ zones: [], jams: [] })}>
              Clear all
            </button>
          )}
        </div>
      )}
    </div>
  );
}
