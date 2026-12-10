import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const runtime = await import("../../src/runtime.ts");

test("circuit.json follows dist/<entry-without-tsx>/circuit.json", () => {
  assert.equal(runtime.circuitJsonOutputRelative("index.tsx"), path.join("index", "circuit.json"));
  assert.equal(
    runtime.circuitJsonOutputRelative("src/board.circuit.tsx"),
    path.join("src", "board", "circuit.json"),
  );
  const root = path.resolve("/tmp/example project");
  const absolute = runtime.circuitJsonAbsolute(root, path.join(root, "index.tsx"));
  assert.equal(absolute, path.join(root, "dist", "index", "circuit.json"));
  assert.equal(runtime.circuitJsonAbsolute(root, path.join("/elsewhere", "index.tsx")), undefined);
});

test("pre-existing circuit.json is not treated as this run's output", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-stamp-"));
  const file = path.join(root, "circuit.json");
  await writeFile(file, "[]\n");
  const before = await runtime.readFileStamp(file);
  const startedAtMs = Date.now() + 10_000;
  assert.equal(runtime.artifactProducedByRun(before, before, startedAtMs), false);
  await writeFile(file, "[{\"type\":\"source_component\"}]\n");
  const after = await runtime.readFileStamp(file);
  assert.equal(runtime.artifactProducedByRun(before, after, Date.now()), true);
  assert.equal(runtime.artifactProducedByRun(undefined, undefined, Date.now()), false);
});

test("a new circuit.json is accepted only when its timestamp matches the run", () => {
  const stale = { mtimeMs: 1_000, ctimeMs: 1_000, size: 2, ino: 7 };
  const fresh = { mtimeMs: Date.now(), ctimeMs: Date.now(), size: 2, ino: 7 };
  assert.equal(runtime.artifactProducedByRun(undefined, stale, Date.now()), false);
  assert.equal(runtime.artifactProducedByRun(undefined, fresh, Date.now() - 500), true);
});

test("dist, node_modules, and git paths do not schedule rebuilds", () => {
  const root = path.resolve("/proj");
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, "index.tsx")), true);
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, "dist", "index", "circuit.json")), false);
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, "node_modules", "pkg", "index.js")), false);
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, ".tscircuit", "routing.json")), false);
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, ".git", "config")), false);
  assert.equal(runtime.isRelevantSourcePath(root, path.join(root, "readme.md")), false);
});

test("package walk stays inside the workspace boundary", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-walk-"));
  const nested = path.join(root, "a", "b");
  await mkdir(nested, { recursive: true });
  await writeFile(path.join(root, "package.json"), "{}\n");
  assert.equal(await runtime.findNearestPackageDir(nested, root), root);
  assert.equal(await runtime.findNearestPackageDir(path.dirname(root), root), undefined);
  assert.equal(runtime.resolveInside(root, "../outside.tsx"), undefined);
  assert.equal(runtime.resolveInside(root, "index.tsx"), path.join(root, "index.tsx"));
});

test("symlinked tscircuit installs resolve to the real cli.mjs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-cli-"));
  const realPkg = path.join(root, "store", "tscircuit");
  await mkdir(path.join(root, "node_modules"), { recursive: true });
  await mkdir(realPkg, { recursive: true });
  await writeFile(path.join(root, "package.json"), JSON.stringify({ name: "board" }));
  await writeFile(path.join(realPkg, "package.json"), JSON.stringify({ name: "tscircuit" }));
  await writeFile(path.join(realPkg, "cli.mjs"), "export {}\n");
  await symlink(realPkg, path.join(root, "node_modules", "tscircuit"));
  assert.equal(runtime.resolveInstalledTscircuitCli(root), path.join(realPkg, "cli.mjs"));
});

test("missing bundled bun is an actionable error and a dropped executable bit is repaired", async () => {
  assert.equal(runtime.supportedExtensionHost("linux", "ia32"), false);
  assert.equal(runtime.supportedExtensionHost("linux", "x64"), true);
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-bun-"));
  const missing = runtime.resolveBundledBun(root);
  assert.ok("message" in missing);
  assert.match(missing.message, /bin\/bun/);
  const binary = path.join(root, "bin", "bun");
  await mkdir(path.dirname(binary), { recursive: true });
  await writeFile(binary, "#!/bin/sh\nexit 0\n");
  await chmod(binary, 0o644);
  const repaired = runtime.resolveBundledBun(root);
  assert.equal(repaired.path, binary);
});

test("a Bun binary packaged for another host is rejected", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-target-"));
  const bin = path.join(root, "bin");
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(bin, runtime.bundledBunRelativeName()), "binary");
  await writeFile(path.join(bin, "runtime.json"), JSON.stringify({ vscodeTarget: "unsupported-test-target" }));
  const result = runtime.resolveBundledBun(root);
  assert.ok("message" in result);
  assert.match(result.message, /matching platform VSIX/);
});
