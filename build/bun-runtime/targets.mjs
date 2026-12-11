/**
 * Maps a VS Code platform-specific VSIX target to the official npm optional
 * package shipped by `bun@1.4.5` (`@oven/bun-*`). Those packages contain the
 * real executable; staging (stage.mjs) copies it to `resources/bun/bun` or
 * `resources/bun/bun.exe`.
 *
 * Host contract (extension runtime, not this script):
 * - Executable: `<extensionPath>/resources/bun/bun` (Unix) or `<extensionPath>/resources/bun/bun.exe` (Windows).
 * - Spawn with `child_process.execFile` / `execFileSync`. `shell` must be false.
 * - Do not download or install Bun at runtime. Do not invoke a shell.
 * - `resources/bun/runtime.json` records the VSIX target, npm package, and verified integrity.
 * - Missing binary, unsupported arch/libc, or a target mismatch is a hard error.
 */
export const BUN_VERSION = "1.4.5";

/** @type {Record<string, { npm: string, executable: "bun" | "bun.exe", os: string, arch: "x64" | "arm64", libc?: "glibc" | "musl" }>} */
export const VSIX_TARGETS = {
  "linux-x64": {
    npm: "@oven/bun-linux-x64",
    executable: "bun",
    os: "linux",
    arch: "x64",
    libc: "glibc",
  },
  "linux-arm64": {
    npm: "@oven/bun-linux-aarch64",
    executable: "bun",
    os: "linux",
    arch: "arm64",
    libc: "glibc",
  },
  "alpine-x64": {
    npm: "@oven/bun-linux-x64-musl",
    executable: "bun",
    os: "linux",
    arch: "x64",
    libc: "musl",
  },
  "alpine-arm64": {
    npm: "@oven/bun-linux-aarch64-musl",
    executable: "bun",
    os: "linux",
    arch: "arm64",
    libc: "musl",
  },
  "darwin-x64": {
    npm: "@oven/bun-darwin-x64",
    executable: "bun",
    os: "darwin",
    arch: "x64",
  },
  "darwin-arm64": {
    npm: "@oven/bun-darwin-aarch64",
    executable: "bun",
    os: "darwin",
    arch: "arm64",
  },
  "win32-x64": {
    npm: "@oven/bun-windows-x64",
    executable: "bun.exe",
    os: "win32",
    arch: "x64",
  },
  "win32-arm64": {
    npm: "@oven/bun-windows-aarch64",
    executable: "bun.exe",
    os: "win32",
    arch: "arm64",
  },
};

export function hostVsixTarget() {
  const arch = process.arch === "x64" || process.arch === "arm64" ? process.arch : null;
  if (!arch) {
    throw new Error(`Unsupported CPU architecture for bundled Bun: ${process.arch}`);
  }
  if (process.platform === "win32") {
    return arch === "arm64" ? "win32-arm64" : "win32-x64";
  }
  if (process.platform === "darwin") {
    return arch === "arm64" ? "darwin-arm64" : "darwin-x64";
  }
  if (process.platform === "linux") {
    const libc = linuxLibc();
    if (libc === "musl") {
      return arch === "arm64" ? "alpine-arm64" : "alpine-x64";
    }
    return arch === "arm64" ? "linux-arm64" : "linux-x64";
  }
  throw new Error(
    `Unsupported extension host for bundled Bun: ${process.platform}/${process.arch}. ` +
      "Supported VSIX targets are linux, alpine, darwin, and win32 on x64 and arm64.",
  );
}

function linuxLibc() {
  const header = process.report?.getReport?.().header;
  if (header && typeof header.glibcVersionRuntime === "string" && header.glibcVersionRuntime.length > 0) {
    return "glibc";
  }
  return "musl";
}
