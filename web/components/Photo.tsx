
"use client";

import { useState } from "react";

export function Photo({ h }: { h: { lat: number; lon: number; name: string } }) {
  const z = 18;
  const world = 2 ** z;
  const x = ((h.lon + 180) / 360) * world;
  const y = ((1 - Math.asinh(Math.tan((h.lat * Math.PI) / 180)) / Math.PI) / 2) * world;
  const [ok, setOk] = useState(0);
  const [bad, setBad] = useState(0);
  const failed = ok === 0 && bad === 9;
  const waiting = ok === 0 && !failed;
  return (
    <>
      <div
        className={failed ? "photo is-empty" : "photo"}
        role="img"
        aria-label={failed ? "Aerial photo did not load" : `Aerial view of ${h.name}`}
        aria-busy={waiting || undefined}
      >
        {waiting && <i className="spinner" aria-hidden="true" />}
        {!failed &&
          [-1, 0, 1].flatMap((dy) =>
            [-1, 0, 1].map((dx) => {
              const tx = Math.floor(x) + dx;
              const ty = Math.floor(y) + dy;
              return (
                <img
                  key={`${tx},${ty}`}
                  alt=""
                  src={`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`}
                  style={{ left: `calc(50% + ${(tx - x) * 256}px)`, top: `calc(50% + ${(ty - y) * 256}px)` }}
                  onLoad={() => setOk((n) => n + 1)}
                  onError={() => setBad((n) => n + 1)}
                />
              );
            }),
          )}
      </div>
      {!failed && <figcaption>Aerial view &copy; Esri, Maxar</figcaption>}
    </>
  );
}
