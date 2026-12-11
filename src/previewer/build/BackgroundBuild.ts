import * as path from "node:path"
import * as vscode from "vscode"
import type { Project } from "../project/Project"
import type { PreviewerDefinition } from "../PreviewerDefinition"
import { artifactProducedByRun, readFileStamp } from "./artifactFreshness"
import { BuildProcess } from "./BuildProcess"
import { errorState, loadingState, renderState, type BuildState } from "./buildState"

const REBUILD_DEBOUNCE_MS = 400
const MAX_ERROR_DETAIL_CHARS = 2000

/**
 * Builds one project entry in the background, and rebuilds whenever its source
 * files change. What to run, which files count as source, and where the
 * artifact lands all come from the tool's PreviewerDefinition.
 *
 * Publishes a BuildState on every change. Builds never overlap: a change
 * during a build kills it and queues one follow-up run.
 */
export class BackgroundBuild implements vscode.Disposable {
  private readonly definition: PreviewerDefinition
  private readonly project: Project
  private readonly output: vscode.OutputChannel
  private readonly emitter = new vscode.EventEmitter<BuildState>()
  private readonly subscriptions: vscode.Disposable[] = []
  private readonly process = new BuildProcess()
  /** Where this entry's artifact lands; undefined if the tool cannot say. */
  private readonly artifactFile: string | undefined

  private currentState: BuildState = { type: "loading", generation: 0 }
  /** Bumped on every change and build start. A result is only published if its generation is still current. */
  private generation = 0
  private started = false
  private disposed = false
  private runRequested = false
  private draining = false
  private debounceTimer: ReturnType<typeof setTimeout> | undefined

  readonly onDidChange: vscode.Event<BuildState> = this.emitter.event

  constructor(definition: PreviewerDefinition, project: Project, output: vscode.OutputChannel) {
    this.definition = definition
    this.project = project
    this.output = output
    this.artifactFile = definition.artifactPath(project)
  }

  get state(): BuildState {
    return this.currentState
  }

  start(): void {
    if (this.disposed || this.started) {
      return
    }
    this.started = true
    this.watchProjectFiles()
    this.scheduleBuild(0)
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.runRequested = false
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = undefined
    }
    this.process.kill()
    for (const subscription of this.subscriptions) {
      subscription.dispose()
    }
    this.subscriptions.length = 0
    this.emitter.dispose()
  }

  // ---- Triggers ---------------------------------------------------------

  private watchProjectFiles(): void {
    const watcher = vscode.workspace.createFileSystemWatcher(
      new vscode.RelativePattern(this.project.root, "**/*"),
    )
    this.subscriptions.push(
      watcher,
      watcher.onDidChange((uri) => this.onProjectFileChanged(uri)),
      watcher.onDidCreate((uri) => this.onProjectFileChanged(uri)),
      watcher.onDidDelete((uri) => this.onProjectFileChanged(uri)),
      vscode.workspace.onDidSaveTextDocument((document) => this.onProjectFileChanged(document.uri)),
      vscode.workspace.onDidChangeTextDocument(() => this.refreshStaleFlag()),
      vscode.workspace.onDidGrantWorkspaceTrust(() => this.scheduleBuild(0)),
    )
  }

  private onProjectFileChanged(uri: vscode.Uri): void {
    if (this.definition.isSourceFile(this.project, uri.fsPath)) {
      this.scheduleBuild(REBUILD_DEBOUNCE_MS)
    }
  }

  /** Mark the current result obsolete now, and start a build after `delayMs` of quiet. */
  private scheduleBuild(delayMs: number): void {
    if (this.disposed) {
      return
    }
    // Invalidate an in-flight build immediately, not after the debounce delay;
    // otherwise it could publish an already-obsolete result.
    const generation = ++this.generation
    this.publish(generation, loadingState(generation, this.latestPayload()))

    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined
      this.requestRun()
    }, delayMs)
  }

  // ---- Run queue --------------------------------------------------------

  private requestRun(): void {
    if (this.disposed) {
      return
    }
    this.runRequested = true
    this.process.kill()
    if (!this.draining) {
      void this.drainRunQueue()
    }
  }

  /** Run builds one at a time until no further run has been requested. */
  private async drainRunQueue(): Promise<void> {
    this.draining = true
    try {
      while (this.runRequested && !this.disposed) {
        this.runRequested = false
        await this.runBuild()
      }
    } finally {
      this.draining = false
      if (this.runRequested && !this.disposed) {
        void this.drainRunQueue()
      }
    }
  }

  // ---- One build --------------------------------------------------------

  private async runBuild(): Promise<void> {
    const generation = ++this.generation
    const previousPayload = this.latestPayload()
    const isObsolete = () => generation !== this.generation || this.disposed
    const fail = (message: string) => {
      this.output.appendLine(message)
      this.publish(generation, errorState(generation, message, previousPayload))
    }

    this.publish(generation, loadingState(generation, previousPayload))

    if (!vscode.workspace.isTrusted) {
      fail(`This workspace is not trusted. Trust the workspace to run the project's ${this.definition.displayName} build.`)
      return
    }

    const plan = this.definition.planBuild(this.project)
    if (plan.kind === "failed") {
      fail(plan.message)
      return
    }

    const artifactFile = this.artifactFile
    if (!artifactFile) {
      fail("The entry file is outside the project, so its output path cannot be determined.")
      return
    }

    const projectRoot = this.project.root.fsPath
    const entryRelative = path.relative(projectRoot, this.project.entrypoint.fsPath)
    const artifactRelative = path.relative(projectRoot, artifactFile)

    const artifactBefore = await readFileStamp(artifactFile)
    if (isObsolete()) {
      return
    }

    const startedAtMs = Date.now()
    this.output.appendLine(`[generation ${generation}] ${[plan.executable, ...plan.args].join(" ")}`)
    const result = await this.process.run({
      executable: plan.executable,
      args: plan.args,
      cwd: plan.cwd,
      onOutput: (chunk) => this.output.append(chunk),
    })
    if (isObsolete() || result.interrupted) {
      return
    }
    if (result.exitCode !== 0) {
      const detail = result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`
      const message = `${this.definition.displayName} build failed for ${entryRelative}. ${lastChars(detail, MAX_ERROR_DETAIL_CHARS)}`
      const artifactAfter = await readFileStamp(artifactFile)
      if (isObsolete()) {
        return
      }
      const recovered = artifactProducedByRun(artifactBefore, artifactAfter, startedAtMs)
        ? await this.viewsThatCanRender(artifactFile)
        : undefined
      if (isObsolete()) {
        return
      }
      if (recovered) {
        this.output.appendLine(message)
        this.publish(generation, {
          ...errorState(generation, message, previousPayload),
          recovered: {
            viewIds: recovered.viewIds,
            payload: recovered.payload,
            stale: this.hasUnsavedSources() ? true : undefined,
          },
        })
        return
      }
      fail(message)
      return
    }

    const artifactAfter = await readFileStamp(artifactFile)
    if (isObsolete()) {
      return
    }
    if (!artifactAfter || !artifactProducedByRun(artifactBefore, artifactAfter, startedAtMs)) {
      fail(
        `The build exited successfully but did not produce a new ${artifactRelative}. ` +
          "The previous output was left unchanged and was not loaded.",
      )
      return
    }

    let payload: unknown
    try {
      payload = await this.definition.readArtifact(artifactFile)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      fail(`Could not read ${artifactRelative}: ${reason}`)
      return
    }
    if (isObsolete()) {
      return
    }

    this.output.appendLine(`[generation ${generation}] loaded ${artifactRelative}`)
    this.publish(generation, renderState(generation, payload, this.hasUnsavedSources()))
  }

  // ---- State ------------------------------------------------------------

  private hasUnsavedSources(): boolean {
    return vscode.workspace.textDocuments.some(
      (document) => document.isDirty && this.definition.isSourceFile(this.project, document.uri.fsPath),
    )
  }

  /** Keep a finished drawing's "stale" flag in step with unsaved edits. */
  private refreshStaleFlag(): void {
    const stale = this.hasUnsavedSources()
    if (this.currentState.type === "render") {
      if (Boolean(this.currentState.stale) === stale) {
        return
      }
      this.publish(this.currentState.generation, {
        ...this.currentState,
        stale: stale ? true : undefined,
      })
      return
    }
    const recovered = this.currentState.recovered
    if (this.currentState.type !== "error" || !recovered) {
      return
    }
    if (Boolean(recovered.stale) === stale) {
      return
    }
    this.publish(this.currentState.generation, {
      ...this.currentState,
      recovered: { ...recovered, stale: stale ? true : undefined },
    })
  }

  /** The newest artifact a view might still be drawing. */
  private latestPayload(): unknown {
    return this.currentState.recovered?.payload ?? this.currentState.payload
  }

  /**
   * Read a fresh artifact from a failed build and ask the tool which views can
   * still draw it. A throw, an empty list, or no hook means every view fails.
   */
  private async viewsThatCanRender(
    artifactFile: string,
  ): Promise<{ viewIds: readonly string[]; payload: unknown } | undefined> {
    const decide = this.definition.viewsAfterFailedBuild
    if (!decide) {
      return undefined
    }
    let payload: unknown
    try {
      payload = await this.definition.readArtifact(artifactFile)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.output.appendLine(`Could not read the failed build's output: ${reason}`)
      return undefined
    }
    let viewIds: readonly string[]
    try {
      viewIds = decide(payload)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      this.output.appendLine(`Could not decide which views survived the build: ${reason}`)
      return undefined
    }
    const known = new Set(this.definition.views.map((view) => view.id))
    const surviving = viewIds.filter((viewId) => known.has(viewId))
    if (surviving.length === 0 || payload === undefined) {
      return undefined
    }
    return { viewIds: surviving, payload }
  }

  /** Publish `next` unless a newer generation has superseded it. */
  private publish(generation: number, next: BuildState): void {
    if (this.disposed || generation !== this.generation) {
      return
    }
    this.currentState = next
    this.emitter.fire(next)
  }
}

function lastChars(value: string, max: number): string {
  return value.length <= max ? value : value.slice(value.length - max)
}
