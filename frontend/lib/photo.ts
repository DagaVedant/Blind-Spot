const imagery =
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer";

export const aerial = (h: { lat: number; lon: number }) =>
  `${imagery}/export?` +
  `bbox=${h.lon - 0.0015},${h.lat - 0.00055},${h.lon + 0.0015},${h.lat + 0.00055}` +
  "&bboxSR=4326&imageSR=3857&size=400,200&format=jpg&f=image";

export const tile = (z: number, y: number, x: number) => `${imagery}/tile/${z}/${y}/${x}`;