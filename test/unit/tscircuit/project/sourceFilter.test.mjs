import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const sourceFilter = await import("../../../../src/tscircuit/project/sourceFilter.ts");

test("dist, node_modules, and git paths do not schedule rebuilds", () => {
  const root = path.resolve("/proj");
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, "index.tsx")), true);
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, "dist", "index", "circuit.json")), false);
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, "node_modules", "pkg", "index.js")), false);
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, ".tscircuit", "routing.json")), false);
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, ".git", "config")), false);
  assert.equal(sourceFilter.isRelevantSourcePath(root, path.join(root, "readme.md")), false);
});

