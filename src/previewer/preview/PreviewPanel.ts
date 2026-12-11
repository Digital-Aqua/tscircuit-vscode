import * as vscode from "vscode"
import type { BuildState } from "../build/buildState"
import type { PreviewerDefinition, ViewDefinition } from "../PreviewerDefinition"
import { isWebviewMessage } from "../protocol"
import { buildStateToMessage } from "./hostMessage"
import { webviewHtml } from "./webviewHtml"

/**
 * One editor tab showing one view of a build.
 *
 * The webview must say "ready" before it is sent anything. After that, every
 * build state is forwarded, except one older than what it already received.
 */
export class PreviewPanel {
  readonly view: ViewDefinition
  private readonly panel: vscode.WebviewPanel
  private readonly currentState: () => BuildState
  private ready = false
  private newestGenerationSent = -1

  /** Fires once, when the user closes the tab or the panel is disposed. */
  readonly onDidClose: vscode.Event<void>
  /** Fires when this tab becomes the active one. */
  readonly onDidFocus: vscode.Event<void>

  constructor(
    definition: PreviewerDefinition,
    view: ViewDefinition,
    extensionUri: vscode.Uri,
    currentState: () => BuildState,
  ) {
    this.view = view
    this.currentState = currentState
    this.panel = vscode.window.createWebviewPanel(
      view.panelType,
      view.title,
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [vscode.Uri.joinPath(extensionUri, ...definition.webview.bundleDirectory)],
      },
    )
    this.showIcon()

    const closed = new vscode.EventEmitter<void>()
    const focused = new vscode.EventEmitter<void>()
    this.onDidClose = closed.event
    this.onDidFocus = focused.event

    this.panel.onDidDispose(() => {
      closed.fire()
      closed.dispose()
      focused.dispose()
    })
    this.panel.onDidChangeViewState(() => {
      if (this.panel.active) focused.fire()
    })
    this.panel.webview.onDidReceiveMessage((message: unknown) => {
      if (!isWebviewMessage(message)) return
      this.ready = true
      this.show(this.currentState())
    })
    this.panel.webview.html = webviewHtml(this.panel.webview, extensionUri, definition, view)
  }

  get active(): boolean {
    return this.panel.active
  }

  /** Bring the existing tab forward. */
  reveal(): void {
    this.showIcon()
    this.panel.reveal(vscode.ViewColumn.Beside, false)
  }

  /** Send a build state to the webview, if it is listening and the state is not obsolete. */
  show(state: BuildState): void {
    if (!this.ready) return
    if (state.generation < this.newestGenerationSent) return
    this.newestGenerationSent = state.generation
    void this.panel.webview.postMessage(buildStateToMessage(state, this.view.id))
  }

  dispose(): void {
    this.panel.dispose()
  }

  private showIcon(): void {
    // The tab icon is a theme icon (see package.json `contributes.icons`); the
    // API types only admit a Uri here, but a ThemeIcon is accepted at runtime.
    this.panel.iconPath = new vscode.ThemeIcon(this.view.iconId) as unknown as vscode.Uri
  }
}
