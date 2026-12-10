const assert = require("node:assert/strict");
const vscode = require("vscode");

exports.run = async function run() {
  const extension = vscode.extensions.all.find((item) => item.packageJSON.name === "tscircuit-vscode");
  assert.ok(extension, "extension package was not loaded");
  assert.equal(
    vscode.workspace.isTrusted,
    false,
    "this launch is the untrusted workspace case",
  );
  if (extension.packageJSON.capabilities?.untrustedWorkspaces?.supported === false) {
    assert.equal(extension.isActive, false);
    return;
  }
  if (!extension.isActive) await extension.activate();
  let settled = false;
  const pending = vscode.commands.executeCommand("tscircuit.openSchematic");
  const timeout = new Promise((resolve) => setTimeout(() => resolve("timeout"), 1500));
  const result = await Promise.race([pending.then(() => "done"), timeout]);
  settled = result === "done";
  assert.equal(settled, true);
};
