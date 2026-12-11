import * as vscode from "vscode"
import { BackgroundBuild } from "../build/BackgroundBuild"
import type { PreviewerDefinition, ViewDefinition } from "../PreviewerDefinition"
import type { Project } from "../project/Project"
import { PreviewPanel } from "./PreviewPanel"

export interface ProjectPreviewListener {
  /** A panel of this preview became the active tab. */
  onPanelFocused(view: ViewDefinition): void
  /** A panel of this preview was closed. */
  onPanelClosed(view: ViewDefinition): void
  /** The last panel was closed; nothing is using this preview any more. */
  onNoPanelsLeft(): void
}

/**
 * Everything shown for one project entry: one background build, shared by the
 * panels of each view. The build starts with the preview and stops when it is
 * disposed.
 */
export class ProjectPreview {
  readonly project: Project
  private readonly definition: PreviewerDefinition
  private readonly extensionUri: vscode.Uri
  private readonly listener: ProjectPreviewListener
  private readonly build: BackgroundBuild
  private readonly panels = new Map<string, PreviewPanel>()
  private readonly buildSubscription: vscode.Disposable
  private disposed = false

  constructor(
    definition: PreviewerDefinition,
    project: Project,
    extensionUri: vscode.Uri,
    output: vscode.OutputChannel,
    listener: ProjectPreviewListener,
  ) {
    this.definition = definition
    this.project = project
    this.extensionUri = extensionUri
    this.listener = listener
    this.build = new BackgroundBuild(definition, project, output)
    this.buildSubscription = this.build.onDidChange((state) => {
      for (const panel of this.panels.values()) panel.show(state)
    })
    this.build.start()
  }

  /** Open the panel for `view`, or bring it forward if it is already open. */
  show(view: ViewDefinition): void {
    const existing = this.panels.get(view.id)
    if (existing) {
      existing.reveal()
      return
    }

    const panel = new PreviewPanel(this.definition, view, this.extensionUri, () => this.build.state)
    this.panels.set(view.id, panel)

    panel.onDidClose(() => {
      if (this.disposed) return
      this.panels.delete(view.id)
      this.listener.onPanelClosed(view)
      if (this.panels.size === 0) this.listener.onNoPanelsLeft()
    })
    panel.onDidFocus(() => this.listener.onPanelFocused(view))

    if (panel.active) this.listener.onPanelFocused(view)
  }

  /** The panel for `view`, if open. */
  panel(view: ViewDefinition): PreviewPanel | undefined {
    return this.panels.get(view.id)
  }

  /** Close every panel and stop the build. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.buildSubscription.dispose()
    for (const panel of this.panels.values()) panel.dispose()
    this.panels.clear()
    this.build.dispose()
  }
}
