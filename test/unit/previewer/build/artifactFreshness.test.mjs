import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const freshness = await import("../../../../src/previewer/build/artifactFreshness.ts");

test("pre-existing artifact is not treated as this run's output", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-stamp-"));
  const file = path.join(root, "artifact");
  await writeFile(file, "[]\n");
  const before = await freshness.readFileStamp(file);
  const startedAtMs = Date.now() + 10_000;
  assert.equal(freshness.artifactProducedByRun(before, before, startedAtMs), false);
  await writeFile(file, "[{\"type\":\"source_component\"}]\n");
  const after = await freshness.readFileStamp(file);
  assert.equal(freshness.artifactProducedByRun(before, after, Date.now()), true);
  assert.equal(freshness.artifactProducedByRun(undefined, undefined, Date.now()), false);
});

test("a new artifact is accepted only when its timestamp matches the run", () => {
  const stale = { mtimeMs: 1_000, ctimeMs: 1_000, size: 2, ino: 7 };
  const fresh = { mtimeMs: Date.now(), ctimeMs: Date.now(), size: 2, ino: 7 };
  assert.equal(freshness.artifactProducedByRun(undefined, stale, Date.now()), false);
  assert.equal(freshness.artifactProducedByRun(undefined, fresh, Date.now() - 500), true);
});

