import { createRequire } from "node:module"
import * as fs from "node:fs"
import * as path from "node:path"

const IGNORED_DIRECTORIES = new Set(["node_modules", "dist", "build", ".git", ".tscircuit"])

const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".txt",
  ".obj",
  ".kicad_mod",
  ".kicad_pcb",
  ".kicad_pro",
  ".kicad_sch",
  ".kicad_sym",
])

export interface FileStamp {
  mtimeMs: number
  ctimeMs: number
  size: number
  ino: number
}

export function supportedExtensionHost(
  platform = process.platform,
  arch = process.arch,
): boolean {
  const platformOk = platform === "linux" || platform === "darwin" || platform === "win32"
  const archOk = arch === "x64" || arch === "arm64"
  return platformOk && archOk
}

export function bundledBunRelativeName(platform = process.platform): "bun" | "bun.exe" {
  return platform === "win32" ? "bun.exe" : "bun"
}

/**
 * Resolve the extension-packaged Bun binary. On Unix, restore the executable
 * bit when the package extract dropped it. Does not download a runtime.
 */
export function resolveBundledBun(extensionPath: string): { path: string } | { message: string } {
  if (!supportedExtensionHost()) {
    return {
      message:
        `This extension host (${process.platform} ${process.arch}) has no bundled Bun. ` +
        "Supported hosts are Linux, macOS, and Windows on x64 or arm64.",
    }
  }

  const binaryName = bundledBunRelativeName()
  const bunPath = path.join(extensionPath, "bin", binaryName)
  if (!fs.existsSync(bunPath)) {
    return {
      message:
        `Bundled Bun was not found at ${bunPath}. ` +
        `Reinstall the platform package of this extension so it includes bin/${binaryName}.`,
    }
  }

  const metadataPath = path.join(extensionPath, "bin", "runtime.json")
  if (fs.existsSync(metadataPath)) {
    try {
      const metadata = JSON.parse(fs.readFileSync(metadataPath, "utf8")) as { vscodeTarget?: unknown }
      let os = process.platform === "win32" ? "win32" : process.platform
      if (os === "linux") {
        const report = process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined
        const header = report?.header
        if (header && !header.glibcVersionRuntime) os = "alpine"
      }
      const expected = `${os}-${process.arch}`
      if (metadata.vscodeTarget !== expected) {
        return { message: `Bundled Bun targets ${String(metadata.vscodeTarget)}, but this extension host requires ${expected}. Install the matching platform VSIX.` }
      }
    } catch {
      return { message: `Bundled Bun metadata is invalid at ${metadataPath}. Reinstall the platform package.` }
    }
  }

  if (process.platform !== "win32") {
    try {
      fs.accessSync(bunPath, fs.constants.X_OK)
    } catch {
      try {
        fs.chmodSync(bunPath, 0o755)
      } catch {
        return {
          message: `Bundled Bun at ${bunPath} is not executable and its permissions could not be repaired.`,
        }
      }
    }
  }

  return { path: bunPath }
}

export function isInsideDirectory(parent: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate))
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

export async function findNearestPackageDir(
  startDir: string,
  boundaryDir: string,
): Promise<string | undefined> {
  let current = path.resolve(startDir)
  const boundary = path.resolve(boundaryDir)
  if (!isInsideDirectory(boundary, current)) {
    return undefined
  }

  while (isInsideDirectory(boundary, current)) {
    const packageJson = path.join(current, "package.json")
    try {
      const stat = await fs.promises.stat(packageJson)
      if (stat.isFile()) {
        return current
      }
    } catch {
      // Keep walking toward the workspace boundary.
    }
    if (current === boundary) {
      break
    }
    const parent = path.dirname(current)
    if (parent === current) {
      break
    }
    current = parent
  }
  return undefined
}

export function resolveInside(root: string, relativeOrAbsolute: string): string | undefined {
  const absolute = path.resolve(root, relativeOrAbsolute)
  if (!isInsideDirectory(root, absolute)) {
    return undefined
  }
  return absolute
}

/**
 * Locate the project-local tscircuit package root and its cli.mjs.
 * Symlinks (including pnpm's node_modules layout) are resolved.
 */
export function resolveInstalledTscircuitCli(projectRoot: string): string | undefined {
  const packageJsonPath = path.join(projectRoot, "package.json")
  const candidates: string[] = []

  try {
    const require = createRequire(packageJsonPath)
    try {
      candidates.push(require.resolve("tscircuit/cli.mjs"))
    } catch {
      // Package exports may not expose cli.mjs; try the package root next.
    }
    try {
      const manifest = require.resolve("tscircuit/package.json")
      candidates.push(path.join(path.dirname(manifest), "cli.mjs"))
    } catch {
      // Package exports often hide package.json.
    }
    try {
      let dir = path.dirname(require.resolve("tscircuit"))
      while (true) {
        const manifest = path.join(dir, "package.json")
        if (fs.existsSync(manifest)) {
          const parsed = JSON.parse(fs.readFileSync(manifest, "utf8")) as { name?: unknown }
          if (parsed.name === "tscircuit") {
            candidates.push(path.join(dir, "cli.mjs"))
            break
          }
        }
        const parent = path.dirname(dir)
        if (parent === dir) break
        dir = parent
      }
    } catch {
      // Fall through to a direct node_modules lookup.
    }
  } catch {
    // createRequire throws when package.json cannot be loaded as a module parent.
  }

  candidates.push(path.join(projectRoot, "node_modules", "tscircuit", "cli.mjs"))

  for (const candidate of candidates) {
    try {
      const resolved = fs.realpathSync(candidate)
      if (fs.statSync(resolved).isFile()) {
        return resolved
      }
    } catch {
      // Try the next candidate.
    }
  }
  return undefined
}

/**
 * Match @tscircuit/cli getCircuitJsonOutputDirName: dist/<path-without-tsx-suffix>/circuit.json.
 * `.circuit` and `.board` suffixes immediately before `.tsx` are removed.
 */
export function circuitJsonOutputRelative(entrypointRelative: string): string {
  const normalized = entrypointRelative.replace(/\\/g, "/")
  const lower = normalized.toLowerCase()
  if (lower === "circuit.json" || lower.endsWith("/circuit.json")) {
    const directory = path.posix.dirname(normalized)
    return path.join(directory, "circuit.json")
  }
  const outputDir = normalized
    .replace(/(\.board|\.circuit)?\.tsx$/, "")
    .replace(/\.circuit\.json$/, "")
  return path.join(outputDir, "circuit.json").replace(/\\/g, path.sep).replace(/\//g, path.sep)
}

export function circuitJsonAbsolute(projectRoot: string, entrypointAbsolute: string): string | undefined {
  const relativeEntrypoint = path.relative(projectRoot, entrypointAbsolute)
  if (relativeEntrypoint.startsWith("..") || path.isAbsolute(relativeEntrypoint)) {
    return undefined
  }
  const outputRelative = path.join("dist", circuitJsonOutputRelative(relativeEntrypoint))
  const absolute = path.resolve(projectRoot, outputRelative)
  if (!isInsideDirectory(path.join(projectRoot, "dist"), absolute)) {
    return undefined
  }
  return absolute
}

export function isIgnoredProjectRelative(relativePath: string): boolean {
  if (relativePath === "" || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return true
  }
  const parts = relativePath.split(/[/\\]/)
  return parts.some((part) => IGNORED_DIRECTORIES.has(part))
}

export function isRelevantSourcePath(projectRoot: string, filePath: string): boolean {
  const relative = path.relative(projectRoot, filePath)
  if (isIgnoredProjectRelative(relative)) {
    return false
  }
  return SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

/**
 * Accept circuit.json only when this run created or replaced it.
 * A pre-existing file with the same mtime, ctime, size, and inode is rejected.
 * Nothing is deleted to force that distinction.
 */
export function artifactProducedByRun(
  before: FileStamp | undefined,
  after: FileStamp | undefined,
  startedAtMs: number,
): boolean {
  if (!after) {
    return false
  }
  if (!before) {
    const clockSkewMs = 2000
    return after.mtimeMs >= startedAtMs - clockSkewMs || after.ctimeMs >= startedAtMs - clockSkewMs
  }
  return (
    after.mtimeMs > before.mtimeMs ||
    after.ctimeMs > before.ctimeMs ||
    after.size !== before.size ||
    after.ino !== before.ino
  )
}

export async function readFileStamp(filePath: string): Promise<FileStamp | undefined> {
  try {
    const stat = await fs.promises.lstat(filePath)
    if (stat.isSymbolicLink() || !stat.isFile()) {
      return undefined
    }
    return {
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
      size: stat.size,
      ino: stat.ino,
    }
  } catch {
    return undefined
  }
}
