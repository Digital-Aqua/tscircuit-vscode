import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const paths = await import("../../../../src/previewer/project/paths.ts");

test("package walk stays inside the workspace boundary", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-walk-"));
  const nested = path.join(root, "a", "b");
  await mkdir(nested, { recursive: true });
  await writeFile(path.join(root, "package.json"), "{}\n");
  assert.equal(await paths.findNearestDirectoryWithFile("package.json", nested, root), root);
  assert.equal(await paths.findNearestDirectoryWithFile("package.json", path.dirname(root), root), undefined);
  assert.equal(paths.resolveInside(root, "../outside.tsx"), undefined);
  assert.equal(paths.resolveInside(root, "index.tsx"), path.join(root, "index.tsx"));
});

