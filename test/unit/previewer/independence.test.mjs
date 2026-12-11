import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const previewerDirectory = fileURLToPath(new URL("../../../src/previewer", import.meta.url));

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await sourceFiles(full)));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  }
  return files;
}

test("the previewer never imports from a tool's folder", async () => {
  const files = await sourceFiles(previewerDirectory);
  assert.ok(files.length > 10);
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const imports = [...source.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]);
    for (const specifier of imports) {
      if (!specifier.startsWith(".")) continue;
      const resolved = path.resolve(path.dirname(file), specifier);
      assert.ok(
        resolved === previewerDirectory || resolved.startsWith(previewerDirectory + path.sep),
        `${path.relative(previewerDirectory, file)} imports ${specifier}, which is outside src/previewer`,
      );
    }
    assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""), /tscircuit/i, `${path.relative(previewerDirectory, file)} mentions tscircuit in code`);
  }
});
