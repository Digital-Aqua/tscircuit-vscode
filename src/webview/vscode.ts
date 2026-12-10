import type { WebviewToHostMessage } from "../protocol"

interface VsCodeApi {
  postMessage(message: WebviewToHostMessage): void
}

declare function acquireVsCodeApi(): VsCodeApi

let api: VsCodeApi | undefined

/** `acquireVsCodeApi` may be called once per webview document. */
export function getVsCodeApi(): VsCodeApi {
  if (!api) api = acquireVsCodeApi()
  return api
}
