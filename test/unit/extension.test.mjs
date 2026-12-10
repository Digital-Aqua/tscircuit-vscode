import "../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import nodeTest from "node:test";

let tail = Promise.resolve();
function test(name, fn) {
  return nodeTest(name, () => {
    const run = tail.then(() => fn());
    tail = run.then(() => {}, () => {});
    return run;
  });
}
import { Uri, mockState, resetMock } from "../helpers/vscode-mock.mjs";

const extension = await import("../../src/extension.ts");

async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-cmd-"));
  await mkdir(path.join(root, "node_modules", "tscircuit"), { recursive: true });
  await writeFile(path.join(root, "package.json"), "{\"name\":\"board\"}\n");
  await writeFile(path.join(root, "node_modules", "tscircuit", "package.json"), "{\"name\":\"tscircuit\"}\n");
  await writeFile(path.join(root, "node_modules", "tscircuit", "cli.mjs"), "export {}\n");
  await writeFile(path.join(root, "index.tsx"), "export default () => <board />;\n");
  await writeFile(path.join(root, "other.tsx"), "export default () => <board />;\n");
  return root;
}

function activate(root) {
  extension.activate({
    subscriptions: [],
    extensionUri: Uri.file(root),
    extensionPath: root,
  });
}

test("registers the preview commands, the disabled BOM command, and open source", () => {
  resetMock();
  activate(path.resolve("."));
  const ids = mockState.commands.map((command) => command.id).sort();
  assert.deepEqual(ids, [
    "tscircuit.open3d",
    "tscircuit.openBom",
    "tscircuit.openPcb",
    "tscircuit.openSchematic",
    "tscircuit.openSource",
  ]);
  extension.deactivate();
});

function projectContextValues() {
  return mockState.executed
    .filter((call) => call.id === "setContext" && call.args[0] === "tscircuit.inProject")
    .map((call) => call.args[1]);
}

async function settle() {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

test("editor toolbar context is set for a tsx file in a tscircuit project", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "index.tsx")), isDirty: false },
  };
  activate(root);
  await settle();
  assert.deepEqual(projectContextValues(), [true]);

  const beforePanelFocus = projectContextValues().length;
  for (const listener of mockState.activeEditorListeners) listener(undefined);
  assert.equal(projectContextValues().length, beforePanelFocus);
  assert.equal(projectContextValues().at(-1), true);

  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "package.json")), isDirty: false },
  };
  for (const listener of mockState.activeEditorListeners) listener(mockState.activeEditor);
  assert.equal(projectContextValues().at(-1), false);

  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "other.tsx")), isDirty: false },
  };
  for (const listener of mockState.activeEditorListeners) listener(mockState.activeEditor);
  await settle();
  assert.equal(projectContextValues().at(-1), true);
  extension.deactivate();
});

test("editor toolbar context stays off for tsx outside a tscircuit project", async () => {
  resetMock();
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-plain-"));
  await writeFile(path.join(root, "package.json"), "{\"name\":\"plain\"}\n");
  await writeFile(path.join(root, "widget.tsx"), "export const Widget = () => null;\n");
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "widget.tsx")), isDirty: false },
  };
  activate(root);
  await settle();
  assert.deepEqual(projectContextValues(), [false]);
  extension.deactivate();
});

test("an untrusted workspace warns and does not open a panel", async () => {
  resetMock();
  mockState.trusted = false;
  activate(path.resolve("."));
  await mockState.commands.find((command) => command.id === "tscircuit.openSchematic").callback();
  assert.equal(mockState.warningMessages.length, 1);
  assert.match(mockState.warningMessages[0].message, /trusted workspace/i);
  assert.equal(mockState.panels.length, 0);
  extension.deactivate();
});

test("a command URI selects that entry instead of the active editor", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "index.tsx")), isDirty: false },
  };
  activate(root);
  const explicit = Uri.file(path.join(root, "other.tsx"));
  await mockState.commands.find((command) => command.id === "tscircuit.openPcb").callback(explicit);
  assert.equal(mockState.errorMessages.length, 0);
  assert.equal(mockState.panels.length, 1);
  assert.equal(mockState.panels[0].viewType, "tscircuit.pcb");
  assert.equal(mockState.panels[0].iconPath.id, "tscircuit-pcb");
  const html = mockState.panels[0].webview.html;
  assert.match(html, /data-view="pcb"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /nonce-/);
  assert.doesNotMatch(html, /'unsafe-eval'/);
  extension.deactivate();
});

test("the 3d webview allows eval so Manifold can build its wasm invokers", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "index.tsx")), isDirty: false },
  };
  activate(root);
  await mockState.commands.find((command) => command.id === "tscircuit.open3d").callback();
  const html = mockState.panels[0].webview.html;
  assert.match(html, /data-view="cad"/);
  assert.match(html, /script-src 'nonce-[^']+' 'wasm-unsafe-eval' 'unsafe-eval' https:\/\/cdn\.jsdelivr\.net/);
  extension.deactivate();
});

test("a preview tab command opens the other view for the same project", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = undefined;
  activate(root);
  const entry = Uri.file(path.join(root, "index.tsx"));
  await mockState.commands.find((command) => command.id === "tscircuit.openSchematic").callback(entry);
  const previewResource = Uri.file(root);
  previewResource.scheme = "webview-panel";
  await mockState.commands.find((command) => command.id === "tscircuit.openPcb").callback(previewResource);
  assert.equal(mockState.errorMessages.length, 0);
  assert.deepEqual(
    mockState.panels.map((panel) => panel.viewType),
    ["tscircuit.schematic", "tscircuit.pcb"],
  );
  extension.deactivate();
});

test("non-uri command arguments fall back to the active editor", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  mockState.activeEditor = {
    document: { uri: Uri.file(path.join(root, "index.tsx")), isDirty: false },
  };
  activate(root);
  await mockState.commands.find((command) => command.id === "tscircuit.openSchematic").callback("not-a-uri");
  assert.equal(mockState.panels.length, 1);
  assert.equal(mockState.panels[0].viewType, "tscircuit.schematic");
  extension.deactivate();
});

test("ready posts the current build state and a second panel reuses the session", async () => {
  resetMock();
  const root = await fixture();
  mockState.workspaceFolders = [Uri.file(root)];
  activate(root);
  const uri = Uri.file(path.join(root, "index.tsx"));
  await mockState.commands.find((command) => command.id === "tscircuit.openSchematic").callback(uri);
  await mockState.commands.find((command) => command.id === "tscircuit.open3d").callback(uri);
  assert.equal(mockState.panels.length, 2);
  await mockState.panels[0].deliver({ type: "ready" });
  assert.ok(mockState.panels[0].posted.length >= 1);
  assert.equal(typeof mockState.panels[0].posted.at(-1).generation, "number");
  const postedBeforeInvalid = mockState.panels[0].posted.length;
  await mockState.panels[0].deliver({ type: "ready", extra: true });
  assert.equal(mockState.panels[0].posted.length, postedBeforeInvalid);
  extension.deactivate();
  assert.ok(mockState.panels.every((panel) => panel.disposed));
});

test("open source without a focused preview explains why", async () => {
  resetMock();
  activate(path.resolve("."));
  await mockState.commands.find((command) => command.id === "tscircuit.openSource").callback();
  assert.match(mockState.infoMessages[0].message, /entry source/i);
  extension.deactivate();
});
