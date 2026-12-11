import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

const tscircuitCli = await import("../../../../src/tscircuit/project/tscircuitCli.ts");

test("symlinked tscircuit installs resolve to the real cli.mjs", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-cli-"));
  const realPkg = path.join(root, "store", "tscircuit");
  await mkdir(path.join(root, "node_modules"), { recursive: true });
  await mkdir(realPkg, { recursive: true });
  await writeFile(path.join(root, "package.json"), JSON.stringify({ name: "board" }));
  await writeFile(path.join(realPkg, "package.json"), JSON.stringify({ name: "tscircuit" }));
  await writeFile(path.join(realPkg, "cli.mjs"), "export {}\n");
  await symlink(realPkg, path.join(root, "node_modules", "tscircuit"));
  assert.equal(tscircuitCli.resolveInstalledTscircuitCli(root), path.join(realPkg, "cli.mjs"));
});

