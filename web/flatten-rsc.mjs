// Next 16 on Windows exports prefetch files as folders (__next.a/__PAGE__.txt) but
// requests them flat (__next.a.__PAGE__.txt). Add the flat copies. No-op elsewhere.
import { copyFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

for (const file of readdirSync("out", { recursive: true }).map((f) => join("out", f))) {
  const parts = relative("out", file).split(sep);
  const i = parts.findIndex((p) => p.startsWith("__next."));
  if (i < 0 || i === parts.length - 1 || !statSync(file).isFile()) continue;
  copyFileSync(file, join("out", ...parts.slice(0, i), parts.slice(i).join(".")));
}
