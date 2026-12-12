import { HOURLY_ARRIVALS } from "../lib/sim.ts";
import "./charts.css";

export interface Bar {
  id: string;
  name: string;
  value: number;
  /** drawn red and marked "full" */
  full?: boolean;
}

/** Horizontal bars with the value written on each, so nothing depends on hover or color. */
export function Bars({
  title,
  note,
  rows,
  format,
  limit,
}: {
  title: string;
  note?: string;
  rows: Bar[];
  format: (n: number) => string;
  /** dashed marker, e.g. the overload line */
  limit?: number;
}) {
  const max = Math.max(limit ?? 0, ...rows.map((r) => r.value)) || 1;
  return (
    <figure className="chart">
      <figcaption>
        {title}
        {note && <span>{note}</span>}
      </figcaption>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <span className="chart-name">{r.name}</span>
            <span className="chart-track">
              <i className={r.full ? "full" : ""} style={{ width: `${(r.value / max) * 100}%` }} />
              {limit !== undefined && <b style={{ left: `${(limit / max) * 100}%` }} />}
            </span>
            <span className="chart-value">
              {format(r.value)}
              {r.full ? ", full" : ""}
            </span>
          </li>
        ))}
      </ul>
    </figure>
  );
}

const DAY = HOURLY_ARRIVALS.reduce((a, b) => a + b, 0);

/** Diverted ambulances arriving in each hour of the day. */
export function Hourly({ perDay }: { perDay: number }) {
  const values = HOURLY_ARRIVALS.map((w) => (w / DAY) * perDay);
  const max = Math.max(...values) || 1;
  const peak = values.indexOf(max);
  const at = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return (
    <figure className="chart">
      <figcaption>
        When the diverted ambulances arrive
        <span>
          Estimate. Busiest around {at(peak)}, about {max.toFixed(1)} an hour.
        </span>
      </figcaption>
      <div className="chart-columns" role="img" aria-label={`Diverted ambulances by hour, peaking at ${at(peak)}`}>
        {values.map((v, h) => (
          <i key={h} style={{ height: `${(v / max) * 100}%` }} title={`${at(h)}: ${v.toFixed(1)}`} />
        ))}
      </div>
      <div className="chart-axis" aria-hidden="true">
        <span>00:00</span>
        <span>06:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>
    </figure>
  );
}
