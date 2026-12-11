/**
 * Messages between the extension host (src/previewer/preview) and a preview
 * webview (src/previewer/webview). This is the only module both sides import.
 *
 * The webview posts only `{ type: "ready" }`.
 * The host posts `loading`, `render`, or `error`. Each carries a monotonically
 * increasing `generation`. A webview ignores a message whose generation is
 * older than the newest one it has already applied.
 *
 * `render` must include `payload`: whatever the tool's `readArtifact` returned.
 * `error` must include `message`. When a failed build should keep the previous
 * drawing, the host sends that payload on the error (or a later render) with
 * `stale: true`. A failed build can still be a `render` for views that can
 * draw the new artifact; the other views receive `error`.
 */

/** `document.body` attribute the host sets, naming the view's viewer, before the webview script runs. */
export const VIEW_ID_ATTRIBUTE = "data-view"

export interface WebviewToHostMessage {
  type: "ready"
}

interface HostMessageBase {
  generation: number
  payload?: unknown
  message?: string
  stale?: boolean
}

export interface LoadingMessage extends HostMessageBase {
  type: "loading"
}

export interface RenderMessage extends HostMessageBase {
  type: "render"
  payload: unknown
}

export interface ErrorMessage extends HostMessageBase {
  type: "error"
  message: string
}

export type HostToWebviewMessage = LoadingMessage | RenderMessage | ErrorMessage

export function isWebviewMessage(value: unknown): value is WebviewToHostMessage {
  return isRecord(value) && value.type === "ready" && Object.keys(value).length === 1
}

export function isHostMessage(value: unknown): value is HostToWebviewMessage {
  if (!isRecord(value)) return false
  if (value.type !== "loading" && value.type !== "render" && value.type !== "error") {
    return false
  }
  if (!isGeneration(value.generation)) return false
  if (!isOptionalString(value.message)) return false
  if (!isOptionalBoolean(value.stale)) return false
  if (value.type === "render" && !("payload" in value && value.payload !== undefined)) return false
  if (value.type === "error" && typeof value.message !== "string") return false
  return true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string"
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === "boolean"
}
