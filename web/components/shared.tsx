"use client";

import { CircleAlert, CircleCheck, Minus, Plus, Power, SlidersHorizontal, Snowflake, Thermometer, TriangleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import type { Status } from "../lib/rows.ts";
import { AMBULANCE_SHARE, EDV_YEARLY_VISITS, MAX_MINUTES, NEIGHBORS_USED } from "../lib/sim.ts";
import { dailyAmbulances } from "../lib/sim.ts";
import { useHospitals, useScenario } from "../lib/store";

export const RoadMap = dynamic(() => import("./RoadMap"), {
  ssr: false,
  loading: () => <div className="roadmap muted" role="status">Loading map...</div>,
});

/** Ambulances a day, kept readable for small shares. */
export const count = (n: number) => (n > 0 && n < 0.05 ? "<0.1" : n.toFixed(1));

export function NothingOffline() {
  const hospitals = useHospitals();
  // the busiest New Hampshire emergency departments make the clearest examples
  const busiest = hospitals
    .filter((h) => h.state === "NH")
    .sort((a, b) => dailyAmbulances(b) - dailyAmbulances(a))
    .slice(0, 5);
  return (
    <div className="page">
      <h1>Which hospital goes offline?</h1>
      <p className="muted">Pick one to plan where its ambulances should go.</p>
      <ul className="rows">
        {busiest.map((h) => (
          <li key={h.id}>
            <Link href={`/?off=${h.id}`}>
              <span>
                {h.name}
                <span>
                  {h.state}, about {Math.round(dailyAmbulances(h))} ambulances a day
                </span>
              </span>
              <b>Plan</b>
            </Link>
          </li>
        ))}
      </ul>
      <Link className="link" href="/">Or pick any hospital on the map</Link>
    </div>
  );
}

export function ResultsTabs() {
  const path = usePathname();
  const { query } = useScenario();
  return (
    <nav className="segmented no-print" aria-label="Results">
      {[
        ["/impact/", "Impact"],
        ["/reroute/", "Reroute"],
        ["/briefing/", "Briefing"],
      ].map(([href, name]) => (
        <Link key={href} href={href + query({ sel: null })} aria-current={path === href ? "page" : undefined}>
          {name}
        </Link>
      ))}
    </nav>
  );
}

export function Assumptions() {
  const { line } = useScenario();
  return (
    <ul className="assumptions">
      <li>
        Yearly emergency visits by CMS volume band are assumed, not yet verified:{" "}
        {Object.entries(EDV_YEARLY_VISITS).map(([k, v]) => `${k} ${v.toLocaleString("en-US")}`).join(", ")}.
        Hospitals with no reported band count as low.
      </li>
      <li>Assumed share of visits arriving by ambulance: {Math.round(AMBULANCE_SHARE * 100)}% (not yet verified).</li>
      <li>Only ambulance patients are diverted. Walk-ins still arrive.</li>
      <li>
        Patients split over the {NEIGHBORS_USED} nearest open hospitals within {MAX_MINUTES} minutes. Larger and
        closer hospitals take more.
      </li>
      <li>A hospital takes up to {line}% above its normal ambulance load, then passes the rest on.</li>
      <li>The 24-hour playback assumes more ambulances arrive in the daytime than at night (curve not yet sourced).</li>
      <li>Drive times come from OpenStreetMap roads without traffic.</li>
      <li>No live bed counts and no trauma or stroke routing rules. This is a stress test, not a dispatch tool.</li>
    </ul>
  );
}

const ICONS = { Open: CircleCheck, "Near limit": TriangleAlert, Full: CircleAlert, Offline: Power };

export function StatusTag({ status }: { status: Status | "Offline" }) {
  const Icon = ICONS[status];
  return (
    <span className={`tag ${status.toLowerCase().replace(" ", "-")}`}>
      <Icon aria-hidden="true" />
      {status === "Full" ? "At estimated limit" : status}
    </span>
  );
}

export const SLIDERS = [
  ["line", "Spare room at other hospitals", "How far above a normal day each one can go", 10, 35, (v: number) => `${v}%`],
  ["flu", "Extra patients from flu", "Added to every hospital's normal day", 0, 40, (v: number) => `+${v}%`],
  ["snow", "Slower roads from snow", "Added to every drive", 0, 80, (v: number) => `+${v}%`],
] as const;

const EVENTS = [
  ["flu", 15, "Flu outbreak", Thermometer],
  ["snow", 40, "Snowstorm", Snowflake],
] as const;

/** Conditions live on the map itself, like a maps app's category buttons. */
export function ConditionBar({ state }: { state: ReturnType<typeof useScenario> }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="chips" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
      {EVENTS.map(([key, value, name, Icon]) => (
        <button key={key} aria-pressed={state[key] > 0} onClick={() => state.set({ [key]: state[key] > 0 ? 0 : value })}>
          <Icon aria-hidden="true" />
          {name}
        </button>
      ))}
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <SlidersHorizontal aria-hidden="true" />
        Sandbox
      </button>
      {open && (
        <div className="popover">
          <Sliders state={state} />
        </div>
      )}
    </div>
  );
}

export function Sliders({ state }: { state: ReturnType<typeof useScenario> }) {
  return (
    <div className="conditions">
      {SLIDERS.map(([key, name, hint, min, max, format]) => (
        <div className="slide" key={key}>
          <label htmlFor={key}>{name}</label>
          <output htmlFor={key}>{format(state[key])}</output>
          <p>{hint}</p>
          <button
            className="round"
            aria-label={`Lower: ${name}`}
            disabled={state[key] <= min}
            onClick={() => state.set({ [key]: Math.max(min, state[key] - 5) })}
          >
            <Minus aria-hidden="true" />
          </button>
          <input
            id={key}
            type="range"
            min={min}
            max={max}
            value={state[key]}
            onChange={(e) => state.set({ [key]: Number(e.target.value) })}
          />
          <button
            className="round"
            aria-label={`Raise: ${name}`}
            disabled={state[key] >= max}
            onClick={() => state.set({ [key]: Math.min(max, state[key] + 5) })}
          >
            <Plus aria-hidden="true" />
          </button>
        </div>
      ))}
      {state.flu >= state.line && (
        <p className="red">Flu patients fill all the spare room, so no hospital can take more.</p>
      )}
    </div>
  );
}
