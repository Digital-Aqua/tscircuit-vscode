import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function hasSources(dir) {
  if (!existsSync(dir)) {
    return false;
  }
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
        return true;
      }
    }
  }
  return false;
}

if (!hasSources(path.join(root, "src")) && !hasSources(path.join(root, "test"))) {
  console.log("typecheck: no TypeScript sources under src/ or test/.");
  process.exit(0);
}

const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
const result = spawnSync(process.execPath, [tsc, "-p", path.join(root, "tsconfig.json"), "--noEmit", "--pretty", "false"], {
  cwd: root,
  stdio: "inherit",
  shell: false,
});
process.exit(result.status ?? 1);
