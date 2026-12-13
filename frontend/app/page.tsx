"use client";

import { Ambulance, Building2, Clock, MapPin, Power, Users, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Sandbox } from "../components/Sandbox";
import { KINDS, type Kind } from "../lib/events.ts";
import { useWorld } from "../lib/world";
import { RoadMap, StatusTag, count } from "../components/shared";
import { Photo } from "../components/Photo";
import { PlanSheet, usePlan } from "../components/PlanSheet";
import { statusOf } from "../lib/rows.ts";
import { EDV_YEARLY_VISITS, dailyAmbulances, received, runScenario, reroutePlan } from "../lib/sim.ts";
import { useScenario } from "../lib/store";
import type { Hospital } from "../lib/types.ts";

const whole = (n: number) => Math.round(n).toLocaleString("en-US");

function Facts({ h }: { h: Hospital }) {
  return (
    <ul className="facts">
      {h.address && (
        <li>
          <MapPin aria-hidden="true" />
          <span>
            {h.address}, {h.city}, {h.state}
          </span>
        </li>
      )}
      <li>
        <Users aria-hidden="true" />
        <span>
          About {whole(EDV_YEARLY_VISITS[h.edv])} emergency patients a year
          <span>{whole(EDV_YEARLY_VISITS[h.edv] / 365)} a day (estimate)</span>
        </span>
      </li>
      <li>
        <Ambulance aria-hidden="true" />
        <span>About {count(dailyAmbulances(h))} ambulances a day (estimate)</span>
      </li>
      <li>
        <Clock aria-hidden="true" />
        <span>{h.op18b ? `${h.op18b} minute typical ER visit` : "ER visit time not reported"}</span>
      </li>
      <li>
        <Building2 aria-hidden="true" />
        <span>{h.edvReported === false ? "ER volume not reported" : `ER volume: ${h.edv}`}</span>
      </li>
    </ul>
  );
}

export default function MapPage() {
  const world = useWorld();
  const { hospitals } = world;
  const [drawing, setDrawing] = useState<Kind | null>(null);
  const [rect, setRect] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);
  const state = useScenario();
  const { scenario, sel, set, query } = state;
  const off = scenario.offline;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const h = sel ? byId.get(sel) : undefined;

  const result = useMemo(() => runScenario(hospitals, scenario), [hospitals, scenario]);
  const added = useMemo(() => received(result, hospitals, scenario), [result, hospitals, scenario]);
  const plan = usePlan();
  const planned = plan.pinned.length > 0;
  const open = (id: string | null) => set({ sel: id });
  const toggle = (id: string) =>
    off.includes(id)
      ? set({ off: off.filter((x) => x !== id), sel: null })
      : set({ off: [...off, id], sel: null });

  const isOff = h ? off.includes(h.id) : false;
  const atLimit = planned ? plan.over : result.overloaded;
  const extra = h ? ((planned ? plan.got : added).get(h.id) ?? 0) : 0;
  const above = h ? (extra / dailyAmbulances(h)) * 100 : 0;
  const sources = h ? (planned ? plan.moves : result.moves).filter((m) => m.to === h.id) : [];

  
  const everyday = useMemo(
    () =>
      hospitals.flatMap((x) => {
        const n = !off.includes(x.id) && x.neighbors.find((n) => !off.includes(n.id));
        return n ? [{ from: x.id, to: n.id, patients: 1, minutes: n.minutes, wave: 1, calm: true }] : [];
      }),
    [hospitals, off.join()],
  );
  const status = !h
    ? "Open"
    : isOff
      ? "Offline"
      : extra > 0
        ? statusOf(atLimit.includes(h.id), above, scenario)
        : "Open";

  
  const side = off.length > 0 && !h;
  
  
  const auto = result.moves.filter((m) => m.patients >= 0.3);
  const shown = planned ? plan.moves : auto.length || !off.length ? auto : reroutePlan(hospitals, scenario).moves;
  
  const receivers = [...new Set(shown.map((m) => m.to))];
  const filled = receivers.filter((id) => atLimit.includes(id));
  const taking = receivers;

  // keyboard users keep their place: pin -> Take offline -> Plan it for me
  useEffect(() => {
    if (h && !side) document.getElementById("take-offline")?.focus();
  }, [h?.id]);
  useEffect(() => {
    const now = document.activeElement;
    if (side && (now === document.body || now?.id === "take-offline")) document.getElementById("plan-it")?.focus();
  }, [side]);
  if (!hospitals.length) return null;

  return (
    <div className="mapscreen">
      <p className="sr-only" role="status">
        {off.length} {off.length === 1 ? "hospital" : "hospitals"} offline
      </p>
      {side && (
        <section className="panel">
          <PlanSheet plan={plan} onFocus={setFocusId} onThinking={setPlanning} />
        </section>
      )}
      {h && !side && (
      <section className="panel" aria-label="Hospital details">
          <div className="place" key={h.id}>
            <figure>
              <Photo h={h} />
              <button className="round" aria-label="Close" onClick={() => set({ sel: null })}>
                <X aria-hidden="true" />
                Close
              </button>
            </figure>
            <header>
              <h1>{h.name}</h1>
              <p className="muted">
                Hospital in {h.city ? `${h.city}, ` : ""}
                {h.state}
              </p>
              <StatusTag status={status} />
              <button id="take-offline" className={isOff ? "button primary wide offline-toggle" : "button danger wide offline-toggle"} onClick={() => toggle(h.id)}>
                <Power aria-hidden="true" /> {isOff ? "Bring back online" : "Take offline"}
              </button>
            </header>

            <div className="block">
              <Facts h={h} />
            </div>

            {!isOff && extra > 0 && (
              <div className="block load">
                <h2>Extra ambulances</h2>
                <p>
                  <strong>{Math.round(above)}% more</strong> than a normal day, in this simulation
                </p>
                <div className="bar" aria-hidden="true">
                  <i style={{ flex: 100 }} />
                  <i style={{ flex: above }} />
                </div>
                {status === "Full" && <p>That is its estimated limit. Anything more is sent on to other hospitals.</p>}
                <ul>
                  {sources.map((m) => (
                    <li key={m.from + m.wave}>
                      <Ambulance aria-hidden="true" />
                      <span>
                        {count(m.patients)} a day sent its way from {byId.get(m.from)!.name}
                        <span>{Math.round(m.addedMinutes)} min drive</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="block small muted">
              Patient and ambulance counts are estimates from the federal ER volume group. Limits are simulated, not a
              report about this hospital.
            </p>
          </div>
      </section>
      )}

      <div className="mapwrap">
        <Sandbox world={world} drawing={drawing} setDrawing={setDrawing} rect={rect} setRect={setRect} />
        <RoadMap
          label="Map of hospitals and ambulance routes. Tab to a hospital and press Enter to open it."
          hospitals={hospitals}
          offline={off}
          full={filled}
          near={taking.filter((id) => !filled.includes(id))}
          load={Object.fromEntries(planned ? plan.got : added)}
          zones={world.zones}
          solved={plan.solved}
          jams={world.jams.flatMap((name) => (world.highways[name] ? [{ name, line: world.highways[name] }] : []))}
          onRemoveZone={(i) => world.set({ zones: world.zones.filter((_, k) => k !== i) })}
          onRemoveJam={(name) => world.set({ jams: world.jams.filter((j) => j !== name) })}
          drawing={drawing}
          rect={rect}
          onDraw={(zone) => {
            world.set({ zones: [...world.zones, { ...zone, kind: drawing!, power: KINDS[drawing!].start }] });
            setDrawing(null);
          }}
          selected={sel}
          focusId={focusId}
          onSelect={open}
          animate
          thinking={planning}
          spill={shown}
          routes={[
            ...everyday,
            ...shown.map((m) => ({
              from: m.from,
              to: m.to,
              patients: m.patients,
              minutes: m.addedMinutes,
              wave: m.wave,
              via: m.via,
            })),
          ]}
        />
        {!off.length && !h && (
          <ol className="howto">
            <li>Click any hospital</li>
            <li>Take it offline (a cyberattack)</li>
            <li>Send its ambulances somewhere safe</li>
          </ol>
        )}
      </div>
    </div>
  );
}
