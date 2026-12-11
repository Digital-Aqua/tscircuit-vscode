import { createRequire } from "node:module"
import * as fs from "node:fs"
import * as path from "node:path"

/**
 * Locate the project-local tscircuit package's cli.mjs.
 * Symlinks (including pnpm's node_modules layout) are resolved to the real file.
 */
export function resolveInstalledTscircuitCli(projectRoot: string): string | undefined {
  const candidates = [
    ...candidatesFromNodeResolution(projectRoot),
    path.join(projectRoot, "node_modules", "tscircuit", "cli.mjs"),
  ]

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

/** Ask Node's own resolver, as the project would, where `tscircuit` is installed. */
function candidatesFromNodeResolution(projectRoot: string): string[] {
  const candidates: string[] = []
  let projectRequire: NodeRequire
  try {
    projectRequire = createRequire(path.join(projectRoot, "package.json"))
  } catch {
    return candidates
  }

  // 1. The package may export cli.mjs directly.
  try {
    candidates.push(projectRequire.resolve("tscircuit/cli.mjs"))
  } catch {
    // Package exports may not expose cli.mjs.
  }

  // 2. The package may export package.json, which gives us the package root.
  try {
    const manifest = projectRequire.resolve("tscircuit/package.json")
    candidates.push(path.join(path.dirname(manifest), "cli.mjs"))
  } catch {
    // Package exports often hide package.json.
  }

  // 3. Otherwise resolve the main entry and walk up to the tscircuit package.json.
  try {
    let dir = path.dirname(projectRequire.resolve("tscircuit"))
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
    // Fall through to the direct node_modules lookup.
  }

  return candidates
}
