import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BUN_VERSION, VSIX_TARGETS, hostVsixTarget } from "./bun-targets.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stageOnly = process.argv.includes("--stage-only");
const targets = requestedTargets();

for (const target of targets) {
  const spec = VSIX_TARGETS[target];
  if (!spec) {
    throw new Error(
      `Unsupported VSIX target "${target}". Supported: ${Object.keys(VSIX_TARGETS).join(", ")}. ` +
        "linux-armhf, web, Android, FreeBSD, and non-x64/arm64 hosts are rejected.",
    );
  }
  await stageRuntime(target, spec);
}

if (stageOnly) {
  console.log("Staged Bun runtime only (--stage-only).");
  process.exit(0);
}

if (targets.length !== 1) {
  throw new Error("Packaging multiple VSIX targets in one vsce invocation is not supported. Pass one --target.");
}

const vsce = path.join(root, "node_modules", "@vscode", "vsce", "vsce");
const result = spawnSync(
  process.execPath,
  [vsce, "package", "--target", targets[0], "--no-dependencies", "--allow-missing-repository", "--allow-unused-files-pattern"],
  { cwd: root, stdio: "inherit", shell: false },
);
process.exit(result.status ?? 1);

function requestedTargets() {
  const out = [];
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--target") {
      const value = args[i + 1];
      if (!value) {
        throw new Error("--target requires a VS Code platform target.");
      }
      out.push(value);
      i += 1;
    }
  }
  return out.length > 0 ? out : [hostVsixTarget()];
}

async function stageRuntime(target, spec) {
  let binary;
  let integrity;
  let source;
  if (target === hostVsixTarget()) {
    // The official bun npm package installs the host executable during npm ci.
    const wrapper = JSON.parse(readFileSync(path.join(root, "node_modules", "bun", "package.json"), "utf8"));
    if (wrapper.version !== BUN_VERSION) throw new Error(`Expected bun npm package ${BUN_VERSION}, got ${wrapper.version}.`);
    const installed = path.join(root, "node_modules", "bun", "bin", "bun.exe");
    binary = readFileSync(installed);
    const lock = JSON.parse(readFileSync(path.join(root, "package-lock.json"), "utf8"));
    integrity = lock.packages?.[`node_modules/${spec.npm}`]?.integrity;
    if (integrity) {
      source = "installed official bun npm package (verified by npm against package-lock.json)";
    } else {
      // Some npm installations omit integrity from their lockfile. Compare
      // the installed executable with the verified official npm tarball.
      const official = await fetchTargetBinary(target, spec);
      if (!binary.equals(official.binary)) throw new Error(`Installed Bun differs from ${spec.npm}@${BUN_VERSION}.`);
      integrity = official.integrity;
      source = `installed official bun npm package, compared with ${official.source}`;
    }
  } else {
    // npm installs only the build host's optional dependency; fetch the
    // official target-specific npm tarball when cross-packaging.
    ({ binary, integrity, source } = await fetchTargetBinary(target, spec));
  }
  assertBinary(binary, spec, target);

  const binDir = path.join(root, "bin");
  mkdirSync(binDir, { recursive: true });
  for (const stale of ["bun", "bun.exe"]) {
    rmSync(path.join(binDir, stale), { force: true });
  }
  const dest = path.join(binDir, spec.executable);
  writeFileSync(dest, binary);
  if (spec.executable === "bun") {
    chmodSync(dest, 0o755);
  }

  const license = [
    `Bun ${BUN_VERSION}`,
    `npm package: ${spec.npm}@${BUN_VERSION}`,
    `source: ${source}`,
    `integrity: ${integrity}`,
    "Bun is MIT-licensed and includes statically linked LGPL-licensed JavaScriptCore and other third-party components.",
    `See the Bun ${BUN_VERSION} license and relinking information:`,
    `https://github.com/oven-sh/bun/blob/bun-v${BUN_VERSION}/LICENSE.md`,
    "Bun source: https://github.com/oven-sh/bun",
  ].join("\n");
  writeFileSync(path.join(binDir, "BUN-LICENSE.txt"), license);
  writeFileSync(
    path.join(binDir, "runtime.json"),
    JSON.stringify(
      {
        bunVersion: BUN_VERSION,
        vscodeTarget: target,
        executable: spec.executable,
        npmPackage: `${spec.npm}@${BUN_VERSION}`,
        integrity,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Staged ${spec.executable} for ${target} from ${spec.npm}@${BUN_VERSION} (${integrity}).`);

  if (target === hostVsixTarget()) {
    const version = spawnSync(dest, ["--version"], { shell: false, encoding: "utf8" });
    if (version.status !== 0 || !version.stdout.includes(BUN_VERSION)) {
      throw new Error(`Staged Bun did not report ${BUN_VERSION}: ${version.stdout || version.stderr}`);
    }
    console.log(`Host Bun check: ${version.stdout.trim()}`);
  }
}

async function fetchTargetBinary(target, spec) {
  const meta = await fetchJson(`https://registry.npmjs.org/${spec.npm}/${BUN_VERSION}`);
  const dist = meta.dist;
  if (!dist?.tarball || !dist?.integrity) throw new Error(`${spec.npm}@${BUN_VERSION} has no tarball or integrity.`);
  const response = await fetch(dist.tarball);
  if (!response.ok) throw new Error(`${response.status} fetching ${dist.tarball}`);
  const tarball = Buffer.from(await response.arrayBuffer());
  verifyIntegrity(tarball, dist.integrity, `${spec.npm}@${BUN_VERSION}`);
  const archive = path.join(tmpdir(), `bun-${target}-${BUN_VERSION}.tgz`);
  try {
    writeFileSync(archive, tarball);
    const member = spec.executable === "bun.exe" ? "package/bin/bun.exe" : "package/bin/bun";
    const extracted = spawnSync("tar", ["-xOf", archive, member], { shell: false, maxBuffer: 128 * 1024 * 1024 });
    if (extracted.status !== 0) throw new Error(`Failed to extract ${member}: ${extracted.stderr?.toString() ?? ""}`);
    return { binary: extracted.stdout, integrity: dist.integrity, source: dist.tarball };
  } finally {
    rmSync(archive, { force: true });
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} fetching ${url}`);
  }
  return response.json();
}

function verifyIntegrity(buffer, integrity, label) {
  const match = /^([a-z0-9]+)-([A-Za-z0-9+/=]+)$/.exec(integrity);
  if (!match) {
    throw new Error(`Unrecognized integrity for ${label}: ${integrity}`);
  }
  const actual = createHash(match[1]).update(buffer).digest("base64");
  if (actual !== match[2]) {
    throw new Error(`Checksum mismatch for ${label}. Expected ${integrity}, computed ${match[1]}-${actual}.`);
  }
}

function assertBinary(buffer, spec, target) {
  if (buffer.length < 64) {
    throw new Error(`Extracted Bun binary for ${target} is too small.`);
  }
  if (spec.executable === "bun.exe") {
    if (buffer[0] !== 0x4d || buffer[1] !== 0x5a) {
      throw new Error(`Expected a Windows executable for ${target}.`);
    }
    return;
  }
  if (spec.os === "darwin") {
    const magic = buffer.readUInt32BE(0);
    if (![0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xcafebabf].includes(magic)) {
      throw new Error(`Expected a Mach-O executable for ${target}.`);
    }
    return;
  }
  if (buffer[0] !== 0x7f || buffer.toString("ascii", 1, 4) !== "ELF") {
    throw new Error(`Expected an ELF executable for ${target}.`);
  }
  const machine = buffer.readUInt16LE(18);
  const expected = spec.arch === "arm64" ? 0xb7 : 0x3e;
  if (machine !== expected) {
    throw new Error(`ELF machine 0x${machine.toString(16)} does not match ${spec.arch} for ${target}.`);
  }
  const header = buffer.subarray(0, 4096).toString("latin1");
  const musl = header.includes("ld-musl");
  const glibc = header.includes("ld-linux");
  if (spec.libc === "musl" && !musl) {
    throw new Error(`Expected a musl Bun binary for ${target}.`);
  }
  if (spec.libc === "glibc" && (!glibc || musl)) {
    throw new Error(`Expected a glibc Bun binary for ${target}.`);
  }
}
