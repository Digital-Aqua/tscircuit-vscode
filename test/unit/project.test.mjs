import "../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Uri, mockState, resetMock } from "../helpers/vscode-mock.mjs";

const projectModule = await import("../../src/project.ts");

async function projectWithCli(prefix) {
  const root = await mkdtemp(path.join(tmpdir(), prefix));
  await mkdir(path.join(root, "node_modules", "tscircuit"), { recursive: true });
  await writeFile(path.join(root, "package.json"), JSON.stringify({ name: "board" }));
  await writeFile(path.join(root, "node_modules", "tscircuit", "package.json"), "{\"name\":\"tscircuit\"}\n");
  await writeFile(path.join(root, "node_modules", "tscircuit", "cli.mjs"), "export {}\n");
  return root;
}

test("resolveProject walks to package.json and defaults to index.tsx", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-proj-");
  const nested = path.join(root, "boards");
  await mkdir(nested);
  await writeFile(path.join(root, "index.tsx"), "export default () => <board />;\n");
  await writeFile(path.join(nested, "note.ts"), "export const note = 1;\n");
  mockState.workspaceFolders = [Uri.file(root)];

  const resolved = await projectModule.resolveProject(Uri.file(path.join(nested, "note.ts")));
  assert.equal(resolved.root.fsPath, path.resolve(root));
  assert.equal(resolved.entrypoint.fsPath, path.join(root, "index.tsx"));
  assert.equal(resolved.cliPath, path.join(root, "node_modules", "tscircuit", "cli.mjs"));
});

test("mainEntrypoint wins over index.tsx", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-cfg-");
  await mkdir(path.join(root, "src"));
  await writeFile(path.join(root, "index.tsx"), "export default () => null;\n");
  await writeFile(path.join(root, "src", "board.tsx"), "export default () => <board />;\n");
  await writeFile(
    path.join(root, "tscircuit.config.json"),
    JSON.stringify({ mainEntrypoint: "src/board.tsx" }),
  );
  mockState.workspaceFolders = [Uri.file(root)];

  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "package.json")));
  assert.equal(resolved.entrypoint.fsPath, path.join(root, "src", "board.tsx"));
});

test("an explicit tsx argument is the entrypoint", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-explicit-");
  await writeFile(path.join(root, "index.tsx"), "export default () => null;\n");
  await writeFile(path.join(root, "other.tsx"), "export default () => <board />;\n");
  mockState.workspaceFolders = [Uri.file(root)];

  const explicit = Uri.file(path.join(root, "other.tsx"));
  const resolved = await projectModule.resolveProject(explicit, true);
  assert.equal(resolved.entrypoint.fsPath, explicit.fsPath);
});

test("an active imported tsx file uses the project entrypoint", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-import-");
  await mkdir(path.join(root, "components"));
  await writeFile(path.join(root, "index.tsx"), "export default () => null;\n");
  await writeFile(path.join(root, "components", "part.tsx"), "export default () => null;\n");
  mockState.workspaceFolders = [Uri.file(root)];
  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "components", "part.tsx")));
  assert.equal(resolved.entrypoint.fsPath, path.join(root, "index.tsx"));
});

test("paths with spaces still resolve", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit space ");
  await writeFile(path.join(root, "index.tsx"), "export default () => <board />;\n");
  mockState.workspaceFolders = [Uri.file(root)];
  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "index.tsx")));
  assert.equal(resolved.root.fsPath, path.resolve(root));
});

test("a file outside the workspace is not built", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-nows-");
  await writeFile(path.join(root, "index.tsx"), "export default () => null;\n");
  mockState.workspaceFolders = [];
  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "index.tsx")));
  assert.equal(resolved, undefined);
  assert.match(mockState.errorMessages.at(-1).message, /workspace folder/i);
});

test("several tsx files are offered when index and mainEntrypoint are absent", async () => {
  resetMock();
  const root = await projectWithCli("tscircuit-pick-");
  const first = path.join(root, "a.tsx");
  const second = path.join(root, "b.tsx");
  await writeFile(first, "export default () => <board />;\n");
  await writeFile(second, "export default () => <board />;\n");
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.findFiles = [Uri.file(first), Uri.file(second)];
  mockState.quickPickResult = { filePath: second };
  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "package.json")));
  assert.equal(resolved.entrypoint.fsPath, path.resolve(second));
});

test("a symlinked tscircuit package resolves cli.mjs", async () => {
  resetMock();
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-link-"));
  const realPkg = path.join(root, "real-tscircuit");
  await mkdir(path.join(root, "node_modules"), { recursive: true });
  await mkdir(realPkg);
  await writeFile(path.join(root, "package.json"), "{\"name\":\"board\"}\n");
  await writeFile(path.join(realPkg, "package.json"), "{\"name\":\"tscircuit\"}\n");
  await writeFile(path.join(realPkg, "cli.mjs"), "export {}\n");
  await symlink(realPkg, path.join(root, "node_modules", "tscircuit"));
  await writeFile(path.join(root, "index.tsx"), "export default () => <board />;\n");
  mockState.workspaceFolders = [Uri.file(root)];
  const resolved = await projectModule.resolveProject(Uri.file(path.join(root, "index.tsx")));
  assert.equal(resolved.cliPath, path.join(realPkg, "cli.mjs"));
});
