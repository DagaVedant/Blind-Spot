"use client";

import { Assumptions } from "../../components/shared";

export default function MethodPage() {
  return (
    <div className="page">
      <h1>How it works</h1>
      <h2>The rule</h2>
      <ol>
        <li>A hospital goes offline. Its ambulances go to the nearest open hospitals, bigger and closer ones first.</li>
        <li>A hospital that passes its overload line is full. It keeps what fits and passes on only the rest.</li>
        <li>This repeats until everyone has a hospital, or none is left within reach.</li>
      </ol>
      <h2>What it assumes</h2>
      <Assumptions />
      <h2>Data</h2>
      <ul>
        <li>CMS Provider Data, Hospital General Information (xubh-q36u) and Timely and Effective Care (yv7e-xc69).</li>
        <li>Addresses located with the US Census Geocoder, or OpenStreetMap Nominatim where Census found no match.</li>
        <li>Roads and drive times: OpenStreetMap contributors, routed with OSRM ahead of time.</li>
        <li>Related research: Omega (2026), doi 10.1016/j.omega.2026.103578.</li>
      </ul>
    </div>
  );
}
