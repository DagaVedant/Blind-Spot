"use client";

import { CircleAlert, CircleCheck, Power, TriangleAlert } from "lucide-react";
import dynamic from "next/dynamic";
import type { Status } from "../lib/rows.ts";

export const RoadMap = dynamic(() => import("./RoadMap"), {
  ssr: false,
  loading: () => <div className="roadmap muted" role="status">Loading map...</div>,
});


export const count = (n: number) => (n > 0 && n < 0.05 ? "<0.1" : n.toFixed(1));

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
