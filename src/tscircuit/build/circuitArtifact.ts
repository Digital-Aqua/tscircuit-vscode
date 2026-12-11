import * as fs from "node:fs"
import * as path from "node:path"
import { isInsideDirectory } from "../../previewer/project/paths"
import type { CircuitJson } from "../circuitJson"

/**
 * The file a tscircuit build produces: `circuit.json` under the project's
 * `dist/`. (That `dist/` belongs to the tscircuit CLI, not to this extension's
 * own build output, which lives in `out/`.)
 */

const MAX_CIRCUIT_BYTES = 64 * 1024 * 1024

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

/** Absolute path of the circuit.json that building `entrypointAbsolute` writes, or undefined if the entry is outside the project. */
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

/** Read and sanity-check a circuit.json. Throws with a user-readable message. */
export async function readCircuitJson(filePath: string): Promise<CircuitJson> {
  const stat = await fs.promises.lstat(filePath)
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error("circuit.json must be a regular file inside dist.")
  }
  if (stat.size > MAX_CIRCUIT_BYTES) {
    throw new Error("circuit.json is larger than 64 MB.")
  }
  const raw = await fs.promises.readFile(filePath, "utf8")
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) {
    throw new Error("circuit.json must be a JSON array.")
  }
  return parsed
}
