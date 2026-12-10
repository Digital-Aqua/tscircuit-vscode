import { access, cp, mkdtemp, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspace = await mkdtemp(path.join(os.tmpdir(), "tscircuit-preview-test-"));
try {
  for (const name of ["package.json", "tsconfig.json", "index.tsx", "components"]) {
    await cp(path.join(root, "sample", name), path.join(workspace, name), { recursive: true });
  }
  await symlink(path.join(root, "sample", "node_modules"), path.join(workspace, "node_modules"), "junction");
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(root, "test", "host", "index.cjs"),
    vscodeExecutablePath: process.env.VSCODE_EXECUTABLE_PATH || undefined,
    extensionTestsEnv: { TSCIRCUIT_TEST_WORKSPACE: workspace },
    launchArgs: [workspace, "--disable-workspace-trust", "--disable-updates", "--disable-gpu"],
  });
  // Some editor builds return exit code zero even if the test runner throws.
  await access(path.join(workspace, ".test-passed"));
} finally {
  await rm(workspace, { recursive: true, force: true });
}
