"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Bars, Hourly } from "../../components/Charts";
import { NothingOffline, ResultsTabs, StatusTag, count } from "../../components/shared";
import { impactRows, type Row } from "../../lib/rows.ts";
import { runScenario } from "../../lib/sim.ts";
import { useHospitals, useScenario } from "../../lib/store";

const COLUMNS: [keyof Row, string][] = [
  ["name", "Hospital"],
  ["town", "Town"],
  ["added", "Extra ambulances a day"],
  ["above", "Above its normal load"],
  ["minutes", "Drive from diverting hospital"],
  ["status", "Status"],
];

export default function ImpactPage() {
  const hospitals = useHospitals();
  const { scenario, line, query } = useScenario();
  const [sort, setSort] = useState<{ key: keyof Row; up: boolean }>({ key: "added", up: false });
  const result = useMemo(() => runScenario(hospitals, scenario), [hospitals, scenario]);
  if (!scenario.offline.length) return <NothingOffline />;

  const rows = impactRows(hospitals, result, scenario).sort((a, b) => {
    const x = a[sort.key];
    const y = b[sort.key];
    const order = typeof x === "string" ? x.localeCompare(y as string) : Number(x) - Number(y);
    return sort.up ? order : -order;
  });
  const names = scenario.offline.map((id) => hospitals.find((h) => h.id === id)!.name).join(" and ");
  const full = result.overloaded.length;
  const busiest = [...rows].sort((a, b) => b.above - a.above).slice(0, 8);
  const isFull = (id: string) => result.overloaded.includes(id);
  const waits = busiest
    .map((r) => ({ id: r.id, name: r.name, value: hospitals.find((h) => h.id === r.id)!.op18b ?? 0, full: isFull(r.id) }))
    .filter((r) => r.value > 0);

  return (
    <div className="page wide">
      <ResultsTabs />
      <h1>Who takes the patients</h1>
      <p className="lede">
        With {names} offline, {rows.length} hospitals receive diverted ambulances and{" "}
        <span className={full ? "red strong" : ""}>{full} of them fill up</span>.
        {result.unserved >= 0.05 && (
          <span className="red strong"> {count(result.unserved)} ambulances a day have nowhere to go.</span>
        )}
      </p>
      <Bars
        title="How much busier each hospital gets"
        note={`Ambulances above a normal day. The dashed line is the ${line}% it can absorb.`}
        rows={busiest.map((r) => ({ id: r.id, name: r.name, value: r.above, full: isFull(r.id) }))}
        format={(n) => `${Math.round(n)}%`}
        limit={line}
      />
      <Hourly perDay={rows.reduce((a, r) => a + r.added, 0)} />
      <Bars
        title="How long an ER visit already takes there"
        note="Typical minutes from arrival to leaving, as reported to CMS."
        rows={waits}
        format={(n) => `${Math.round(n)} min`}
      />
      <h2>Every receiving hospital</h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Receiving hospitals">
        <table className="impact">
          <thead>
            <tr>
              {COLUMNS.map(([key, name]) => (
                <th key={key} aria-sort={sort.key === key ? (sort.up ? "ascending" : "descending") : undefined}>
                  <button
                    onClick={() =>
                      setSort({ key, up: sort.key === key ? !sort.up : key === "name" || key === "town" || key === "status" })
                    }
                  >
                    {name}
                    {sort.key === key && (sort.up ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><Link href={"/" + query({ sel: r.id })}>{r.name}</Link></td>
                <td>{r.town}</td>
                <td className="num">{count(r.added)}</td>
                <td className="num">{Math.round(r.above)}%</td>
                <td className="num">{Math.round(r.minutes)} min</td>
                <td><StatusTag status={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Patient counts are estimates. A full hospital takes patients up to the line and passes the rest on.</p>
    </div>
  );
}
