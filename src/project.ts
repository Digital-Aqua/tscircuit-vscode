import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import {
  findNearestPackageDir,
  resolveInside,
  resolveInstalledTscircuitCli,
} from "./runtime"

export interface Project {
  root: vscode.Uri
  entrypoint: vscode.Uri
  cliPath: string
}

const EXPLICIT_ENTRY_EXTENSIONS = new Set([".tsx", ".ts", ".jsx"])

/**
 * Resolve the tscircuit project for a workspace file or folder.
 * The URI identifies the project. Set explicitEntry only for a file explicitly
 * chosen by the caller; an active imported component is not an entrypoint.
 * Returns undefined when the user cancels a pick or the project cannot be resolved.
 */
export async function resolveProject(uri?: vscode.Uri, explicitEntry = false): Promise<Project | undefined> {
  if (!vscode.workspace.isTrusted) {
    await vscode.window.showErrorMessage(
      "This workspace is not trusted. Trust the workspace before resolving or building a tscircuit project.",
    )
    return undefined
  }

  const anchor = uri ?? (await soleWorkspaceFolder())
  if (!anchor) {
    return undefined
  }

  const located = await locateInstalledTscircuitProject(anchor)
  if (!located.ok) {
    if (located.reason === "outside-workspace") {
      await vscode.window.showErrorMessage(
        "Open the tscircuit project as a workspace folder, then run the preview from a file inside that folder.",
      )
    } else if (located.reason === "unreadable") {
      await vscode.window.showErrorMessage(`Cannot read ${anchor.fsPath}.`)
    } else if (located.reason === "no-package") {
      await vscode.window.showErrorMessage(
        `No package.json was found between ${located.startDir} and ${located.boundary}. Open a folder that contains the tscircuit project.`,
      )
    } else {
      await vscode.window.showErrorMessage(
        `No local tscircuit CLI was found in ${located.packageDir ?? anchor.fsPath}. Install the tscircuit package in that project (its cli.mjs is required) and try again.`,
      )
    }
    return undefined
  }

  const entrypoint = await resolveEntrypoint(located.packageDir, anchor, explicitEntry)
  if (!entrypoint) {
    return undefined
  }

  return {
    root: vscode.Uri.file(located.packageDir),
    entrypoint: vscode.Uri.file(entrypoint),
    cliPath: located.cliPath,
  }
}

type InstalledProjectHit = {
  ok: true
  packageDir: string
  cliPath: string
}

type InstalledProjectMiss = {
  ok: false
  reason: "outside-workspace" | "unreadable" | "no-package" | "no-cli"
  startDir?: string
  boundary?: string
  packageDir?: string
}

/**
 * The same project walk the preview uses: a file or folder inside a workspace
 * whose nearest package.json has the local tscircuit CLI installed.
 * Silent: callers decide whether to report a miss.
 */
export async function locateInstalledTscircuitProject(anchor: vscode.Uri): Promise<InstalledProjectHit | InstalledProjectMiss> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(anchor)
  if (!workspaceFolder) {
    return { ok: false, reason: "outside-workspace" }
  }

  const startDir = await directoryFor(anchor)
  if (!startDir) {
    return { ok: false, reason: "unreadable" }
  }

  const boundary = workspaceFolder.uri.fsPath
  const packageDir = await findNearestPackageDir(startDir, boundary)
  if (!packageDir) {
    return { ok: false, reason: "no-package", startDir, boundary }
  }

  const cliPath = resolveInstalledTscircuitCli(packageDir)
  if (!cliPath) {
    return { ok: false, reason: "no-cli", packageDir }
  }

  return { ok: true, packageDir, cliPath }
}

async function soleWorkspaceFolder(): Promise<vscode.Uri | undefined> {
  const folders = vscode.workspace.workspaceFolders
  if (!folders || folders.length === 0) {
    await vscode.window.showErrorMessage(
      "Open a workspace folder that contains a tscircuit project before starting a preview.",
    )
    return undefined
  }
  if (folders.length > 1) {
    await vscode.window.showErrorMessage(
      "Several workspace folders are open. Run the preview from a file inside the tscircuit project you want to build.",
    )
    return undefined
  }
  return folders[0].uri
}

async function directoryFor(uri: vscode.Uri): Promise<string | undefined> {
  try {
    const stat = await fs.stat(uri.fsPath)
    return stat.isDirectory() ? uri.fsPath : path.dirname(uri.fsPath)
  } catch {
    return undefined
  }
}

async function resolveEntrypoint(projectRoot: string, anchor: vscode.Uri, explicitEntry: boolean): Promise<string | undefined> {
  const explicit = explicitEntry ? await explicitEntrypoint(projectRoot, anchor) : undefined
  if (explicit) {
    return explicit
  }

  const configured = await configuredEntrypoint(projectRoot)
  if (configured === "missing") {
    return undefined
  }
  if (configured) {
    return configured
  }

  const indexPath = path.join(projectRoot, "index.tsx")
  try {
    const stat = await fs.stat(indexPath)
    if (stat.isFile()) {
      return indexPath
    }
  } catch {
    // Fall through to a file pick.
  }

  return pickEntrypoint(projectRoot)
}

async function explicitEntrypoint(projectRoot: string, anchor: vscode.Uri): Promise<string | undefined> {
  const extension = path.extname(anchor.fsPath).toLowerCase()
  if (!EXPLICIT_ENTRY_EXTENSIONS.has(extension)) {
    return undefined
  }
  const inside = resolveInside(projectRoot, anchor.fsPath)
  if (!inside) {
    return undefined
  }
  try {
    const stat = await fs.stat(inside)
    return stat.isFile() ? inside : undefined
  } catch {
    return undefined
  }
}

async function configuredEntrypoint(projectRoot: string): Promise<string | "missing" | undefined> {
  const configPath = path.join(projectRoot, "tscircuit.config.json")
  let raw: string
  try {
    raw = await fs.readFile(configPath, "utf8")
  } catch {
    return undefined
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    await vscode.window.showErrorMessage(
      `${configPath} is not valid JSON. Fix mainEntrypoint in that file, or remove the file to use index.tsx.`,
    )
    return "missing"
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    await vscode.window.showErrorMessage(
      `${configPath} must be a JSON object with an optional mainEntrypoint string.`,
    )
    return "missing"
  }

  const mainEntrypoint = (parsed as { mainEntrypoint?: unknown }).mainEntrypoint
  if (mainEntrypoint === undefined) {
    return undefined
  }
  if (typeof mainEntrypoint !== "string" || mainEntrypoint.trim() === "") {
    await vscode.window.showErrorMessage(
      `mainEntrypoint in ${configPath} must be a path to a source file inside the project.`,
    )
    return "missing"
  }

  const resolved = resolveInside(projectRoot, mainEntrypoint)
  if (!resolved) {
    await vscode.window.showErrorMessage(
      `mainEntrypoint "${mainEntrypoint}" points outside ${projectRoot}. Use a path inside the project.`,
    )
    return "missing"
  }
  try {
    const stat = await fs.stat(resolved)
    if (!stat.isFile()) {
      throw new Error("not a file")
    }
  } catch {
    await vscode.window.showErrorMessage(
      `mainEntrypoint "${mainEntrypoint}" was not found in ${projectRoot}. Create that file or update tscircuit.config.json.`,
    )
    return "missing"
  }
  return resolved
}

async function pickEntrypoint(projectRoot: string): Promise<string | undefined> {
  const matches = await vscode.workspace.findFiles(
    new vscode.RelativePattern(vscode.Uri.file(projectRoot), "**/*.tsx"),
    "{**/node_modules/**,**/dist/**,**/.git/**}",
  )
  const files = matches
    .map((file) => file.fsPath)
    .filter((filePath) => resolveInside(projectRoot, filePath) === path.resolve(filePath))
    .sort((a, b) => a.localeCompare(b))

  if (files.length === 0) {
    await vscode.window.showErrorMessage(
      `No index.tsx or other TSX entry file was found in ${projectRoot}. Add index.tsx or set mainEntrypoint in tscircuit.config.json.`,
    )
    return undefined
  }
  if (files.length === 1) {
    return files[0]
  }

  const picked = await vscode.window.showQuickPick(
    files.map((filePath) => ({
      label: path.relative(projectRoot, filePath) || path.basename(filePath),
      description: projectRoot,
      filePath,
    })),
    {
      title: "Select a tscircuit entry file",
      placeHolder: "Neither mainEntrypoint nor index.tsx was found",
    },
  )
  return picked?.filePath
}

/**
 * True for a .tsx file inside a trusted workspace project that has the
 * tscircuit CLI installed. Does not prompt or report errors.
 */
export async function isTscircuitProjectFile(uri: vscode.Uri | undefined): Promise<boolean> {
  if (!uri || uri.scheme !== "file") return false
  if (path.extname(uri.fsPath).toLowerCase() !== ".tsx") return false
  if (!vscode.workspace.isTrusted) return false
  try {
    const stat = await fs.stat(uri.fsPath)
    if (!stat.isFile()) return false
  } catch {
    return false
  }
  const located = await locateInstalledTscircuitProject(uri)
  return located.ok
}
