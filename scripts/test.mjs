import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const testDir = path.join(root, "test");

function collect(dir, acc) {
  if (!existsSync(dir)) {
    return acc;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
      if (entry.isDirectory() && entry.name !== "node_modules" && !entry.name.startsWith(".")) {
      collect(full, acc);
    } else if (/\.test\.(ts|tsx|mjs|cjs|js)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

const files = collect(testDir, []);
if (files.length === 0) {
  console.log("test: no *.test.ts, *.test.tsx, or *.test.mjs files under test/.");
  process.exit(0);
}

const result = spawnSync(process.execPath, ["--test", ...files], {
  cwd: root,
  stdio: "inherit",
  shell: false,
});
process.exit(result.status ?? 1);
