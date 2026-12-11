import { spawn, type ChildProcess } from "node:child_process"

const KILL_GRACE_MS = 3000
const MAX_CAPTURED_CHARS = 200_000

export interface BuildProcessRequest {
  executable: string
  args: string[]
  cwd: string
  /** Called with every chunk of stdout/stderr as it arrives. */
  onOutput: (chunk: string) => void
}

export interface BuildProcessResult {
  exitCode: number
  stdout: string
  stderr: string
  /** True when the process was ended by a signal rather than exiting on its own. */
  interrupted: boolean
}

/**
 * Runs one external build command at a time and can kill it.
 *
 * The child is started in its own process group (on Unix) so that the tool's
 * helper processes die with it. It gets SIGTERM first, then SIGKILL after a
 * grace period.
 */
export class BuildProcess {
  private child: ChildProcess | undefined
  private killTimer: ReturnType<typeof setTimeout> | undefined

  get running(): boolean {
    return this.child !== undefined
  }

  run(request: BuildProcessRequest): Promise<BuildProcessResult> {
    return new Promise((resolve) => {
      const child = spawn(request.executable, request.args, {
        cwd: request.cwd,
        shell: false,
        windowsHide: true,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: process.env,
      })
      this.child = child

      let stdout = ""
      let stderr = ""
      let finished = false

      const finish = (exitCode: number, interrupted: boolean) => {
        if (finished) return
        finished = true
        if (this.child === child) {
          this.child = undefined
        }
        this.clearKillTimer()
        resolve({ exitCode, stdout, stderr, interrupted })
      }

      child.stdout?.setEncoding("utf8")
      child.stderr?.setEncoding("utf8")
      child.stdout?.on("data", (chunk: string) => {
        stdout = keepTail(stdout + chunk)
        request.onOutput(chunk)
      })
      child.stderr?.on("data", (chunk: string) => {
        stderr = keepTail(stderr + chunk)
        request.onOutput(chunk)
      })
      child.on("error", (error) => {
        stderr = keepTail(stderr + error.message)
        request.onOutput(error.message + "\n")
        finish(1, false)
      })
      child.on("close", (code, signal) => {
        finish(code ?? 1, signal !== null || code === null)
      })
    })
  }

  /** Ask the running process to stop. Does nothing when idle. */
  kill(): void {
    const child = this.child
    if (!child || child.killed) {
      return
    }
    const pid = child.pid
    signalProcessTree(child, pid, "SIGTERM")

    this.clearKillTimer()
    this.killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        signalProcessTree(child, pid, "SIGKILL")
      }
    }, KILL_GRACE_MS)
  }

  private clearKillTimer(): void {
    if (this.killTimer) {
      clearTimeout(this.killTimer)
      this.killTimer = undefined
    }
  }
}

function signalProcessTree(child: ChildProcess, pid: number | undefined, signal: "SIGTERM" | "SIGKILL"): void {
  if (process.platform === "win32" || !pid) {
    child.kill(signal)
    return
  }
  try {
    process.kill(-pid, signal)
  } catch {
    child.kill(signal)
  }
}

function keepTail(text: string): string {
  return text.length <= MAX_CAPTURED_CHARS ? text : text.slice(text.length - MAX_CAPTURED_CHARS)
}
