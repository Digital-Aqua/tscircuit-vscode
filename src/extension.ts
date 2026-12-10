import * as path from "node:path";
import * as vscode from "vscode";
import { isTscircuitProjectFile, resolveProject, type Project } from "./project";
import { openPreview, openFocusedSource, disposePanels, focusedProject, type PreviewView } from "./panels";

const IN_PROJECT_CONTEXT = "tscircuit.inProject";

let output: vscode.OutputChannel | undefined;

export function activate(context: vscode.ExtensionContext): void {
  output = vscode.window.createOutputChannel("tscircuit");
  context.subscriptions.push(output);
  context.subscriptions.push({ dispose: disposePanels });

  context.subscriptions.push(
    vscode.commands.registerCommand("tscircuit.openSchematic", (uri?: vscode.Uri) =>
      openCommand(context, output!, "schematic", uri),
    ),
    vscode.commands.registerCommand("tscircuit.openPcb", (uri?: vscode.Uri) =>
      openCommand(context, output!, "pcb", uri),
    ),
    vscode.commands.registerCommand("tscircuit.open3d", (uri?: vscode.Uri) =>
      openCommand(context, output!, "3d", uri),
    ),
    vscode.commands.registerCommand("tscircuit.openBom", () => undefined),
    vscode.commands.registerCommand("tscircuit.openSource", () => openFocusedSource()),
  );

  trackProjectEditor(context);
}

export function deactivate(): void {
  disposePanels();
  output?.dispose();
  output = undefined;
}

async function openCommand(
  context: vscode.ExtensionContext,
  channel: vscode.OutputChannel,
  view: PreviewView,
  uri: vscode.Uri | undefined,
): Promise<void> {
  if (!vscode.workspace.isTrusted) {
    const choice = await vscode.window.showWarningMessage(
      "tscircuit preview builds project code and needs a trusted workspace.",
      "Manage Workspace Trust",
    );
    if (choice) {
      await vscode.commands.executeCommand("workbench.trust.manage");
    }
    return;
  }

  // Editor title passes the active tab's resource. A preview tab's resource is a
  // webview URI, which is outside the workspace. Keep using the project that
  // already built that preview. A file URI is an explicit entry.
  const fileArgument = uri instanceof vscode.Uri && uri.scheme === "file" ? uri : undefined;
  const explicit = fileArgument !== undefined;
  const target = fileArgument ?? vscode.window.activeTextEditor?.document.uri;
  let project: Project | undefined;
  try {
    project = (!explicit && focusedProject(uri)) || await resolveProject(target, explicit);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(message);
    return;
  }
  if (!project) {
    void vscode.window.showErrorMessage(
      "Could not resolve a tscircuit project. Open a workspace folder with package.json and an entry TSX file, or run the command from an entry file.",
    );
    return;
  }

  await openPreview(context, channel, view, project);
}

/**
 * Editor-title buttons use tscircuit.inProject together with resourceExtname == '.tsx'.
 * The flag follows the active text editor and the same project walk as preview.
 * Focusing a non-text panel keeps the last value so a visible TSX tab does not drop its buttons.
 */
function trackProjectEditor(context: vscode.ExtensionContext): void {
  let generation = 0;

  const apply = (editor: vscode.TextEditor | undefined, keepWhenNone: boolean): void => {
    if (!editor) {
      if (!keepWhenNone) {
        void vscode.commands.executeCommand("setContext", IN_PROJECT_CONTEXT, false);
      }
      return;
    }
    if (!isTsxUri(editor.document.uri)) {
      generation += 1;
      void vscode.commands.executeCommand("setContext", IN_PROJECT_CONTEXT, false);
      return;
    }
    const generationNow = ++generation;
    void isTscircuitProjectFile(editor.document.uri).then((inProject) => {
      if (generationNow !== generation) return;
      void vscode.commands.executeCommand("setContext", IN_PROJECT_CONTEXT, inProject);
    });
  };

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => apply(editor, true)),
    vscode.workspace.onDidGrantWorkspaceTrust(() => apply(vscode.window.activeTextEditor, false)),
  );
  apply(vscode.window.activeTextEditor, false);
}

function isTsxUri(uri: vscode.Uri | undefined): boolean {
  return !!uri && uri.scheme === "file" && path.extname(uri.fsPath).toLowerCase() === ".tsx";
}
