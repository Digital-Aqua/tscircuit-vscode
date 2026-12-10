import * as esbuild from "esbuild";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const watch = process.argv.includes("--watch");

const extensionEntry = path.join(root, "src", "extension.ts");
const webviewCandidates = [
  path.join(root, "src", "webview", "index.tsx"),
  path.join(root, "src", "webview", "index.ts"),
  path.join(root, "src", "webview", "main.tsx"),
];
const webviewEntry = webviewCandidates.find((candidate) => existsSync(candidate));

if (!existsSync(extensionEntry) || !webviewEntry) {
  console.error(
    "Extension bundle inputs are missing. Expected src/extension.ts and src/webview/index.tsx " +
      "(index.ts or main.tsx are also accepted).",
  );
  process.exit(1);
}

mkdirSync(path.join(root, "dist"), { recursive: true });

const assetLoader = {
  ".png": "file",
  ".jpg": "file",
  ".jpeg": "file",
  ".gif": "file",
  ".svg": "file",
  ".webp": "file",
  ".woff": "file",
  ".woff2": "file",
  ".ttf": "file",
  ".eot": "file",
  ".wasm": "file",
};

/** @type {import('esbuild').BuildOptions} */
const extensionOptions = {
  absWorkingDir: root,
  entryPoints: [extensionEntry],
  outfile: path.join(root, "dist", "extension.js"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: true,
  external: ["vscode"],
  logLevel: "info",
};

/** @type {import('esbuild').BuildOptions} */
const webviewOptions = {
  absWorkingDir: root,
  entryPoints: [webviewEntry],
  outfile: path.join(root, "dist", "webview.js"),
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
  loader: assetLoader,
  assetNames: "assets/[name]-[hash]",
  publicPath: "./",
  plugins: [browserNodeBuiltinStub()],
  logLevel: "info",
};

function browserNodeBuiltinStub() {
  return {
    name: "browser-node-builtin-stub",
    setup(build) {
      build.onResolve({ filter: /^node:/ }, (args) => ({
        path: args.path,
        namespace: "node-builtin-stub",
      }));
      build.onLoad({ filter: /.*/, namespace: "node-builtin-stub" }, () => ({
        contents: "export default {}; export function createRequire() { return () => { throw new Error('Node builtin unavailable in the webview'); }; }",
        loader: "js",
      }));
    },
  };
}

if (watch) {
  const extension = await esbuild.context(extensionOptions);
  const webview = await esbuild.context(webviewOptions);
  await Promise.all([extension.watch(), webview.watch()]);
  console.log("Watching src/extension.ts and the webview entry.");
} else {
  await Promise.all([esbuild.build(extensionOptions), esbuild.build(webviewOptions)]);
}
