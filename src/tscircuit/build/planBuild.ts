import * as path from "node:path"
import type { BuildPlan } from "../../previewer/PreviewerDefinition"
import type { Project } from "../../previewer/project/Project"
import { resolveInstalledTscircuitCli } from "../project/tscircuitCli"
import { resolveBundledBun } from "./bundledBun"

/**
 * The build command: the extension's own Bun runs the project's installed
 * tscircuit CLI, `bun cli.mjs build <entry>`, from the project root.
 */
export function planBuild(extensionPath: string, project: Project): BuildPlan {
  const bun = resolveBundledBun(extensionPath)
  if ("message" in bun) {
    return { kind: "failed", message: bun.message }
  }

  const cliPath = resolveInstalledTscircuitCli(project.root.fsPath)
  if (!cliPath) {
    return {
      kind: "failed",
      message: `No local tscircuit CLI was found in ${project.root.fsPath}. Install the tscircuit package in that project (its cli.mjs is required) and try again.`,
    }
  }

  const entryRelative = path.relative(project.root.fsPath, project.entrypoint.fsPath)
  return {
    kind: "ready",
    executable: bun.path,
    args: [cliPath, "build", entryRelative],
    cwd: project.root.fsPath,
  }
}
