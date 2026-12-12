"use client";

import { useMemo } from "react";
import Search from "../../components/Search";
import { RoadMap, Sliders, count } from "../../components/shared";
import { averageDrive, runScenario } from "../../lib/sim.ts";
import { useHospitals, useScenario } from "../../lib/store";

function Side({ name, state }: { name: string; state: ReturnType<typeof useScenario> }) {
  const hospitals = useHospitals();
  const { scenario, set } = state;
  const off = scenario.offline;
  const byId = new Map(hospitals.map((h) => [h.id, h]));
  const result = useMemo(() => runScenario(hospitals, scenario), [hospitals, scenario]);

  return (
    <section className="side" aria-label={`Scenario ${name}`}>
      <div>
        <h2>Scenario {name}</h2>
        <p>
          {off.length ? off.map((id) => byId.get(id)!.name).join(", ") + " offline" : "Nothing offline yet"}
        </p>
      </div>
      <Search
        hospitals={hospitals.filter((h) => !off.includes(h.id))}
        label={`Take a hospital offline in ${name}`}
        onPick={(id) => set({ off: [...off, id] })}
      />
      {off.length > 0 && (
        <p className="actions">
          {off.map((id) => (
            <button key={id} className="button" onClick={() => set({ off: off.filter((x) => x !== id) })}>
              Restore {byId.get(id)!.name}
            </button>
          ))}
        </p>
      )}
      <Sliders state={state} />
      <dl className="figures">
        <div><dt>Hospitals full</dt><dd>{result.overloaded.length}</dd></div>
        <div><dt>Average extra drive</dt><dd>{off.length ? `${Math.round(averageDrive(result))} min` : "-"}</dd></div>
        <div><dt>Ambulances a day with nowhere to go</dt><dd>{count(result.unserved)}</dd></div>
      </dl>
      <div className="mini">
        <RoadMap
          label={`Map of scenario ${name}`}
          hospitals={hospitals}
          offline={off}
          full={result.overloaded}
          routes={result.moves
            .filter((m) => m.patients >= 0.3)
            .map((m) => ({ from: m.from, to: m.to, patients: m.patients, minutes: m.addedMinutes, wave: m.wave }))}
        />
      </div>
      {result.overloaded.length > 0 && (
        <p>
          <span className="strong">Full:</span> {result.overloaded.map((id) => byId.get(id)!.name).join(", ")}
        </p>
      )}
    </section>
  );
}

export default function ComparePage() {
  const a = useScenario();
  const b = useScenario("2");
  return (
    <div className="page wide">
      <h1>Compare two what-ifs</h1>
      <p className="lede">Set up A, copy it into B, then change one thing and read the numbers side by side.</p>
      <p className="actions">
        <button
          className="button"
          onClick={() => b.set({ off: a.scenario.offline, line: a.line, flu: a.flu, snow: a.snow })}
        >
          Copy scenario A into B
        </button>
      </p>
      <div className="sides">
        <Side name="A" state={a} />
        <Side name="B" state={b} />
      </div>
    </div>
  );
}
