import * as fs from "node:fs"
import * as path from "node:path"

/** True when `candidate` is `parent` itself or lives somewhere beneath it. */
export function isInsideDirectory(parent: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate))
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

/** Resolve `relativeOrAbsolute` against `root`, or undefined if it escapes `root`. */
export function resolveInside(root: string, relativeOrAbsolute: string): string | undefined {
  const absolute = path.resolve(root, relativeOrAbsolute)
  if (!isInsideDirectory(root, absolute)) {
    return undefined
  }
  return absolute
}

/**
 * Walk from `startDir` towards `boundaryDir` and return the first directory
 * that contains a file called `fileName` (e.g. "package.json"). Never looks
 * above the boundary.
 */
export async function findNearestDirectoryWithFile(
  fileName: string,
  startDir: string,
  boundaryDir: string,
): Promise<string | undefined> {
  let current = path.resolve(startDir)
  const boundary = path.resolve(boundaryDir)
  if (!isInsideDirectory(boundary, current)) {
    return undefined
  }

  while (isInsideDirectory(boundary, current)) {
    if (await isFile(path.join(current, fileName))) {
      return current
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

export async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await fs.promises.stat(filePath)).isFile()
  } catch {
    return false
  }
}
