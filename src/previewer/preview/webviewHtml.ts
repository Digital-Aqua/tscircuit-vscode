import { randomBytes } from "node:crypto"
import * as vscode from "vscode"
import type { PreviewerDefinition, ViewDefinition } from "../PreviewerDefinition"
import { VIEW_ID_ATTRIBUTE } from "../protocol"

/** The HTML page for one preview panel. */
export function webviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  definition: PreviewerDefinition,
  view: ViewDefinition,
): string {
  const nonce = randomBytes(32).toString("base64")
  const bundle = vscode.Uri.joinPath(extensionUri, ...definition.webview.bundleDirectory)
  const script = webview.asWebviewUri(vscode.Uri.joinPath(bundle, "index.js"))
  const stylesheet = webview.asWebviewUri(vscode.Uri.joinPath(bundle, "index.css"))

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy(webview, nonce, definition, view)}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${view.title}</title>
<link rel="stylesheet" href="${stylesheet}">
</head>
<body ${VIEW_ID_ATTRIBUTE}="${view.id}">
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`
}

function contentSecurityPolicy(
  webview: vscode.Webview,
  nonce: string,
  definition: PreviewerDefinition,
  view: ViewDefinition,
): string {
  const origins = definition.webview.allowedOrigins
  const from = (list: readonly string[]) => list.map((origin) => ` ${origin}`).join("")
  // `wasm-unsafe-eval` lets a viewer compile WebAssembly, not call `eval`.
  // Views that also need `new Function` (e.g. Emscripten loaders) opt in.
  const scriptEval = view.allowUnsafeEval ? " 'unsafe-eval'" : ""
  return [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'${scriptEval}${from(origins.script)}`,
    "worker-src blob:",
    `img-src ${webview.cspSource} blob: data:${from(origins.image)}`,
    `font-src ${webview.cspSource} data:${from(origins.font)}`,
    `connect-src ${webview.cspSource}${from(origins.connect)}`,
  ].join("; ")
}
