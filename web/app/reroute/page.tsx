"use client";

import { useMemo } from "react";
import { NothingOffline, ResultsTabs, count } from "../../components/shared";
import { averageDrive, reroutePlan, runScenario } from "../../lib/sim.ts";
import { useHospitals, useScenario } from "../../lib/store";

export default function ReroutePage() {
  const hospitals = useHospitals();
  const { scenario, query } = useScenario();
  const before = useMemo(() => runScenario(hospitals, scenario), [hospitals, scenario]);
  const plan = useMemo(() => reroutePlan(hospitals, scenario), [hospitals, scenario]);
  if (!scenario.offline.length) return <NothingOffline />;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const moves = [...plan.moves].sort((a, b) => a.from.localeCompare(b.from) || a.addedMinutes - b.addedMinutes);

  return (
    <div className="page">
      <ResultsTabs />
      <h1>Where to send each ambulance</h1>
      <p className="lede">Closest hospital with room first, and none gets more than it can handle.</p>
      <table className="compare">
        <thead>
          <tr>
            <th>Each day</th>
            <th>Without a plan</th>
            <th>With this plan</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Overflowing hospitals</th>
            <td className={before.overloaded.length ? "num red" : "num"}>{before.overloaded.length}</td>
            <td className="num">0</td>
          </tr>
          <tr>
            <th scope="row">Average drive</th>
            <td className="num">{Math.round(averageDrive(before))} min</td>
            <td className="num">{Math.round(averageDrive(plan))} min</td>
          </tr>
          <tr>
            <th scope="row">Nowhere to go</th>
            <td className="num">{count(before.unserved)}</td>
            <td className={plan.unserved >= 0.05 ? "num red" : "num"}>{count(plan.unserved)}</td>
          </tr>
        </tbody>
      </table>
      {plan.unserved >= 0.05 && (
        <p className="red">{count(plan.unserved)} ambulances a day do not fit nearby. They need help from further away.</p>
      )}
      <h2>Instructions</h2>
      {moves.length === 0 && <p>No hospital has spare room under these conditions.</p>}
      <ul className="exits">
        {moves.map((m, i) => (
          <li key={m.from + m.to}>
            <b>EXIT {i + 1}</b>
            <span>
              <strong>{byId.get(m.to)!.name}</strong>
              <span>
                {count(m.patients)} a day from {byId.get(m.from)!.name}
              </span>
            </span>
            <span className="mins">{Math.round(m.addedMinutes)} min</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
