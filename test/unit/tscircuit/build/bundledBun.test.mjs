import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const bundledBun = await import("../../../../src/tscircuit/build/bundledBun.ts");

test("missing bundled bun is an actionable error and a dropped executable bit is repaired", async () => {
  assert.equal(bundledBun.supportedExtensionHost("linux", "ia32"), false);
  assert.equal(bundledBun.supportedExtensionHost("linux", "x64"), true);
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-bun-"));
  const missing = bundledBun.resolveBundledBun(root);
  assert.ok("message" in missing);
  assert.match(missing.message, /resources\/bun\/bun/);
  const binary = path.join(root, "resources", "bun", "bun");
  await mkdir(path.dirname(binary), { recursive: true });
  await writeFile(binary, "#!/bin/sh\nexit 0\n");
  await chmod(binary, 0o644);
  const repaired = bundledBun.resolveBundledBun(root);
  assert.equal(repaired.path, binary);
});

test("a Bun binary packaged for another host is rejected", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-target-"));
  const bin = path.join(root, "resources", "bun");
  await mkdir(bin, { recursive: true });
  await writeFile(path.join(bin, bundledBun.bundledBunFileName()), "binary");
  await writeFile(path.join(bin, "runtime.json"), JSON.stringify({ vscodeTarget: "unsupported-test-target" }));
  const result = bundledBun.resolveBundledBun(root);
  assert.ok("message" in result);
  assert.match(result.message, /matching platform VSIX/);
});
