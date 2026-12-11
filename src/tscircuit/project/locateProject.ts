import * as fs from "node:fs/promises"
import * as path from "node:path"
import * as vscode from "vscode"
import { findNearestDirectoryWithFile } from "../../previewer/project/paths"
import { resolveInstalledTscircuitCli } from "./tscircuitCli"

export interface LocatedProject {
  ok: true
  packageDir: string
  cliPath: string
}

export interface ProjectNotLocated {
  ok: false
  reason: "outside-workspace" | "unreadable" | "no-package" | "no-cli"
  startDir?: string
  boundary?: string
  packageDir?: string
}

/**
 * Find the tscircuit project a file or folder belongs to: the nearest
 * package.json inside the file's workspace folder, which must have the local
 * tscircuit CLI installed. Silent: callers decide whether to report a miss.
 */
export async function locateInstalledTscircuitProject(
  anchor: vscode.Uri,
): Promise<LocatedProject | ProjectNotLocated> {
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(anchor)
  if (!workspaceFolder) {
    return { ok: false, reason: "outside-workspace" }
  }

  const startDir = await directoryOf(anchor)
  if (!startDir) {
    return { ok: false, reason: "unreadable" }
  }

  const boundary = workspaceFolder.uri.fsPath
  const packageDir = await findNearestDirectoryWithFile("package.json", startDir, boundary)
  if (!packageDir) {
    return { ok: false, reason: "no-package", startDir, boundary }
  }

  const cliPath = resolveInstalledTscircuitCli(packageDir)
  if (!cliPath) {
    return { ok: false, reason: "no-cli", packageDir }
  }

  return { ok: true, packageDir, cliPath }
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

async function directoryOf(uri: vscode.Uri): Promise<string | undefined> {
  try {
    const stat = await fs.stat(uri.fsPath)
    return stat.isDirectory() ? uri.fsPath : path.dirname(uri.fsPath)
  } catch {
    return undefined
  }
}
