import * as vscode from "vscode"
import type { PreviewerDefinition } from "../PreviewerDefinition"

/**
 * Keep the `<id>.inProject` context key in step with the active editor, so the
 * editor-title buttons appear only on a file of a previewable project (see the
 * `when` clauses in package.json). The flag uses the same project walk as the
 * preview commands.
 *
 * Focusing a non-text panel keeps the last value, so a visible source tab does
 * not lose its buttons.
 */
export function trackProjectContext(context: vscode.ExtensionContext, definition: PreviewerDefinition): void {
  const contextKey = `${definition.id}.inProject`
  // Each update bumps this; a slow lookup that finishes late is discarded.
  let latestUpdate = 0

  const setInProject = (value: boolean): void => {
    void vscode.commands.executeCommand("setContext", contextKey, value)
  }

  const update = (editor: vscode.TextEditor | undefined, keepWhenNoEditor: boolean): void => {
    if (!editor) {
      if (!keepWhenNoEditor) setInProject(false)
      return
    }
    if (!definition.isPreviewableFile(editor.document.uri)) {
      latestUpdate += 1
      setInProject(false)
      return
    }
    const thisUpdate = ++latestUpdate
    void definition.isInProject(editor.document.uri).then((inProject) => {
      if (thisUpdate === latestUpdate) setInProject(inProject)
    })
  }

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => update(editor, true)),
    vscode.workspace.onDidGrantWorkspaceTrust(() => update(vscode.window.activeTextEditor, false)),
  )
  update(vscode.window.activeTextEditor, false)
}
