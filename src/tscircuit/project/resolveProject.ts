import * as vscode from "vscode"
import { createProject } from "../../previewer/project/Project"
import type { ProjectResolution } from "../../previewer/project/Project"
import { soleWorkspaceFolder } from "../../previewer/project/workspace"
import { resolveEntrypoint } from "./entrypoint"
import { locateInstalledTscircuitProject, type ProjectNotLocated } from "./locateProject"

/**
 * Resolve the tscircuit project for a workspace file or folder.
 *
 * `uri` identifies the project; with no `uri` the single open workspace folder
 * is used. Set `uriIsExplicitEntry` only for a file the user explicitly chose
 * as the entry: an active imported component is not an entrypoint.
 *
 * Never shows UI. Failures come back as `{ kind: "failed", message }`.
 */
export async function resolveProject(
  uri: vscode.Uri | undefined,
  uriIsExplicitEntry = false,
): Promise<ProjectResolution> {
  if (!vscode.workspace.isTrusted) {
    return {
      kind: "failed",
      message: "This workspace is not trusted. Trust the workspace before resolving or building a tscircuit project.",
    }
  }

  const anchor = uri ?? soleWorkspaceFolder("tscircuit project")
  if ("message" in anchor) {
    return { kind: "failed", message: anchor.message }
  }

  const located = await locateInstalledTscircuitProject(anchor)
  if (!located.ok) {
    return { kind: "failed", message: describeNotLocated(located, anchor) }
  }

  const entry = await resolveEntrypoint(located.packageDir, anchor, uriIsExplicitEntry)
  switch (entry.kind) {
    case "failed":
      return entry
    case "choose":
      return { kind: "needs-entry-choice", root: located.packageDir, candidates: entry.candidates }
    case "found":
      return { kind: "resolved", project: createProject(located.packageDir, entry.path) }
  }
}

function describeNotLocated(miss: ProjectNotLocated, anchor: vscode.Uri): string {
  switch (miss.reason) {
    case "outside-workspace":
      return "Open the tscircuit project as a workspace folder, then run the preview from a file inside that folder."
    case "unreadable":
      return `Cannot read ${anchor.fsPath}.`
    case "no-package":
      return `No package.json was found between ${miss.startDir} and ${miss.boundary}. Open a folder that contains the tscircuit project.`
    case "no-cli":
      return `No local tscircuit CLI was found in ${miss.packageDir ?? anchor.fsPath}. Install the tscircuit package in that project (its cli.mjs is required) and try again.`
  }
}
