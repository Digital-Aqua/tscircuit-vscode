import * as vscode from "vscode"

/** A project and the one entry file a preview is built from. */
export interface Project {
  /** The project's root directory. Builds run here. */
  root: vscode.Uri
  /** The file the build is started from. */
  entrypoint: vscode.Uri
}

export function createProject(root: string, entrypoint: string): Project {
  return { root: vscode.Uri.file(root), entrypoint: vscode.Uri.file(entrypoint) }
}

export type ProjectResolution =
  | { kind: "resolved"; project: Project }
  /**
   * The project was found but has no obvious entry file. The caller asks the
   * user to pick one of `candidates`, then calls `createProject(root, choice)`.
   */
  | { kind: "needs-entry-choice"; root: string; candidates: string[] }
  /** `message` is ready to show to the user. */
  | { kind: "failed"; message: string }
