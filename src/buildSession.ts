import { spawn, type ChildProcess } from "node:child_process"
import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import type { Project } from "./project"
import {
  artifactProducedByRun,
  circuitJsonAbsolute,
  isRelevantSourcePath,
  readFileStamp,
  resolveBundledBun,
  type FileStamp,
} from "./runtime"

export interface BuildState {
  type: "loading" | "render" | "error"
  generation: number
  circuitJson?: unknown[]
  message?: string
  stale?: boolean
}

const REBUILD_DEBOUNCE_MS = 400
const KILL_GRACE_MS = 3000
const MAX_LOG_CHARS = 200_000
const MAX_CIRCUIT_BYTES = 64 * 1024 * 1024

interface SessionKey {
  root: string
  entrypoint: string
}

const sharedSessions = new Map<string, BuildSession>()

function sessionKey(project: Project): string {
  return `${project.root.toString()}\n${project.entrypoint.toString()}`
}

/**
 * Return the shared session for a project entrypoint.
 * Each caller must call release() when its panel closes.
 * The session is disposed after the last release.
 */
export function acquireBuildSession(
  project: Project,
  context: vscode.ExtensionContext,
  output: vscode.OutputChannel,
): BuildSession {
  const key = sessionKey(project)
  let session = sharedSessions.get(key)
  if (!session || session.disposed) {
    session = new BuildSession(project, context, output)
    sharedSessions.set(key, session)
  }
  session.retain()
  return session
}

export class BuildSession implements vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<BuildState>()
  private readonly subscriptions: vscode.Disposable[] = []
  private readonly project: Project
  private readonly context: vscode.ExtensionContext
  private readonly output: vscode.OutputChannel
  private readonly outputFile: string | undefined

  private stateValue: BuildState = { type: "loading", generation: 0 }
  private generation = 0
  private users = 0
  private started = false
  private disposedFlag = false
  private wantsRun = false
  private draining = false
  private debounceTimer: ReturnType<typeof setTimeout> | undefined
  private killTimer: ReturnType<typeof setTimeout> | undefined
  private child: ChildProcess | undefined

  readonly onDidChange: vscode.Event<BuildState> = this.emitter.event

  constructor(
    project: Project,
    context: vscode.ExtensionContext,
    output: vscode.OutputChannel,
  ) {
    this.project = project
    this.context = context
    this.output = output
    this.outputFile = circuitJsonAbsolute(project.root.fsPath, project.entrypoint.fsPath)
  }

  get state(): BuildState {
    return this.stateValue
  }

  get disposed(): boolean {
    return this.disposedFlag
  }

  retain(): void {
    if (!this.disposedFlag) {
      this.users += 1
    }
  }

  /**
   * Drop one shared user. Disposes the session when none remain.
   */
  release(): void {
    if (this.disposedFlag) {
      return
    }
    this.users = Math.max(0, this.users - 1)
    if (this.users === 0) {
      this.dispose()
    }
  }

  start(): void {
    if (this.disposedFlag || this.started) {
      return
    }
    this.started = true
    this.attachWatchers()
    this.schedule(0)
  }

  dispose(): void {
    if (this.disposedFlag) {
      return
    }
    this.disposedFlag = true
    this.users = 0
    this.wantsRun = false
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
      this.debounceTimer = undefined
    }
    this.killChild()
    for (const subscription of this.subscriptions) {
      subscription.dispose()
    }
    this.subscriptions.length = 0
    this.emitter.dispose()
    const key = sessionKey(this.project)
    if (sharedSessions.get(key) === this) {
      sharedSessions.delete(key)
    }
  }

  private attachWatchers(): void {
    const pattern = new vscode.RelativePattern(
      this.project.root,
      "**/*",
    )
    const watcher = vscode.workspace.createFileSystemWatcher(pattern)
    this.subscriptions.push(watcher)
    this.subscriptions.push(watcher.onDidChange((uri) => this.onProjectFile(uri)))
    this.subscriptions.push(watcher.onDidCreate((uri) => this.onProjectFile(uri)))
    this.subscriptions.push(watcher.onDidDelete((uri) => this.onProjectFile(uri)))
    this.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => {
      this.onProjectFile(document.uri)
    }))
    this.subscriptions.push(vscode.workspace.onDidChangeTextDocument(() => {
      this.refreshDirtyFlag()
    }))
    this.subscriptions.push(vscode.workspace.onDidGrantWorkspaceTrust(() => {
      this.schedule(0)
    }))
  }

  private onProjectFile(uri: vscode.Uri): void {
    if (!isRelevantSourcePath(this.project.root.fsPath, uri.fsPath)) {
      return
    }
    this.schedule(REBUILD_DEBOUNCE_MS)
  }

  private schedule(delayMs: number): void {
    if (this.disposedFlag) {
      return
    }
    // Invalidate an in-flight build as soon as a file changes, not after the
    // debounce delay; otherwise it can publish an already-obsolete result.
    const generation = ++this.generation
    const previous = this.stateValue.circuitJson
    this.publish(generation, {
      type: "loading",
      generation,
      circuitJson: previous,
      stale: previous ? true : undefined,
    })
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer)
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined
      this.requestRun()
    }, delayMs)
  }

  private requestRun(): void {
    if (this.disposedFlag) {
      return
    }
    this.wantsRun = true
    if (this.child) {
      this.killChild()
    }
    if (!this.draining) {
      void this.drain()
    }
  }

  private async drain(): Promise<void> {
    this.draining = true
    try {
      while (this.wantsRun && !this.disposedFlag) {
        this.wantsRun = false
        await this.execute()
      }
    } finally {
      this.draining = false
      if (this.wantsRun && !this.disposedFlag) {
        void this.drain()
      }
    }
  }

  private async execute(): Promise<void> {
    const generation = ++this.generation
    const priorJson = this.stateValue.circuitJson
    this.publish(generation, {
      type: "loading",
      generation,
      circuitJson: priorJson,
      stale: priorJson ? true : undefined,
    })

    if (!vscode.workspace.isTrusted) {
      this.publish(generation, {
        type: "error",
        generation,
        message: "This workspace is not trusted. Trust the workspace to run the project's tscircuit build.",
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    const bun = resolveBundledBun(this.context.extensionPath)
    if ("message" in bun) {
      this.output.appendLine(bun.message)
      this.publish(generation, {
        type: "error",
        generation,
        message: bun.message,
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    if (!this.outputFile) {
      const message = "The entry file is outside the project, so its circuit.json path cannot be determined."
      this.output.appendLine(message)
      this.publish(generation, {
        type: "error",
        generation,
        message,
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    const entryRelative = path.relative(this.project.root.fsPath, this.project.entrypoint.fsPath)
    const outputRelative = path.relative(this.project.root.fsPath, this.outputFile)
    let before: FileStamp | undefined
    try {
      before = await readFileStamp(this.outputFile)
    } catch {
      before = undefined
    }
    if (generation !== this.generation || this.disposedFlag) {
      return
    }

    const startedAtMs = Date.now()
    this.output.appendLine(
      `[generation ${generation}] ${bun.path} ${this.project.cliPath} build ${entryRelative}`,
    )

    const outcome = await this.spawnBuild(bun.path, entryRelative)
    if (generation !== this.generation || this.disposedFlag || outcome.superseded) {
      return
    }
    if (outcome.code !== 0) {
      const detail = outcome.stderr.trim() || outcome.stdout.trim() || `exit code ${outcome.code}`
      const message = `tscircuit build failed for ${entryRelative}. ${truncate(detail, 2000)}`
      this.output.appendLine(message)
      this.publish(generation, {
        type: "error",
        generation,
        message,
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    const after = await readFileStamp(this.outputFile)
    if (generation !== this.generation || this.disposedFlag) {
      return
    }
    if (!after || !artifactProducedByRun(before, after, startedAtMs)) {
      const message =
        `The build exited successfully but did not produce a new ${outputRelative}. ` +
        "The previous circuit file was left unchanged and was not loaded."
      this.output.appendLine(message)
      this.publish(generation, {
        type: "error",
        generation,
        message,
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    let circuitJson: unknown[]
    try {
      circuitJson = await readCircuitJson(this.outputFile)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      const message = `Could not read ${outputRelative}: ${reason}`
      this.output.appendLine(message)
      this.publish(generation, {
        type: "error",
        generation,
        message,
        circuitJson: priorJson,
        stale: priorJson ? true : undefined,
      })
      return
    }

    if (generation !== this.generation || this.disposedFlag) {
      return
    }
    this.output.appendLine(`[generation ${generation}] loaded ${outputRelative}`)
    this.publish(generation, {
      type: "render",
      generation,
      circuitJson,
      stale: this.hasDirtySources() ? true : undefined,
    })
  }

  private spawnBuild(
    bunPath: string,
    entryRelative: string,
  ): Promise<{ code: number; stdout: string; stderr: string; superseded: boolean }> {
    return new Promise((resolve) => {
      const child = spawn(bunPath, [this.project.cliPath, "build", entryRelative], {
        cwd: this.project.root.fsPath,
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      })
      this.child = child

      let stdout = ""
      let stderr = ""
      let settled = false
      const finish = (code: number, superseded: boolean) => {
        if (settled) {
          return
        }
        settled = true
        if (this.child === child) {
          this.child = undefined
        }
        if (this.killTimer) {
          clearTimeout(this.killTimer)
          this.killTimer = undefined
        }
        resolve({ code, stdout, stderr, superseded })
      }

      child.stdout?.setEncoding("utf8")
      child.stderr?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        stdout = appendCapped(stdout, chunk)
        this.output.append(chunk)
      })
      child.stderr?.on("data", (chunk: string) => {
        stderr = appendCapped(stderr, chunk)
        this.output.append(chunk)
      })
      child.on("error", (error) => {
        stderr = appendCapped(stderr, error.message)
        this.output.appendLine(error.message)
        finish(1, false)
      })
      child.on("close", (code, signal) => {
        const interrupted = this.disposedFlag || signal !== null || code === null
        finish(code ?? 1, interrupted)
      })
    })
  }

  private killChild(): void {
    const child = this.child
    if (!child || child.killed) {
      return
    }
    const pid = child.pid
    if (process.platform !== "win32" && pid) {
      try {
        process.kill(-pid, "SIGTERM")
      } catch {
        child.kill("SIGTERM")
      }
    } else {
      child.kill()
    }
    if (this.killTimer) {
      clearTimeout(this.killTimer)
    }
    this.killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        if (process.platform !== "win32" && pid) {
          try {
            process.kill(-pid, "SIGKILL")
          } catch {
            child.kill("SIGKILL")
          }
        } else {
          child.kill("SIGKILL")
        }
      }
    }, KILL_GRACE_MS)
  }

  private hasDirtySources(): boolean {
    return vscode.workspace.textDocuments.some((document) => {
      return document.isDirty && isRelevantSourcePath(this.project.root.fsPath, document.uri.fsPath)
    })
  }

  private refreshDirtyFlag(): void {
    if (this.stateValue.type !== "render") {
      return
    }
    const stale = this.hasDirtySources()
    if (Boolean(this.stateValue.stale) === stale) {
      return
    }
    this.publish(this.stateValue.generation, {
      ...this.stateValue,
      stale: stale ? true : undefined,
    })
  }

  private publish(generation: number, next: BuildState): void {
    if (this.disposedFlag || generation !== this.generation) {
      return
    }
    this.stateValue = next
    this.emitter.fire(next)
  }
}

async function readCircuitJson(filePath: string): Promise<unknown[]> {
  const stat = await fs.lstat(filePath)
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error("circuit.json must be a regular file inside dist.")
  }
  if (stat.size > MAX_CIRCUIT_BYTES) {
    throw new Error("circuit.json is larger than 64 MB.")
  }
  const raw = await fs.readFile(filePath, "utf8")
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) {
    throw new Error("circuit.json must be a JSON array.")
  }
  return parsed
}

function appendCapped(current: string, chunk: string): string {
  const next = current + chunk
  if (next.length <= MAX_LOG_CHARS) {
    return next
  }
  return next.slice(next.length - MAX_LOG_CHARS)
}

function truncate(value: string, max: number): string {
  if (value.length <= max) {
    return value
  }
  return value.slice(value.length - max)
}
