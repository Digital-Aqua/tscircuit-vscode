import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const circuitArtifact = await import("../../../../src/tscircuit/build/circuitArtifact.ts");

test("circuit.json follows dist/<entry-without-tsx>/circuit.json", () => {
  assert.equal(circuitArtifact.circuitJsonOutputRelative("index.tsx"), path.join("index", "circuit.json"));
  assert.equal(
    circuitArtifact.circuitJsonOutputRelative("src/board.circuit.tsx"),
    path.join("src", "board", "circuit.json"),
  );
  const root = path.resolve("/tmp/example project");
  const absolute = circuitArtifact.circuitJsonAbsolute(root, path.join(root, "index.tsx"));
  assert.equal(absolute, path.join(root, "dist", "index", "circuit.json"));
  assert.equal(circuitArtifact.circuitJsonAbsolute(root, path.join("/elsewhere", "index.tsx")), undefined);
});

