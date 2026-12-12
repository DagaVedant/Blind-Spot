"use client";

import { Printer } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Assumptions, NothingOffline, ResultsTabs, StatusTag, count } from "../../components/shared";
import { impactRows } from "../../lib/rows.ts";
import { dailyAmbulances, reroutePlan, runScenario } from "../../lib/sim.ts";
import { useHospitals, useScenario } from "../../lib/store";

export default function BriefingPage() {
  const hospitals = useHospitals();
  const { scenario, line, flu, snow } = useScenario();
  const result = useMemo(() => runScenario(hospitals, scenario), [hospitals, scenario]);
  const plan = useMemo(() => reroutePlan(hospitals, scenario), [hospitals, scenario]);
  const [date, setDate] = useState("");
  useEffect(() => setDate(new Date().toLocaleDateString("en-US", { dateStyle: "long" })), []);
  if (!scenario.offline.length) return <NothingOffline />;

  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const down = scenario.offline.map((id) => byId.get(id)!);
  const rows = impactRows(hospitals, result, scenario).sort((a, b) => b.added - a.added);
  const displaced = down.reduce((a, h) => a + dailyAmbulances(h), 0) * (1 + scenario.demand);
  const full = result.overloaded.map((id) => byId.get(id)!.name);

  return (
    <article className="page briefing">
      <ResultsTabs />
      <div className="actions no-print">
        <button className="button primary" onClick={() => window.print()}><Printer aria-hidden="true" /> Print or save as PDF</button>
      </div>
      <h1>If {down.map((h) => h.name).join(" and ")} {down.length > 1 ? "go" : "goes"} offline</h1>
      <p className="muted">
        Cyberattack stress test, one day. {date}. Overload line {line}%, flu demand +{flu}%, snow +{snow}% drive time.
      </p>

      <h2>Summary</h2>
      <p>
        About {count(displaced)} ambulances a day can no longer go to {down.map((h) => h.name).join(" or ")}.{" "}
        {rows.length} hospitals receive them.{" "}
        {full.length
          ? `${full.length} fill up and pass patients on: ${full.join(", ")}.`
          : "None of them goes past the overload line."}{" "}
        {result.unserved >= 0.05 && `${count(result.unserved)} a day have no hospital within reach.`}
      </p>

      <h2>Receiving hospitals</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Receiving hospitals">
        <table>
          <thead>
            <tr>
              <th>Hospital</th>
              <th>Extra a day</th>
              <th>Above normal</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.name}, {r.town}</td>
                <td className="num">{count(r.added)}</td>
                <td className="num">{Math.round(r.above)}%</td>
                <td><StatusTag status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Suggested reroute</h2>
      {plan.moves.length === 0 && <p>No nearby hospital has spare room under these conditions.</p>}
      <ul>
        {plan.moves.map((m) => (
          <li key={m.from + m.to}>
            {count(m.patients)} a day from {byId.get(m.from)!.name} to {byId.get(m.to)!.name} (
            {Math.round(m.addedMinutes)} min)
          </li>
        ))}
      </ul>
      {plan.unserved >= 0.05 && <p className="red">{count(plan.unserved)} a day do not fit and need another arrangement.</p>}

      <h2>What this assumes</h2>
      <Assumptions />

      <h2>Sources</h2>
      <ul>
        <li>CMS Provider Data, Hospital General Information (xubh-q36u) and Timely and Effective Care (yv7e-xc69).</li>
        <li>Addresses located with the US Census Geocoder, or OpenStreetMap Nominatim where Census found no match.</li>
        <li>Roads and drive times: OpenStreetMap contributors, routed with OSRM.</li>
        <li>Related research: Omega (2026), doi 10.1016/j.omega.2026.103578.</li>
      </ul>
    </article>
  );
}
