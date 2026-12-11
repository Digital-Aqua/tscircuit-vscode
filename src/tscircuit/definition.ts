import * as path from "node:path"
import type * as vscode from "vscode"
import type { PreviewerDefinition } from "../previewer/PreviewerDefinition"
import { circuitJsonAbsolute, readCircuitJson } from "./build/circuitArtifact"
import { viewsAfterFailedBuild } from "./build/viewsAfterFailedBuild"
import { planBuild } from "./build/planBuild"
import { isTscircuitProjectFile } from "./project/locateProject"
import { resolveProject } from "./project/resolveProject"
import { isRelevantSourcePath } from "./project/sourceFilter"
import { TSCIRCUIT_VIEWS } from "./views"

/**
 * Everything tscircuit-specific about the previewer: which files are source,
 * how a project and its entry are found, how to build, and what the build writes.
 * `extensionPath` is where the packaged Bun runtime lives.
 */
export function createTscircuitDefinition(extensionPath: string): PreviewerDefinition {
  return {
    id: "tscircuit",
    displayName: "tscircuit",
    views: TSCIRCUIT_VIEWS,
    webview: {
      bundleDirectory: ["out", "webview"],
      // The 3D viewer loads its Manifold runtime and model assets from these CDNs.
      allowedOrigins: {
        script: ["https://cdn.jsdelivr.net"],
        image: ["https://cdn.jsdelivr.net", "https://unpkg.com"],
        font: ["https://cdn.jsdelivr.net", "https://unpkg.com"],
        connect: ["https://cdn.jsdelivr.net", "https://unpkg.com", "https://raw.githubusercontent.com"],
      },
    },

    isPreviewableFile: (uri) => uri.scheme === "file" && path.extname(uri.fsPath).toLowerCase() === ".tsx",
    isInProject: (uri: vscode.Uri) => isTscircuitProjectFile(uri),
    resolveProject,

    isSourceFile: (project, filePath) => isRelevantSourcePath(project.root.fsPath, filePath),
    planBuild: (project) => planBuild(extensionPath, project),
    artifactPath: (project) => circuitJsonAbsolute(project.root.fsPath, project.entrypoint.fsPath),
    readArtifact: readCircuitJson,
    viewsAfterFailedBuild,
  }
}
