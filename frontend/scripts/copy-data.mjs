import { cpSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dest = join(root, "frontend", "public", "data");
rmSync(dest, { recursive: true, force: true });
mkdirSync(join(root, "frontend", "public"), { recursive: true });
cpSync(join(root, "data", "site"), dest, { recursive: true });
