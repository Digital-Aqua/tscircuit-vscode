import * as fs from "node:fs"
import * as path from "node:path"

/**
 * The Bun executable that runs the project's tscircuit CLI. It is staged into
 * `resources/bun/` at packaging time (see build/bun-runtime/) and shipped
 * inside the platform-specific VSIX. Nothing is downloaded at runtime.
 */

export function supportedExtensionHost(
  platform = process.platform,
  arch = process.arch,
): boolean {
  const platformOk = platform === "linux" || platform === "darwin" || platform === "win32"
  const archOk = arch === "x64" || arch === "arm64"
  return platformOk && archOk
}

export function bundledBunFileName(platform = process.platform): "bun" | "bun.exe" {
  return platform === "win32" ? "bun.exe" : "bun"
}

/**
 * Resolve the extension-packaged Bun binary. On Unix, restore the executable
 * bit when the package extract dropped it.
 */
export function resolveBundledBun(extensionPath: string): { path: string } | { message: string } {
  if (!supportedExtensionHost()) {
    return {
      message:
        `This extension host (${process.platform} ${process.arch}) has no bundled Bun. ` +
        "Supported hosts are Linux, macOS, and Windows on x64 or arm64.",
    }
  }

  const binaryName = bundledBunFileName()
  const bunDirectory = path.join(extensionPath, "resources", "bun")
  const bunPath = path.join(bunDirectory, binaryName)
  if (!fs.existsSync(bunPath)) {
    return {
      message:
        `Bundled Bun was not found at ${bunPath}. ` +
        `Reinstall the platform package of this extension so it includes resources/bun/${binaryName}.`,
    }
  }

  const targetProblem = checkStagedTarget(path.join(bunDirectory, "runtime.json"))
  if (targetProblem) {
    return { message: targetProblem }
  }

  if (process.platform !== "win32" && !ensureExecutable(bunPath)) {
    return {
      message: `Bundled Bun at ${bunPath} is not executable and its permissions could not be repaired.`,
    }
  }

  return { path: bunPath }
}

/** The VSIX target this host needs, in the same form as `vsce --target`. */
function hostTarget(): string {
  let os: string = process.platform
  if (os === "linux") {
    const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
    // No glibc version means musl, which VS Code calls "alpine".
    if (report?.header && !report.header.glibcVersionRuntime) os = "alpine"
  }
  return `${os}-${process.arch}`
}

/** Compare runtime.json (written when Bun was staged) with this host. Returns a problem, or undefined. */
function checkStagedTarget(metadataPath: string): string | undefined {
  if (!fs.existsSync(metadataPath)) {
    return undefined
  }
  try {
    const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8")) as { vscodeTarget?: unknown }
    const expected = hostTarget()
    if (metadata.vscodeTarget !== expected) {
      return `Bundled Bun targets ${String(metadata.vscodeTarget)}, but this extension host requires ${expected}. Install the matching platform VSIX.`
    }
    return undefined
  } catch {
    return `Bundled Bun metadata is invalid at ${metadataPath}. Reinstall the platform package.`
  }
}

function ensureExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.X_OK)
    return true
  } catch {
    try {
      fs.chmodSync(filePath, 0o755)
      return true
    } catch {
      return false
    }
  }
}
