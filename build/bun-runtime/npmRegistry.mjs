/**
 * Downloads a Bun binary from its official per-platform npm package.
 */
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BUN_VERSION } from "./targets.mjs";
import { verifyIntegrity } from "./verify.mjs";

/**
 * Fetch `spec.npm@BUN_VERSION` from the npm registry, verify its tarball
 * against the registry's integrity hash, and return the executable inside.
 *
 * @returns {Promise<{ binary: Buffer, integrity: string, source: string }>}
 */
export async function fetchBunFromNpm(target, spec) {
  const metadata = await fetchJson(`https://registry.npmjs.org/${spec.npm}/${BUN_VERSION}`);
  const dist = metadata.dist;
  if (!dist?.tarball || !dist?.integrity) {
    throw new Error(`${spec.npm}@${BUN_VERSION} has no tarball or integrity.`);
  }

  const response = await fetch(dist.tarball);
  if (!response.ok) throw new Error(`${response.status} fetching ${dist.tarball}`);
  const tarball = Buffer.from(await response.arrayBuffer());
  verifyIntegrity(tarball, dist.integrity, `${spec.npm}@${BUN_VERSION}`);

  const binary = extractFromTarball(tarball, target, spec);
  return { binary, integrity: dist.integrity, source: dist.tarball };
}

function extractFromTarball(tarball, target, spec) {
  const archive = path.join(tmpdir(), `bun-${target}-${BUN_VERSION}.tgz`);
  try {
    writeFileSync(archive, tarball);
    const member = spec.executable === "bun.exe" ? "package/bin/bun.exe" : "package/bin/bun";
    const extracted = spawnSync("tar", ["-xOf", archive, member], { shell: false, maxBuffer: 128 * 1024 * 1024 });
    if (extracted.status !== 0) {
      throw new Error(`Failed to extract ${member}: ${extracted.stderr?.toString() ?? ""}`);
    }
    return extracted.stdout;
  } finally {
    rmSync(archive, { force: true });
  }
}

async function fetchJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${response.status} fetching ${url}`);
  }
  return response.json();
}
