import * as vscode from "vscode"
import type { PreviewerDefinition, ViewDefinition } from "../PreviewerDefinition"
import type { Project } from "../project/Project"
import { ProjectPreview } from "./ProjectPreview"

interface FocusedPanel {
  preview: ProjectPreview
  view: ViewDefinition
}

/**
 * Owns every open preview. There is at most one ProjectPreview (one background
 * build) per project entry, however many of its views are open. Also
 * remembers which preview tab was focused last, so toolbar commands issued
 * from a preview tab act on that tab's project.
 */
export class PreviewManager implements vscode.Disposable {
  private readonly definition: PreviewerDefinition
  private readonly extensionUri: vscode.Uri
  private readonly output: vscode.OutputChannel
  private readonly previews = new Map<string, ProjectPreview>()
  private focused: FocusedPanel | undefined

  constructor(definition: PreviewerDefinition, extensionUri: vscode.Uri, output: vscode.OutputChannel) {
    this.definition = definition
    this.extensionUri = extensionUri
    this.output = output
  }

  /** Open (or bring forward) one view of a project, starting its build if needed. */
  open(view: ViewDefinition, project: Project): void {
    this.previewFor(project).show(view)
  }

  /** The project of the focused preview tab, or undefined when no preview tab is focused. */
  focusedProject(commandResource?: vscode.Uri): Project | undefined {
    if (!this.focused) return undefined
    const { preview, view } = this.focused
    const panel = preview.panel(view)
    if (!panel) return undefined
    // A preview tab's toolbar command receives the webview's own resource, even
    // if the tab's active flag has already flipped, so that also counts.
    if (panel.active || isPreviewResource(commandResource)) return preview.project
    return undefined
  }

  async openFocusedSource(): Promise<void> {
    if (!this.focused) {
      void vscode.window.showInformationMessage(
        `Focus a ${this.definition.displayName} preview panel to open its entry source.`,
      )
      return
    }
    const document = await vscode.workspace.openTextDocument(this.focused.preview.project.entrypoint)
    await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One })
  }

  dispose(): void {
    for (const preview of this.previews.values()) preview.dispose()
    this.previews.clear()
    this.setFocused(undefined)
  }

  private previewFor(project: Project): ProjectPreview {
    const key = previewKey(project)
    const existing = this.previews.get(key)
    if (existing) return existing

    const preview: ProjectPreview = new ProjectPreview(this.definition, project, this.extensionUri, this.output, {
      onPanelFocused: (view) => this.setFocused({ preview, view }),
      onPanelClosed: (view) => {
        if (this.focused?.preview === preview && this.focused.view.id === view.id) this.setFocused(undefined)
      },
      onNoPanelsLeft: () => {
        this.previews.delete(key)
        preview.dispose()
      },
    })
    this.previews.set(key, preview)
    return preview
  }

  /** `<id>.previewFocused` is true while one of our preview tabs is the active tab. */
  private setFocused(next: FocusedPanel | undefined): void {
    this.focused = next
    void vscode.commands.executeCommand("setContext", `${this.definition.id}.previewFocused`, next !== undefined)
  }
}

function previewKey(project: Project): string {
  return `${project.root.toString()}\n${project.entrypoint.toString()}`
}

function isPreviewResource(resource: vscode.Uri | undefined): boolean {
  return resource?.scheme === "webview-panel" || resource?.scheme === "vscode-webview"
}
