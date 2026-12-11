/**
 * Bundles the extension's TypeScript into `out/` with esbuild.
 *
 *   src/tscircuit/extension.ts      -> out/extension/index.js  runs in the extension host (Node)
 *   src/tscircuit/webview/index.tsx -> out/webview/index.js    runs inside the preview panels (browser)
 *                                      out/webview/index.css
 *
 * Usage: node build/bundle.mjs [--watch]
 */
import * as esbuild from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");

/** @type {import('esbuild').BuildOptions} */
const extensionHostBundle = {
  absWorkingDir: root,
  entryPoints: [path.join(root, "src", "tscircuit", "extension.ts")],
  outfile: path.join(root, "out", "extension", "index.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: true,
  external: ["vscode"], // provided by the editor at runtime
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const webviewBundle = {
  absWorkingDir: root,
  entryPoints: [path.join(root, "src", "tscircuit", "webview", "index.tsx")],
  outfile: path.join(root, "out", "webview", "index.js"),
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2022",
  jsx: "automatic",
  // Some viewer dependencies install React 18 internally. A single React
  // instance is required for hooks used by the React 19 renderer.
  alias: {
    react: path.join(root, "node_modules", "react"),
    "react-dom": path.join(root, "node_modules", "react-dom"),
  },
  // Manifold's Node-only branch imports node:module dynamically; it is not
  // executed in the browser, but must not be resolved into the webview.
  external: ["node:*"],
  sourcemap: true,
  define: {
    "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production"),
  },
  // Images, fonts and wasm are copied next to the bundle (out/webview/assets/).
  loader: Object.fromEntries(
    [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".woff", ".woff2", ".ttf", ".eot", ".wasm"].map(
      (extension) => [extension, "file"],
    ),
  ),
  assetNames: "assets/[name]-[hash]",
  publicPath: "./",
  plugins: [stubNodeBuiltins()],
  logLevel: "info",
};

/** Replace `node:*` imports in the webview bundle with an empty module that throws if used. */
function stubNodeBuiltins() {
  return {
    name: "stub-node-builtins",
    setup(build) {
      build.onResolve({ filter: /^node:/ }, (args) => ({
        path: args.path,
        namespace: "node-builtin-stub",
      }));
      build.onLoad({ filter: /.*/, namespace: "node-builtin-stub" }, () => ({
        contents:
          "export default {}; export function createRequire() { return () => { throw new Error('Node builtin unavailable in the webview'); }; }",
        loader: "js",
      }));
    },
  };
}

if (watch) {
  const extensionHost = await esbuild.context(extensionHostBundle);
  const webview = await esbuild.context(webviewBundle);
  await Promise.all([extensionHost.watch(), webview.watch()]);
  console.log("Watching src/ for changes.");
} else {
  await Promise.all([esbuild.build(extensionHostBundle), esbuild.build(webviewBundle)]);
}
