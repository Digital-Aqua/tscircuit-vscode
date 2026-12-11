/**
 * Puts the Bun executable for one VSIX target into `resources/bun/`, where the
 * extension finds it at runtime (src/build/bundledBun.ts), along with:
 *   BUN-LICENSE.txt  license and source notice
 *   runtime.json     which target and package the binary came from
 */
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fetchBunFromNpm } from "./npmRegistry.mjs";
import { BUN_VERSION, VSIX_TARGETS, hostVsixTarget } from "./targets.mjs";
import { assertBinaryMatchesTarget } from "./verify.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STAGED_BUN_DIRECTORY = path.join(root, "resources", "bun");

/** The target named by `--target <name>` in `argv`, or the machine's own target. */
export function requestedTarget(argv = process.argv.slice(2)) {
  const flag = argv.indexOf("--target");
  if (flag === -1) {
    return hostVsixTarget();
  }
  const target = argv[flag + 1];
  if (!target) {
    throw new Error("--target requires a VS Code platform target.");
  }
  return target;
}

/** Stage Bun for `target` into resources/bun/, replacing whatever was staged before. */
export async function stageBun(target) {
  const spec = VSIX_TARGETS[target];
  if (!spec) {
    throw new Error(
      `Unsupported VSIX target "${target}". Supported: ${Object.keys(VSIX_TARGETS).join(", ")}. ` +
        "linux-armhf, web, Android, FreeBSD, and non-x64/arm64 hosts are rejected.",
    );
  }

  const { binary, integrity, source } =
    target === hostVsixTarget() ? await obtainFromInstalledPackage(target, spec) : await fetchBunFromNpm(target, spec);
  assertBinaryMatchesTarget(binary, spec, target);

  const executablePath = writeStagedFiles(binary, target, spec, integrity, source);
  console.log(`Staged ${spec.executable} for ${target} from ${spec.npm}@${BUN_VERSION} (${integrity}).`);

  if (target === hostVsixTarget()) {
    checkRunnable(executablePath);
  }
}

/**
 * For the machine's own target, npm already installed the official binary
 * (the `bun` devDependency). Trust it if package-lock.json pins its integrity;
 * otherwise compare it byte-for-byte with the registry's copy.
 */
async function obtainFromInstalledPackage(target, spec) {
  const wrapper = JSON.parse(readFileSync(path.join(root, "node_modules", "bun", "package.json"), "utf8"));
  if (wrapper.version !== BUN_VERSION) {
    throw new Error(`Expected bun npm package ${BUN_VERSION}, got ${wrapper.version}.`);
  }
  const binary = readFileSync(path.join(root, "node_modules", "bun", "bin", "bun.exe"));

  const lock = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));
  const lockedIntegrity = lock.packages?.[`node_modules/${spec.npm}`]?.integrity;
  if (lockedIntegrity) {
    return {
      binary,
      integrity: lockedIntegrity,
      source: "installed official bun npm package (verified by npm against package-lock.json)",
    };
  }

  // Some npm installations omit integrity from their lockfile.
  const official = await fetchBunFromNpm(target, spec);
  if (!binary.equals(official.binary)) {
    throw new Error(`Installed Bun differs from ${spec.npm}@${BUN_VERSION}.`);
  }
  return {
    binary,
    integrity: official.integrity,
    source: `installed official bun npm package, compared with ${official.source}`,
  };
}

function writeStagedFiles(binary, target, spec, integrity, source) {
  mkdirSync(STAGED_BUN_DIRECTORY, { recursive: true });
  for (const stale of ["bun", "bun.exe"]) {
    rmSync(path.join(STAGED_BUN_DIRECTORY, stale), { force: true });
  }

  const executablePath = path.join(STAGED_BUN_DIRECTORY, spec.executable);
  writeFileSync(executablePath, binary);
  if (spec.executable === "bun") {
    chmodSync(executablePath, 0o755);
  }

  const licenseNotice = [
    `Bun ${BUN_VERSION}`,
    `npm package: ${spec.npm}@${BUN_VERSION}`,
    `source: ${source}`,
    `integrity: ${integrity}`,
    "Bun is MIT-licensed and includes statically linked LGPL-licensed JavaScriptCore and other third-party components.",
    `See the Bun ${BUN_VERSION} license and relinking information:`,
    `https://github.com/oven-sh/bun/blob/bun-v${BUN_VERSION}/LICENSE.md`,
    "Bun source: https://github.com/oven-sh/bun",
  ].join("\n");
  writeFileSync(path.join(STAGED_BUN_DIRECTORY, "BUN-LICENSE.txt"), licenseNotice);

  const metadata = {
    bunVersion: BUN_VERSION,
    vscodeTarget: target,
    executable: spec.executable,
    npmPackage: `${spec.npm}@${BUN_VERSION}`,
    integrity,
  };
  writeFileSync(path.join(STAGED_BUN_DIRECTORY, "runtime.json"), JSON.stringify(metadata, null, 2) + "\n");

  return executablePath;
}

function checkRunnable(executablePath) {
  const version = spawnSync(executablePath, ["--version"], { shell: false, encoding: "utf8" });
  if (version.status !== 0 || !version.stdout.includes(BUN_VERSION)) {
    throw new Error(`Staged Bun did not report ${BUN_VERSION}: ${version.stdout || version.stderr}`);
  }
  console.log(`Host Bun check: ${version.stdout.trim()}`);
}
