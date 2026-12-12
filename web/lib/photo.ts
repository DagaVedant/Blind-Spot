/** A real aerial photo of the hospital's block, from the same map provider as the streets. */
export const aerial = (h: { lat: number; lon: number }) =>
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/export?" +
  `bbox=${h.lon - 0.0015},${h.lat - 0.00055},${h.lon + 0.0015},${h.lat + 0.00055}` +
  "&bboxSR=4326&imageSR=3857&size=400,200&format=jpg&f=image";
