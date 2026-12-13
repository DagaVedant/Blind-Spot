import { copyFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

for (const file of readdirSync("frontend/out", { recursive: true }).map((f) => join("frontend/out", f))) {
  const parts = relative("frontend/out", file).split(sep);
  const i = parts.findIndex((p) => p.startsWith("__next."));
  if (i < 0 || i === parts.length - 1 || !statSync(file).isFile()) continue;
  copyFileSync(file, join("frontend/out", ...parts.slice(0, i), parts.slice(i).join(".")));
}
