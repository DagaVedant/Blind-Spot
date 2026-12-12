"use client";

import Link from "next/link";
import { useMemo } from "react";
import { count } from "../../components/shared";
import { rankCritical } from "../../lib/sim.ts";
import { useHospitals, useScenario } from "../../lib/store";

export default function RankingPage() {
  const hospitals = useHospitals();
  const { scenario, line, flu, snow, query } = useScenario();
  const ranked = useMemo(() => rankCritical(hospitals, scenario), [hospitals, scenario]);
  const byId = new Map(hospitals.map((h) => [h.id, h]));

  return (
    <div className="page wide">
      <h1>Which hospital would hurt most to lose</h1>
      <p className="lede">
        Each New Hampshire hospital taken offline alone. Tap a name to open that scenario on the map.
      </p>
      <p className="muted small">
        Current conditions: overload line {line}%, flu +{flu}%, snow +{snow}% drive time.
      </p>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Hospital ranking">
        <table className="ranking">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Hospital lost</th>
              <th>Hospitals that fill up</th>
              <th>Average drive</th>
              <th>No hospital, a day</th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((r, i) => (
              <tr key={r.id}>
                <td className="num">{i + 1}</td>
                <td>
                  <Link href={"/" + query({ off: [r.id], sel: null })}>{byId.get(r.id)!.name}</Link>
                </td>
                <td className="num">{r.full}</td>
                <td className="num">{r.drive ? `${Math.round(r.drive)} min` : "-"}</td>
                <td className="num">{count(r.unserved)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
