import "../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Uri, mockState, resetMock } from "../helpers/vscode-mock.mjs";

const sessionModule = await import("../../src/buildSession.ts");

async function fixture(script) {
  const root = await mkdtemp(path.join(tmpdir(), "tscircuit-session-"));
  const extensionRoot = path.join(root, "extension");
  const projectRoot = path.join(root, "project");
  await mkdir(path.join(extensionRoot, "bin"), { recursive: true });
  await mkdir(path.join(projectRoot, "node_modules", "tscircuit"), { recursive: true });
  const bun = path.join(extensionRoot, "bin", "bun");
  await writeFile(bun, script);
  await chmod(bun, 0o755);
  await writeFile(path.join(projectRoot, "package.json"), "{\"name\":\"board\"}\n");
  await writeFile(path.join(projectRoot, "index.tsx"), "export default () => <board />;\n");
  await writeFile(path.join(projectRoot, "node_modules", "tscircuit", "package.json"), "{\"name\":\"tscircuit\"}\n");
  await writeFile(path.join(projectRoot, "node_modules", "tscircuit", "cli.mjs"), "export {}\n");
  resetMock();
  const project = {
    root: Uri.file(projectRoot),
    entrypoint: Uri.file(path.join(projectRoot, "index.tsx")),
    cliPath: path.join(projectRoot, "node_modules", "tscircuit", "cli.mjs"),
  };
  mockState.workspaceFolders = [project.root];
  const output = {
    append(text) {
      mockState.outputLines.push(String(text));
    },
    appendLine(text) {
      mockState.outputLines.push(String(text));
    },
    clear() {},
    show() {},
    dispose() {},
  };
  const context = { extensionUri: Uri.file(extensionRoot), extensionPath: extensionRoot, subscriptions: [] };
  return { project, context, output, projectRoot, bun };
}

const successScript = `#!/bin/sh
mkdir -p dist/index
printf '%s\\n' '[{"type":"source_component","name":"R1"}]' > dist/index/circuit.json
exit 0
`;

async function settle(session, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (session.state?.type && session.state.type !== "loading") return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

test("a successful fake bun publishes fresh circuit json", async () => {
  const { project, context, output } = await fixture(successScript);
  const session = new sessionModule.BuildSession(project, context, output);
  const seen = [];
  session.onDidChange((state) => seen.push(state.type));
  session.start();
  await settle(session);
  assert.equal(session.state.type, "render");
  assert.ok(session.state.generation >= 1);
  assert.equal(session.state.circuitJson[0].name, "R1");
  assert.ok(seen.includes("render"));
  session.dispose();
  session.dispose();
});

test("a failing build keeps the message and dispose is repeatable", async () => {
  const { project, context, output } = await fixture("#!/bin/sh\necho 'cli missing' >&2\nexit 1\n");
  const session = new sessionModule.BuildSession(project, context, output);
  session.start();
  await settle(session);
  assert.equal(session.state.type, "error");
  assert.match(session.state.message, /failed/i);
  session.dispose();
  session.dispose();
});

test("an unchanged circuit.json is rejected", async () => {
  const { project, context, output, projectRoot } = await fixture(successScript);
  const outputFile = path.join(projectRoot, "dist", "index", "circuit.json");
  await mkdir(path.dirname(outputFile), { recursive: true });
  await writeFile(outputFile, "[{\"type\":\"old\"}]\n");
  const staleScript = "#!/bin/sh\nexit 0\n";
  await writeFile(path.join(context.extensionPath, "bin", "bun"), staleScript);
  await chmod(path.join(context.extensionPath, "bin", "bun"), 0o755);
  const session = new sessionModule.BuildSession(project, context, output);
  session.start();
  await settle(session);
  assert.equal(session.state.type, "error");
  assert.match(session.state.message, /did not produce a new/);
  session.dispose();
});

test("watcher events during a build collapse into one follow-up run", async () => {
  const counterName = "builds.count";
  const { project, context, output, projectRoot } = await fixture("#!/bin/sh\nexit 0\n");
  const counter = path.join(projectRoot, counterName);
  const script = `#!/bin/sh
count=$(cat ${JSON.stringify(counter)} 2>/dev/null || echo 0)
count=$((count + 1))
echo "$count" > ${JSON.stringify(counter)}
sleep 0.35
mkdir -p dist/index
echo '[{"type":"source_component"}]' > dist/index/circuit.json
exit 0
`;
  await writeFile(path.join(context.extensionPath, "bin", "bun"), script);
  await chmod(path.join(context.extensionPath, "bin", "bun"), 0o755);
  const session = new sessionModule.BuildSession(project, context, output);
  session.start();
  const started = Date.now() + 3000;
  while (Date.now() < started) {
    try {
      if (Number(await readFile(counter, "utf8")) >= 1) break;
    } catch {
      // build has not written the counter yet
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  const uri = Uri.file(path.join(projectRoot, "index.tsx"));
  const watcher = mockState.watchers[0];
  assert.ok(watcher, "session should watch project sources");
  for (const callback of watcher.callbacks.change) callback(uri);
  for (const callback of watcher.callbacks.change) callback(uri);
  for (const callback of watcher.callbacks.change) callback(uri);
  await settle(session, 5000);
  await new Promise((resolve) => setTimeout(resolve, 800));
  const count = Number(await readFile(counter, "utf8"));
  assert.ok(count <= 2, `expected coalesced builds, observed ${count}`);
  session.dispose();
});

test("a changed file invalidates an in-flight build before the debounce expires", async () => {
  const { project, context, output, projectRoot } = await fixture(
    "#!/bin/sh\ntouch started\nsleep 0.15\nmkdir -p dist/index\necho '[]' > dist/index/circuit.json\n",
  );
  const session = new sessionModule.BuildSession(project, context, output);
  const seen = [];
  session.onDidChange((state) => seen.push(state.type));
  session.start();
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    try {
      await readFile(path.join(projectRoot, "started"));
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  for (const callback of mockState.watchers[0].callbacks.change) {
    callback(Uri.file(path.join(projectRoot, "index.tsx")));
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(session.state.type, "loading");
  assert.equal(seen.includes("render"), false);
  await settle(session);
  assert.equal(session.state.type, "render");
  session.dispose();
});

test("generated .tscircuit artifacts do not schedule another build", async () => {
  const { project, context, output, projectRoot } = await fixture(successScript);
  const session = new sessionModule.BuildSession(project, context, output);
  session.start();
  await settle(session);
  const generation = session.state.generation;
  for (const callback of mockState.watchers[0].callbacks.change) {
    callback(Uri.file(path.join(projectRoot, ".tscircuit", "autorouting-artifacts", "result.json")));
  }
  assert.equal(session.state.generation, generation);
  assert.equal(session.state.type, "render");
  session.dispose();
});

test("a dirty source marks a finished render stale", async () => {
  const { project, context, output, projectRoot } = await fixture(successScript);
  const session = new sessionModule.BuildSession(project, context, output);
  session.start();
  await settle(session);
  assert.equal(session.state.type, "render");
  assert.notEqual(session.state.stale, true);
  mockState.documents.push({
    isDirty: true,
    uri: Uri.file(path.join(projectRoot, "index.tsx")),
  });
  for (const listener of mockState.changeListeners) listener();
  assert.equal(session.state.stale, true);
  session.dispose();
});

test("shared acquire keeps one session until the last release", async () => {
  const { project, context, output } = await fixture(successScript);
  const first = sessionModule.acquireBuildSession(project, context, output);
  const second = sessionModule.acquireBuildSession(project, context, output);
  assert.equal(first, second);
  first.release();
  assert.equal(first.disposed, false);
  second.release();
  assert.equal(first.disposed, true);
});
