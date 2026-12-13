export const DEFAULTS = { line: 20, flu: 0, snow: 0 };
type Pin = { from: string; to: string; patients: number };

export function parseNum(raw: string | null, fallback: number, min: number, max: number) {
  const n = raw === null || raw.trim() === "" ? NaN : Number(raw);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export const parseOff = (raw: string | null, known: Set<string>) =>
  [...new Set((raw ?? "").split(",").filter((id) => known.has(id)))];

export function parsePlan(raw: string | null, off: string[], known: Set<string>): Pin[] {
  const seen = new Set<string>();
  return (raw ?? "").split(",").flatMap((part) => {
    const [from, to, n] = part.split(":");
    const patients = Number(n);
    if (!off.includes(from) || !known.has(to) || off.includes(to) || !(patients > 0)) return [];
    if (seen.has(from + ":" + to)) return [];
    seen.add(from + ":" + to);
    return [{ from, to, patients }];
  });
}

export const planValue = (rows: Pin[]) =>
  rows
    .map((p) => ({ ...p, patients: +p.patients.toFixed(6) }))
    .filter((p) => p.patients > 0)
    .map((p) => `${p.from}:${p.to}:${p.patients}`)
    .join(",");

export const validJams = (jams: string[], highways: Record<string, unknown>) =>
  Object.keys(highways).length ? jams.filter((j) => Object.prototype.hasOwnProperty.call(highways, j)) : jams;

type Patch = { off?: string[]; line?: number; flu?: number; snow?: number; sel?: string | null };

export function buildQuery(search: string, patch: Patch, known: Set<string>) {
  const q = new URLSearchParams(search);
  const next = {
    off: parseOff(q.get("off"), known),
    line: parseNum(q.get("line"), DEFAULTS.line, 10, 35),
    flu: parseNum(q.get("flu"), DEFAULTS.flu, 0, 40),
    snow: parseNum(q.get("snow"), DEFAULTS.snow, 0, 80),
    sel: known.has(q.get("sel") ?? "") ? q.get("sel") : null,
    ...patch,
  };
  const put = (key: string, value: string) => (value ? q.set(key, value) : q.delete(key));
  next.off = [...new Set(next.off)];
  put("off", next.off.join(","));
  for (const key of ["line", "flu", "snow"] as const) put(key, next[key] === DEFAULTS[key] ? "" : String(next[key]));
  put("sel", next.sel ?? "");
  if (patch.off) {
    const rows = (q.get("plan") ?? "").split(",").filter((part) => {
      const [from, to] = part.split(":");
      return next.off.includes(from) && !next.off.includes(to);
    });
    put("plan", rows.join(","));
  }
  const s = q.toString().replaceAll("%2C", ",").replaceAll("%3A", ":");
  return s ? `?${s}` : "";
}
