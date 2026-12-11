import * as fs from "node:fs"

/**
 * Proving that a build really wrote its artifact this time. Some tools put the
 * artifact at a path of their own choosing and leave an old one behind when a
 * build "succeeds" without writing it. Comparing file identity before and
 * after the run catches that without deleting anything.
 */

export interface FileStamp {
  mtimeMs: number
  ctimeMs: number
  size: number
  ino: number
}

/** Snapshot a regular file's identity, or undefined for a missing file or a symlink. */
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

/**
 * Accept an artifact only when this run created or replaced it.
 * A pre-existing file with the same mtime, ctime, size, and inode is rejected.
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
