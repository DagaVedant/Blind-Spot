/**
 * Aerial view built from map tiles: they are served from a cache, so they show far faster
 * than a picture rendered on request.
 */
export function Photo({ h }: { h: { lat: number; lon: number; name: string } }) {
  const z = 18;
  const world = 2 ** z;
  const x = ((h.lon + 180) / 360) * world;
  const y = ((1 - Math.asinh(Math.tan((h.lat * Math.PI) / 180)) / Math.PI) / 2) * world;
  return (
    <div className="photo" role="img" aria-label={`Aerial view of ${h.name}`}>
      {[-1, 0, 1].flatMap((dy) =>
        [-1, 0, 1].map((dx) => {
          const tx = Math.floor(x) + dx;
          const ty = Math.floor(y) + dy;
          return (
            <img
              key={`${tx},${ty}`}
              alt=""
              src={`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`}
              style={{ left: `calc(50% + ${(tx - x) * 256}px)`, top: `calc(50% + ${(ty - y) * 256}px)` }}
            />
          );
        }),
      )}
    </div>
  );
}
