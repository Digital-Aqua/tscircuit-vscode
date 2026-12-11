import "../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const { createTscircuitDefinition } = await import("../../../src/tscircuit/definition.ts");
const manifest = JSON.parse(await readFile(new URL("../../../package.json", import.meta.url), "utf8"));
const manifestText = JSON.stringify(manifest);
const definition = createTscircuitDefinition("/unused");

test("every view is declared in package.json: command, panel type and icon", () => {
  const commandIds = manifest.contributes.commands.map((command) => command.command);
  assert.deepEqual(new Set(definition.views.map((view) => view.id)).size, definition.views.length);
  for (const view of definition.views) {
    assert.ok(commandIds.includes(view.commandId), `${view.commandId} is not a contributed command`);
    assert.ok(manifestText.includes(`activeWebviewPanelId == '${view.panelType}'`), `${view.panelType} is not used in a menu clause`);
    assert.ok(view.iconId in manifest.contributes.icons, `${view.iconId} is not a contributed icon`);
  }
});

test("every contributed command is one the previewer registers", () => {
  const registered = new Set([...definition.views.map((view) => view.commandId), `${definition.id}.openSource`]);
  for (const command of manifest.contributes.commands) {
    assert.ok(registered.has(command.command), `${command.command} is contributed but never registered`);
  }
  assert.equal(registered.size, manifest.contributes.commands.length);
});

test("the webview bundle directory is the one the build writes", () => {
  assert.deepEqual(definition.webview.bundleDirectory, ["out", "webview"]);
});
