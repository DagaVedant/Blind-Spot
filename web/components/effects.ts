/** What each sandbox event looks like inside its circle, painted on the ambulance canvas. */
import type { Zone } from "../lib/events.ts";

const svg = (body: string) =>
  Object.assign(new Image(), {
    src: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="-20 -20 40 40">${body}</svg>`)}`,
  });
const puff = (rgb: string) =>
  svg(`<defs><radialGradient id="p"><stop offset="0" stop-color="rgb(${rgb})" stop-opacity=".95"/><stop offset="1" stop-color="rgb(${rgb})" stop-opacity="0"/></radialGradient></defs><circle r="20" fill="url(#p)"/>`);
const round = (n: number, draw: (turn: number) => string) => Array.from({ length: n }, (_, i) => draw((360 / n) * i)).join("");

let art: Record<string, HTMLImageElement> | undefined;
const sprites = () =>
  (art ??= {
    // influenza as microscope renderings show it: a shaded envelope bristling with two kinds of surface protein
    flu: svg(
      `<defs><radialGradient id="g" cx="35%" cy="35%" r="70%"><stop offset="0" stop-color="#f4b6d8"/><stop offset=".6" stop-color="#b0478a"/><stop offset="1" stop-color="#5a1646"/></radialGradient></defs>` +
        round(28, (a) => `<g transform="rotate(${a})"><path d="M0-12v-5" stroke="#7d2a62" stroke-width=".9"/><ellipse cy="-17.4" rx="1.3" ry="1.9" fill="#c05c9c"/></g>`) +
        round(14, (a) => `<circle transform="rotate(${a + 9})" cy="-14.5" r="1.3" fill="#e59ac6"/>`) +
        `<circle r="12.5" fill="url(#g)"/>` +
        round(9, (a) => `<circle transform="rotate(${a})" cy="-6" r="1.5" fill="#7d2a62" opacity=".55"/>`),
    ),
    flake: svg(
      `<g stroke="#fff" stroke-width="2" stroke-linecap="round">` +
        round(6, (a) => `<path transform="rotate(${a})" d="M0 0v-17M0-7l-4-4M0-7l4-4M0-12l-3-3M0-12l3-3"/>`) +
        `</g>`,
    ),
    glint: svg(`<path d="M0-18 3-3 18 0 3 3 0 18-3 3-18 0-3-3z" fill="#e8fbff" stroke="#2b93a8"/>`),
    // soft puffs that build the hurricane and tornado clouds
    cloud: puff("255,255,255"),
    dust: puff("82,74,66"),
    barrier: svg(
      `<path d="M-13 6v10M13 6v10" stroke="#1d1d1f" stroke-width="4" stroke-linecap="round"/><rect x="-19" y="-8" width="38" height="14" rx="1.5" fill="#fff" stroke="#1d1d1f" stroke-width="2"/><path d="M-15-7h8l-8 12zM-3-7h8l-9 12h-8zM11-7h7l-9 12h-8z" fill="#e0201a"/><circle cx="-13" cy="-12" r="3.5" fill="#f59a00"/><circle cx="13" cy="-12" r="3.5" fill="#f59a00"/>`,
    ),
    car: svg(`<path d="M-15 4v-6l5-7h18l5 7h3v6z" fill="#d9730d" stroke="#fff" stroke-width="1.5"/><circle cx="-8" cy="5" r="4" fill="#1d1d1f"/><circle cx="9" cy="5" r="4" fill="#1d1d1f"/>`),
  });

/** a steady pseudo-random number for particle i, so paths need no stored state */
const noise = (i: number, k: number) => {
  const n = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

export function paintEvents(
  pen: CanvasRenderingContext2D,
  zones: Zone[],
  t: number,
  /** center, radius or half width, and half height for rectangles, in pixels */
  place: (z: Zone) => { x: number; y: number; r: number; h?: number },
  /** the drawn roads in screen pixels, for the events that sit on them */
  roads: { x: number; y: number }[][] = [],
) {
  const img = sprites();
  const put = (what: HTMLImageElement, [x, y]: readonly [number, number], size: number, turn = 0) => {
    pen.save();
    pen.translate(x, y);
    pen.rotate(turn);
    pen.drawImage(what, -size / 2, -size / 2, size, size);
    pen.restore();
  };
  /** bands of cloud wound counterclockwise around a clear eye */
  function hurricane(x: number, y: number, r: number, turn: number) {
    for (let arm = 0; arm < 4; arm++)
      for (let i = 0; i < 44; i++) {
        const out = i / 43;
        const a = (arm * Math.PI) / 2 + out * 3.6 - turn;
        const d = r * (0.2 + out * 0.95) + (noise(arm * 31 + i, 2) - 0.5) * r * 0.1;
        pen.globalAlpha = 0.8 - out * 0.55;
        put(img.cloud, [x + Math.cos(a) * d, y + Math.sin(a) * d], r * (0.24 - out * 0.13), a);
      }
    pen.globalAlpha = 1;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 6.283 - turn * 1.6;
      put(img.cloud, [x + Math.cos(a) * r * 0.22, y + Math.sin(a) * r * 0.22], r * 0.3);
    }
    pen.beginPath();
    pen.arc(x, y, r * 0.09, 0, 6.283);
    pen.fillStyle = "#2f3b52";
    pen.fill();
  }

  /** a funnel hanging from a storm cloud, whipping about, with debris at its foot */
  function tornado(x: number, y: number, h: number, t: number) {
    const sway = (up: number) => Math.sin(t * 2.4 - up * 3.5) * h * 0.13 * (1 - up);
    for (let i = 0; i <= 22; i++) {
      const up = i / 22;
      const wide = h * (0.07 + up * up * 0.55);
      pen.beginPath();
      pen.ellipse(x + sway(up), y + h * (0.4 - up * 0.85), wide, wide * 0.3 + 1.5, 0, 0, 6.283);
      pen.fillStyle = `rgba(78,70,63,${0.28 + up * 0.25})`;
      pen.fill();
      pen.beginPath();
      pen.ellipse(x + sway(up), y + h * (0.4 - up * 0.85), wide, wide * 0.3 + 1.5, 0, t * 9 + i, t * 9 + i + 2.2);
      pen.strokeStyle = "rgba(240,236,230,0.55)";
      pen.lineWidth = 1;
      pen.stroke();
    }
    for (let i = -3; i <= 3; i++) put(img.dust, [x + i * h * 0.17, y - h * 0.5 + (i % 2) * h * 0.05], h * 0.55);
    for (let i = 0; i < 18; i++) {
      const a = t * (4 + noise(i, 1) * 3) + noise(i, 2) * 6.283;
      const d = h * (0.12 + noise(i, 3) * 0.3);
      pen.fillStyle = "#3f372f";
      pen.fillRect(x + sway(0) + Math.cos(a) * d, y + h * 0.4 + Math.sin(a) * d * 0.3 - noise(i, 4) * h * 0.15, 2.5, 2.5);
    }
  }

  /** frosted glaze with cracks in it */
  function frost(x: number, y: number, w: number, h: number, seed: number) {
    const r = Math.min(w, h);
    pen.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      const a = noise(seed + i, 1) * 6.283;
      const d = Math.sqrt(noise(seed + i, 2)) * 0.7;
      const [cx, cy] = [x + Math.cos(a) * d * w, y + Math.sin(a) * d * h];
      pen.beginPath();
      pen.ellipse(cx, cy, r * 0.28, r * 0.13, noise(seed + i, 3) * 3, 0, 6.283);
      pen.fillStyle = "rgba(225,248,255,0.5)";
      pen.fill();
      pen.beginPath();
      for (let k = 0; k < 3; k++) {
        const way = k * 2.1 + i;
        pen.moveTo(cx, cy);
        pen.lineTo(cx + Math.cos(way) * r * 0.09, cy + Math.sin(way) * r * 0.09);
        pen.lineTo(cx + Math.cos(way + 0.5) * r * 0.19, cy + Math.sin(way + 0.5) * r * 0.19);
      }
      pen.strokeStyle = "#fff";
      pen.lineWidth = 1.2;
      pen.stroke();
    }
  }

  /** cars bumper to bumper on every road through the circle, lurching forward */
  function queue(inside: (p: { x: number; y: number }) => boolean, t: number) {
    const taken = new Set<string>();
    const lurch = (Math.floor(t * 0.7) + Math.min(1, ((t * 0.7) % 1) * 3)) * 6;
    let cars = 0;
    for (const road of roads) {
      let walked = -lurch % 17;
      for (let i = 1; i < road.length && cars < 160; i++) {
        const [a, b] = [road[i - 1], road[i]];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        for (let at = 17 - walked; at <= len; at += 17) {
          const p = { x: a.x + ((b.x - a.x) * at) / len, y: a.y + ((b.y - a.y) * at) / len };
          const cell = `${Math.round(p.x / 13)},${Math.round(p.y / 13)}`;
          if (!inside(p) || taken.has(cell)) continue;
          taken.add(cell);
          cars++;
          const way = Math.atan2(b.y - a.y, b.x - a.x);
          put(img.car, [p.x, p.y], 17, Math.abs(way) > 1.571 ? way - Math.PI : way);
        }
        walked = (walked + len) % 17;
      }
    }
  }

  /** striped barricades where each road enters the closed area, and one in the middle */
  function barriers(x: number, y: number, inside: (p: { x: number; y: number }) => boolean) {
    const spots = [{ x, y }];
    for (const road of roads)
      for (let i = 1; i < road.length && spots.length < 14; i++)
        if (inside(road[i]) !== inside(road[i - 1]) && spots.every((s) => Math.hypot(s.x - road[i].x, s.y - road[i].y) > 24))
          spots.push(road[i]);
    spots.forEach((s, i) => put(img.barrier, [s.x, s.y], i ? 28 : 40));
  }

  zones.forEach((z, zi) => {
    const { x, y, r, h } = place(z);
    if (r < 8) return;
    const tall = h ?? r;
    const fit = Math.min(r, tall);
    const inside = (p: { x: number; y: number }) =>
      h ? Math.abs(p.x - x) < r && Math.abs(p.y - y) < h : Math.hypot(p.x - x, p.y - y) < r;
    // nothing an event paints shows outside its own shape
    pen.save();
    pen.beginPath();
    if (h) pen.rect(x - r, y - h, r * 2, h * 2);
    else pen.arc(x, y, r, 0, 6.283);
    pen.clip();
    paint();
    pen.restore();

    function paint() {
    const many = Math.min(60, Math.max(4, Math.round(((r + tall) / 28) * (0.5 + z.power / 100))));
    // a spot inside the circle that wanders its own way
    const spot = (i: number, speed: number) => {
      const s = zi * 997 + i;
      const a = noise(s, 1) * 6.28 + Math.sin(t * speed * (0.3 + noise(s, 2)) + noise(s, 3) * 6) * 2.2;
      const d = Math.abs(Math.sin(noise(s, 4) * 3 + t * speed * (0.15 + noise(s, 5) * 0.3))) * r * 0.92;
      // a rectangle gets the whole box, not just the ellipse inside it
      if (h) return [x + Math.sin(a) * r * 0.92, y + Math.sin(a * 1.7 + noise(s, 6) * 6) * h * 0.92] as const;
      return [x + Math.cos(a) * d, y + Math.sin(a) * d] as const;
    };
    if (z.kind === "hurricane") return hurricane(x, y, fit * 0.85, t * (0.5 + z.power / 250));
    if (z.kind === "tornado") {
      for (let i = 0; i < 1 + Math.min(2, Math.floor(z.power / 150)); i++) {
        const [cx, cy] = i ? spot(i, 0.5) : [x + Math.sin(t * 0.4) * r * 0.3, y + Math.cos(t * 0.3) * tall * 0.2];
        tornado(cx, cy, Math.max(40, fit * (i ? 0.6 : 0.95)), t + i * 2);
      }
      return;
    }
    if (z.kind === "traffic") return queue(inside, t);
    if (z.kind === "closed") return barriers(x, y, inside);
    if (z.kind === "ice") frost(x, y, r, tall, zi);
    for (let i = 0; i < many; i++) {
      if (z.kind === "flu") put(img.flu, spot(i, 0.6), 16 + noise(i, 7) * 14, t * (noise(i, 8) - 0.5));
      else if (z.kind === "snow") {
        const across = noise(i, 1) * 2 - 1;
        const half = h ?? Math.sqrt(1 - across * across) * r;
        const fall = (noise(i, 2) + t * (0.08 + noise(i, 3) * 0.12)) % 1;
        put(img.flake, [x + across * r + Math.sin(t + i) * 6, y - half + fall * half * 2], 9 + noise(i, 4) * 10, t * 0.5 + i);
      } else if (z.kind === "ice") put(img.glint, spot(i, 0), 3 + Math.max(0, Math.sin(t * 2 + noise(i, 6) * 6)) ** 4 * 15);
    }
    }
  });
}
