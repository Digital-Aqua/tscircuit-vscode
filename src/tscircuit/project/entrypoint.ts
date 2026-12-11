import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import { isFile, resolveInside } from "../../previewer/project/paths"

const EXPLICIT_ENTRY_EXTENSIONS = new Set([".tsx", ".ts", ".jsx"])

export type EntrypointResolution =
  /** The entry file to build. */
  | { kind: "found"; path: string }
  /** Several equally good TSX files exist; the caller must ask the user. */
  | { kind: "choose"; candidates: string[] }
  | { kind: "failed"; message: string }

type ConfiguredEntrypoint =
  | { kind: "none" }
  | { kind: "found"; path: string }
  | { kind: "failed"; message: string }

/**
 * Decide which file to build, in this order:
 *  1. `anchor` itself, when the caller explicitly chose it as the entry.
 *  2. `mainEntrypoint` in the project's tscircuit.config.json.
 *  3. `index.tsx` at the project root.
 *  4. The only TSX file in the project, or a choice between several.
 *
 * Never shows UI; the caller reports `failed` and handles `choose`.
 */
export async function resolveEntrypoint(
  projectRoot: string,
  anchor: vscode.Uri,
  anchorIsExplicitEntry: boolean,
): Promise<EntrypointResolution> {
  if (anchorIsExplicitEntry) {
    const explicit = await explicitEntrypoint(projectRoot, anchor)
    if (explicit) {
      return { kind: "found", path: explicit }
    }
  }

  const configured = await configuredEntrypoint(projectRoot)
  if (configured.kind !== "none") {
    return configured
  }

  const indexPath = path.join(projectRoot, "index.tsx")
  if (await isFile(indexPath)) {
    return { kind: "found", path: indexPath }
  }

  return findTsxCandidates(projectRoot)
}

async function explicitEntrypoint(projectRoot: string, anchor: vscode.Uri): Promise<string | undefined> {
  const extension = path.extname(anchor.fsPath).toLowerCase()
  if (!EXPLICIT_ENTRY_EXTENSIONS.has(extension)) {
    return undefined
  }
  const inside = resolveInside(projectRoot, anchor.fsPath)
  if (!inside || !(await isFile(inside))) {
    return undefined
  }
  return inside
}

async function configuredEntrypoint(projectRoot: string): Promise<ConfiguredEntrypoint> {
  const configPath = path.join(projectRoot, "tscircuit.config.json")
  let raw: string
  try {
    raw = await fs.readFile(configPath, "utf8")
  } catch {
    return { kind: "none" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return {
      kind: "failed",
      message: `${configPath} is not valid JSON. Fix mainEntrypoint in that file, or remove the file to use index.tsx.`,
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      kind: "failed",
      message: `${configPath} must be a JSON object with an optional mainEntrypoint string.`,
    }
  }

  const mainEntrypoint = (parsed as { mainEntrypoint?: unknown }).mainEntrypoint
  if (mainEntrypoint === undefined) {
    return { kind: "none" }
  }
  if (typeof mainEntrypoint !== "string" || mainEntrypoint.trim() === "") {
    return {
      kind: "failed",
      message: `mainEntrypoint in ${configPath} must be a path to a source file inside the project.`,
    }
  }

  const resolved = resolveInside(projectRoot, mainEntrypoint)
  if (!resolved) {
    return {
      kind: "failed",
      message: `mainEntrypoint "${mainEntrypoint}" points outside ${projectRoot}. Use a path inside the project.`,
    }
  }
  if (!(await isFile(resolved))) {
    return {
      kind: "failed",
      message: `mainEntrypoint "${mainEntrypoint}" was not found in ${projectRoot}. Create that file or update tscircuit.config.json.`,
    }
  }
  return { kind: "found", path: resolved }
}

async function findTsxCandidates(projectRoot: string): Promise<EntrypointResolution> {
  const matches = await vscode.workspace.findFiles(
    new vscode.RelativePattern(vscode.Uri.file(projectRoot), "**/*.tsx"),
    "{**/node_modules/**,**/dist/**,**/.git/**}",
  )
  const files = matches
    .map((file) => file.fsPath)
    .filter((filePath) => resolveInside(projectRoot, filePath) === path.resolve(filePath))
    .sort((a, b) => a.localeCompare(b))

  if (files.length === 0) {
    return {
      kind: "failed",
      message: `No index.tsx or other TSX entry file was found in ${projectRoot}. Add index.tsx or set mainEntrypoint in tscircuit.config.json.`,
    }
  }
  if (files.length === 1) {
    return { kind: "found", path: files[0] }
  }
  return { kind: "choose", candidates: files }
}
