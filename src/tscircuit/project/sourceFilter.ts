import * as path from "node:path"

/** Directories whose changes never trigger a rebuild (mostly build output). */
const IGNORED_DIRECTORIES = new Set(["node_modules", "dist", "build", ".git", ".tscircuit"])

/** File types a tscircuit build can read. */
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

/** True when a change to `filePath` should trigger a rebuild of the project. */
export function isRelevantSourcePath(projectRoot: string, filePath: string): boolean {
  const relative = path.relative(projectRoot, filePath)
  if (isIgnoredProjectRelative(relative)) {
    return false
  }
  return SOURCE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

export function isIgnoredProjectRelative(relativePath: string): boolean {
  if (relativePath === "" || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return true
  }
  const parts = relativePath.split(/[/\\]/)
  return parts.some((part) => IGNORED_DIRECTORIES.has(part))
}
