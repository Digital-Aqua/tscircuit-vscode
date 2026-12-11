/**
 * Integrity checks for the Bun binary that ships inside the VSIX.
 */
import { createHash } from "node:crypto";

/** Check `buffer` against an npm-style integrity string (`sha512-<base64>`). */
export function verifyIntegrity(buffer, integrity, label) {
  const match = /^([a-z0-9]+)-([A-Za-z0-9+/=]+)$/.exec(integrity);
  if (!match) {
    throw new Error(`Unrecognized integrity for ${label}: ${integrity}`);
  }
  const actual = createHash(match[1]).update(buffer).digest("base64");
  if (actual !== match[2]) {
    throw new Error(`Checksum mismatch for ${label}. Expected ${integrity}, computed ${match[1]}-${actual}.`);
  }
}

/** Check the bytes really are an executable for the requested target (format, CPU, C library). */
export function assertBinaryMatchesTarget(buffer, spec, target) {
  if (buffer.length < 64) {
    throw new Error(`Extracted Bun binary for ${target} is too small.`);
  }
  if (spec.executable === "bun.exe") {
    assertWindowsExecutable(buffer, target);
  } else if (spec.os === "darwin") {
    assertMachOExecutable(buffer, target);
  } else {
    assertElfExecutable(buffer, spec, target);
  }
}

function assertWindowsExecutable(buffer, target) {
  const isMz = buffer[0] === 0x4d && buffer[1] === 0x5a;
  if (!isMz) {
    throw new Error(`Expected a Windows executable for ${target}.`);
  }
}

function assertMachOExecutable(buffer, target) {
  const magic = buffer.readUInt32BE(0);
  if (![0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xcafebabf].includes(magic)) {
    throw new Error(`Expected a Mach-O executable for ${target}.`);
  }
}

function assertElfExecutable(buffer, spec, target) {
  if (buffer[0] !== 0x7f || buffer.toString("ascii", 1, 4) !== "ELF") {
    throw new Error(`Expected an ELF executable for ${target}.`);
  }
  const machine = buffer.readUInt16LE(18);
  const expectedMachine = spec.arch === "arm64" ? 0xb7 : 0x3e;
  if (machine !== expectedMachine) {
    throw new Error(`ELF machine 0x${machine.toString(16)} does not match ${spec.arch} for ${target}.`);
  }
  // The dynamic loader named in the header tells glibc and musl builds apart.
  const header = buffer.subarray(0, 4096).toString("latin1");
  const musl = header.includes("ld-musl");
  const glibc = header.includes("ld-linux");
  if (spec.libc === "musl" && !musl) {
    throw new Error(`Expected a musl Bun binary for ${target}.`);
  }
  if (spec.libc === "glibc" && (!glibc || musl)) {
    throw new Error(`Expected a glibc Bun binary for ${target}.`);
  }
}
