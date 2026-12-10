const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");

const root = process.env.TSCIRCUIT_TEST_WORKSPACE;
const entry = path.join(root, "index.tsx");
const output = path.join(root, "dist", "index", "circuit.json");

async function waitFor(predicate, message, timeout = 45_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(message);
}

exports.run = async () => {
  assert.equal(vscode.workspace.isTrusted, true);
  const extension = vscode.extensions.getExtension("digitalaqua.tscircuit-vscode");
  assert.ok(extension, "development extension was not found");
  await extension.activate();
  const source = vscode.Uri.file(entry);
  for (const command of ["tscircuit.openSchematic", "tscircuit.openPcb", "tscircuit.open3d"]) {
    await vscode.commands.executeCommand(command, source);
  }
  await waitFor(() => {
    const labels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
    return ["Schematic", "PCB", "3D"].every((label) => labels.includes(label));
  }, "All three preview panels did not open", 10_000);

  const first = await waitFor(async () => {
    try {
      const contents = JSON.parse(await fs.readFile(output, "utf8"));
      return contents.some((element) => element.type === "pcb_board") && await fs.stat(output);
    } catch {
      return undefined;
    }
  }, "The packaged Bun did not produce the sample circuit JSON");
  await vscode.commands.executeCommand("tscircuit.openSource");
  assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, entry);

  const doc = await vscode.workspace.openTextDocument(source);
  const edit = new vscode.WorkspaceEdit();
  edit.insert(source, doc.lineAt(doc.lineCount - 1).range.end, "\n// rebuild smoke test");
  assert.equal(await vscode.workspace.applyEdit(edit), true);
  assert.equal(await doc.save(), true);
  await waitFor(async () => {
    try {
      const next = await fs.stat(output);
      return next.mtimeMs > first.mtimeMs && next;
    } catch {
      return undefined;
    }
  }, "Saving the sample did not trigger a new circuit build");
  await fs.writeFile(path.join(root, ".test-passed"), "ok\n");
  console.log("Real extension host: three panels, bundled build, source navigation, and save rebuild passed.");
};
