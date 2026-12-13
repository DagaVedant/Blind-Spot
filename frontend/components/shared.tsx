"use client";

import { CircleAlert, CircleCheck, Power, TriangleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import type { Status } from "../lib/rows.ts";

export const RoadMap = dynamic(() => import("./RoadMap"), {
  ssr: false,
  loading: () => <div className="roadmap muted" role="status">Loading map...</div>,
});


export const count = (n: number) => (n > 0 && n < 0.05 ? "<0.1" : n.toFixed(1));

export const tenth = (n: number) => Math.round(n * 10) / 10;

export const floorTenth = (n: number) => Math.floor(n * 10 + 1e-9) / 10;

/** Tenths that add up to tenth(total). The largest leftover takes the next tenth. */
export function apportionTenths(amounts: number[], total: number, maxTenths?: number[]): number[] {
  const target = Math.round(total * 10);
  const rows = amounts.map((n, i) => {
    const tenths = Math.round(n * 10);
    return {
      n,
      tenths,
      leftover: n * 10 - tenths,
      max: maxTenths?.[i] ?? Number.POSITIVE_INFINITY,
    };
  });
  let sum = rows.reduce((a, row) => a + row.tenths, 0);
  const tiny = (row: { n: number }) => row.n > 0 && row.n < 0.05;
  let guard = amounts.length * 4 + 4;
  while (sum !== target && guard-- > 0) {
    if (sum < target) {
      const open = rows.filter((row) => !tiny(row) && row.tenths < row.max);
      const pool = open.length ? open : rows.filter((row) => !tiny(row));
      const use = pool.length ? pool : rows;
      if (!use.length) break;
      use.sort((a, b) => b.leftover - a.leftover || b.n - a.n);
      const pick = use[0];
      pick.tenths += 1;
      pick.leftover -= 1;
      sum += 1;
    } else {
      const use = rows.filter((row) => row.tenths > 0 && !tiny(row));
      if (!use.length) break;
      use.sort((a, b) => a.leftover - b.leftover || a.n - b.n);
      const pick = use[0];
      pick.tenths -= 1;
      pick.leftover += 1;
      sum -= 1;
    }
  }
  guard = amounts.length * 4 + 4;
  while (guard-- > 0) {
    const over = rows.filter((row) => row.tenths > row.max);
    const under = rows.filter((row) => row.tenths < row.max && !tiny(row));
    if (!over.length || !under.length) break;
    over.sort((a, b) => b.tenths - b.max - (a.tenths - a.max));
    under.sort((a, b) => b.leftover - a.leftover || b.n - a.n);
    over[0].tenths -= 1;
    over[0].leftover += 1;
    under[0].tenths += 1;
    under[0].leftover -= 1;
  }
  return rows.map((row) => row.tenths / 10);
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
