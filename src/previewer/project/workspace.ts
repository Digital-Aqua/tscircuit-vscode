import * as vscode from "vscode"

/**
 * The workspace folder to resolve a project from when no file was given:
 * the only open folder. Otherwise a message for the user.
 * `projectNoun` completes the sentences, e.g. "tscircuit project".
 */
export function soleWorkspaceFolder(projectNoun: string): vscode.Uri | { message: string } {
  const folders = vscode.workspace.workspaceFolders
  if (!folders || folders.length === 0) {
    return { message: `Open a workspace folder that contains a ${projectNoun} before starting a preview.` }
  }
  if (folders.length > 1) {
    return {
      message: `Several workspace folders are open. Run the preview from a file inside the ${projectNoun} you want to build.`,
    }
  }
  return folders[0].uri
}
