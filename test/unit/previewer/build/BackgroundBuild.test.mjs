import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Uri, mockState, resetMock } from "../../../helpers/vscode-mock.mjs";

const { BackgroundBuild } = await import("../../../../src/previewer/build/BackgroundBuild.ts");

/**
 * A tool that is not tscircuit: it "builds" by running a shell script that
 * writes artifact.txt. Shows BackgroundBuild needs nothing but the definition.
 */
async function fixture(script) {
  resetMock();
  const root = await mkdtemp(path.join(tmpdir(), "previewer-build-"));
  const scriptPath = path.join(root, "build.sh");
  await writeFile(scriptPath, script);
  await chmod(scriptPath, 0o755);
  const artifact = path.join(root, "artifact.txt");
  const project = { root: Uri.file(root), entrypoint: Uri.file(path.join(root, "main.txt")) };
  const definition = {
    id: "fake",
    displayName: "Fake",
    views: [{ id: "schematic" }, { id: "pcb" }],
    planBuild: () => ({ kind: "ready", executable: scriptPath, args: [], cwd: root }),
    artifactPath: () => artifact,
    readArtifact: async (file) => (await import("node:fs/promises")).readFile(file, "utf8"),
    isSourceFile: (_project, file) => file.endsWith(".txt") && !file.endsWith("artifact.txt"),
  };
  const output = { append() {}, appendLine() {}, dispose() {} };
  return { build: new BackgroundBuild(definition, project, output), root };
}

async function untilSettled(build, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (build.state.type !== "loading") return;
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

test("whatever readArtifact returns becomes the payload", async () => {
  const { build } = await fixture("#!/bin/sh\necho hello > artifact.txt\n");
  build.start();
  await untilSettled(build);
  assert.equal(build.state.type, "render");
  assert.equal(build.state.payload, "hello\n");
  build.dispose();
});

test("a plan that cannot run is reported as an error", async () => {
  const { build } = await fixture("#!/bin/sh\n");
  build.definition.planBuild = () => ({ kind: "failed", message: "runtime missing" });
  build.start();
  await untilSettled(build);
  assert.equal(build.state.type, "error");
  assert.equal(build.state.message, "runtime missing");
  build.dispose();
});

test("a build that exits cleanly without writing the artifact is an error", async () => {
  const { build } = await fixture("#!/bin/sh\nexit 0\n");
  build.start();
  await untilSettled(build);
  assert.equal(build.state.type, "error");
  assert.match(build.state.message, /did not produce a new/);
  build.dispose();
});

test("a failing build reports the tool's display name", async () => {
  const { build } = await fixture("#!/bin/sh\necho boom >&2\nexit 2\n");
  build.start();
  await untilSettled(build);
  assert.equal(build.state.type, "error");
  assert.match(build.state.message, /^Fake build failed for main\.txt\. boom/);
  assert.equal(build.state.recovered, undefined);
  build.dispose();
});

test("a failed build can still render the views the tool names", async () => {
  const { build } = await fixture("#!/bin/sh\necho fresh > artifact.txt\necho pcb >&2\nexit 1\n");
  build.definition.viewsAfterFailedBuild = () => ["schematic", "not-a-view"];
  build.start();
  await untilSettled(build);
  assert.equal(build.state.type, "error");
  assert.match(build.state.message, /pcb/);
  assert.deepEqual(build.state.recovered?.viewIds, ["schematic"]);
  assert.equal(build.state.recovered?.payload, "fresh\n");
  const { buildStateToMessage } = await import("../../../../src/previewer/preview/hostMessage.ts");
  assert.equal(buildStateToMessage(build.state, "schematic").type, "render");
  assert.equal(buildStateToMessage(build.state, "pcb").type, "error");
  build.dispose();
});

test("only source files the definition accepts trigger a rebuild", async () => {
  const { build, root } = await fixture("#!/bin/sh\necho x > artifact.txt\n");
  build.start();
  await untilSettled(build);
  const generation = build.state.generation;
  for (const callback of mockState.watchers[0].callbacks.change) callback(Uri.file(path.join(root, "artifact.txt")));
  assert.equal(build.state.generation, generation);
  for (const callback of mockState.watchers[0].callbacks.change) callback(Uri.file(path.join(root, "main.txt")));
  assert.ok(build.state.generation > generation);
  build.dispose();
});
