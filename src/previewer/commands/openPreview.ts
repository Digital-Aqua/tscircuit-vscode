import * as path from "node:path"
import * as vscode from "vscode"
import type { PreviewerDefinition, ViewDefinition } from "../PreviewerDefinition"
import { createProject, type Project } from "../project/Project"
import type { PreviewManager } from "../preview/PreviewManager"

/**
 * The flow behind the "Open <view>" commands: check trust, work out which
 * project to preview, tell the user if that fails, then open the view.
 *
 * `commandArgument` is whatever VS Code passed to the command. From an editor
 * title button it is the active tab's resource.
 */
export async function openPreviewCommand(
  definition: PreviewerDefinition,
  previews: PreviewManager,
  view: ViewDefinition,
  commandArgument: unknown,
): Promise<void> {
  if (!(await confirmWorkspaceTrusted(definition))) {
    return
  }

  const project = await chooseProject(definition, previews, commandArgument)
  if (project) {
    previews.open(view, project)
  }
}

async function confirmWorkspaceTrusted(definition: PreviewerDefinition): Promise<boolean> {
  if (vscode.workspace.isTrusted) {
    return true
  }
  const choice = await vscode.window.showWarningMessage(
    `${definition.displayName} preview builds project code and needs a trusted workspace.`,
    "Manage Workspace Trust",
  )
  if (choice) {
    await vscode.commands.executeCommand("workbench.trust.manage")
  }
  return false
}

async function chooseProject(
  definition: PreviewerDefinition,
  previews: PreviewManager,
  commandArgument: unknown,
): Promise<Project | undefined> {
  // A file URI is an explicit choice of entry file. A preview tab's resource is
  // a webview URI, outside the workspace: that means "the project this preview
  // already shows".
  const explicitFile =
    commandArgument instanceof vscode.Uri && commandArgument.scheme === "file" ? commandArgument : undefined
  const resource = commandArgument instanceof vscode.Uri ? commandArgument : undefined

  if (!explicitFile) {
    const focused = previews.focusedProject(resource)
    if (focused) return focused
  }

  const anchor = explicitFile ?? vscode.window.activeTextEditor?.document.uri
  try {
    return await resolveWithUserFeedback(definition, anchor, explicitFile !== undefined)
  } catch (error) {
    void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error))
    return undefined
  }
}

/** Resolve a project, showing any problem to the user and asking them to pick an entry when needed. */
async function resolveWithUserFeedback(
  definition: PreviewerDefinition,
  anchor: vscode.Uri | undefined,
  anchorIsExplicitEntry: boolean,
): Promise<Project | undefined> {
  const resolution = await definition.resolveProject(anchor, anchorIsExplicitEntry)

  switch (resolution.kind) {
    case "resolved":
      return resolution.project
    case "failed":
      void vscode.window.showErrorMessage(resolution.message)
      return undefined
    case "needs-entry-choice": {
      const entry = await askForEntry(resolution.root, resolution.candidates)
      return entry ? createProject(resolution.root, entry) : undefined
    }
  }
}

async function askForEntry(projectRoot: string, candidates: string[]): Promise<string | undefined> {
  const picked = await vscode.window.showQuickPick(
    candidates.map((filePath) => ({
      label: path.relative(projectRoot, filePath) || path.basename(filePath),
      description: projectRoot,
      filePath,
    })),
    {
      title: "Select an entry file",
      placeHolder: "No default entry file was found",
    },
  )
  return picked?.filePath
}
