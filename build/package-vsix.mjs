/**
 * Builds the platform-specific .vsix: stages Bun for the target, then runs
 * `vsce package` (whose `vscode:prepublish` step bundles the sources into out/).
 *
 * Usage: node build/package-vsix.mjs [--target <vsce target>]
 * Defaults to the machine's own target.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { requestedTarget, stageBun } from "./bun-runtime/stage.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = requestedTarget();

await stageBun(target);

const vsce = path.join(root, "node_modules", "@vscode", "vsce", "vsce");
const result = spawnSync(
  process.execPath,
  [vsce, "package", "--target", target, "--no-dependencies", "--allow-missing-repository", "--allow-unused-files-pattern"],
  { cwd: root, stdio: "inherit", shell: false },
);
process.exit(result.status ?? 1);
