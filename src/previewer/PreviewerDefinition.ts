import type * as vscode from "vscode"
import type { Project, ProjectResolution } from "./project/Project"

/**
 * Everything the previewer needs to know about one tool (tscircuit, build123d,
 * ...). The previewer supplies the pipeline: watch, rebuild in the background,
 * show the result in panels. A PreviewerDefinition supplies what is specific
 * to the tool. The previewer never imports from a tool's folder.
 */
export interface PreviewerDefinition {
  /** Prefix for the extension's command ids and context keys, e.g. "tscircuit". Must match package.json. */
  readonly id: string
  /** Name used in messages and for the output channel. */
  readonly displayName: string

  readonly views: readonly ViewDefinition[]
  readonly webview: WebviewDefinition

  // ---- Which files belong to the tool ------------------------------------

  /** Cheap, synchronous test: could this editor file ever be previewed? (Usually a file-extension check.) */
  isPreviewableFile(uri: vscode.Uri): boolean
  /** Is this previewable file inside a project the tool can build? Silent: never shows UI. */
  isInProject(uri: vscode.Uri): Promise<boolean>

  // ---- Resolve -----------------------------------------------------------

  /**
   * Work out the project and entry file for a file or folder (or, with no
   * anchor, the single open workspace folder). Never shows UI.
   * `anchorIsExplicitEntry` is true when the user chose that file as the entry.
   */
  resolveProject(anchor: vscode.Uri | undefined, anchorIsExplicitEntry: boolean): Promise<ProjectResolution>

  // ---- Build -------------------------------------------------------------

  /** Should a change to this file rebuild the project? Build output must return false. */
  isSourceFile(project: Project, filePath: string): boolean
  /** The command that builds the project's entry. Called before every build. */
  planBuild(project: Project): BuildPlan
  /** Where a build of this entry writes its artifact; undefined if the entry cannot produce one. */
  artifactPath(project: Project): string | undefined
  /**
   * Read the artifact a build wrote. Whatever this returns is sent to the
   * webview unchanged as the `payload`, so it must be JSON-serialisable.
   * Throws with a user-readable message if the artifact is unusable.
   */
  readArtifact(filePath: string): Promise<unknown>
  /**
   * View ids that can still draw `payload` when the build exited non-zero
   * after writing it. Every other view sees the failure. Omit to fail every
   * view. Called only when this run created or replaced the artifact.
   */
  viewsAfterFailedBuild?(payload: unknown): readonly string[]
}

/** One preview panel type: its command, tab and webview viewer. */
export interface ViewDefinition {
  /** Names the viewer the webview draws (see mountPreviewer). Also used as a key in code. */
  readonly id: string
  /** The command that opens this view (see package.json `contributes.commands`). */
  readonly commandId: string
  /** The webview panel type, also used by package.json `when` clauses (`activeWebviewPanelId`). */
  readonly panelType: string
  /** The panel tab title. */
  readonly title: string
  /** Name of a product icon from package.json `contributes.icons`. */
  readonly iconId: string
  /** Allow `eval` in this view's webview. Only for viewers that need it (e.g. WASM loaders). */
  readonly allowUnsafeEval?: boolean
}

export interface WebviewDefinition {
  /** Where the bundled webview script and stylesheet live, relative to the extension root. Must contain index.js and index.css. */
  readonly bundleDirectory: readonly string[]
  /** Remote origins the webview may load from, per kind of resource. Anything not listed is blocked. */
  readonly allowedOrigins: {
    readonly script: readonly string[]
    readonly image: readonly string[]
    readonly font: readonly string[]
    readonly connect: readonly string[]
  }
}

export type BuildPlan =
  | { kind: "ready"; executable: string; args: string[]; cwd: string }
  /** `message` is shown to the user, e.g. "the runtime is missing". */
  | { kind: "failed"; message: string }
