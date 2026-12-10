/**
 * Messages between the extension host and a preview webview.
 *
 * The webview posts only `{ type: "ready" }`.
 * The host posts `loading`, `render`, or `error`. Each carries a monotonically
 * increasing `generation`. A webview ignores a message whose generation is
 * older than the newest one it has already applied.
 *
 * `render` must include `circuitJson`. `error` must include `message`.
 * When a failed build should keep the previous drawing, the host sends that
 * JSON on the error (or a later render) with `stale: true`.
 */

export const VIEW_KINDS = ["schematic", "pcb", "cad"] as const

export type ViewKind = (typeof VIEW_KINDS)[number]

/** `document.body` attribute the host sets before the webview script runs. */
export const VIEW_KIND_ATTRIBUTE = "data-view"

export type CircuitJsonPayload = unknown[]

export interface WebviewToHostMessage {
  type: "ready"
}

interface HostMessageBase {
  generation: number
  circuitJson?: CircuitJsonPayload
  message?: string
  stale?: boolean
}

export interface LoadingMessage extends HostMessageBase {
  type: "loading"
}

export interface RenderMessage extends HostMessageBase {
  type: "render"
  circuitJson: CircuitJsonPayload
}

export interface ErrorMessage extends HostMessageBase {
  type: "error"
  message: string
}

export type HostToWebviewMessage = LoadingMessage | RenderMessage | ErrorMessage

export function isViewKind(value: unknown): value is ViewKind {
  return typeof value === "string" && (VIEW_KINDS as readonly string[]).includes(value)
}

export function isWebviewMessage(value: unknown): value is WebviewToHostMessage {
  return isRecord(value) && value.type === "ready" && Object.keys(value).length === 1
}

export function isHostMessage(value: unknown): value is HostToWebviewMessage {
  if (!isRecord(value)) return false
  if (value.type !== "loading" && value.type !== "render" && value.type !== "error") {
    return false
  }
  if (!isGeneration(value.generation)) return false
  if (!isOptionalArray(value.circuitJson)) return false
  if (!isOptionalString(value.message)) return false
  if (!isOptionalBoolean(value.stale)) return false
  if (value.type === "render" && !Array.isArray(value.circuitJson)) return false
  if (value.type === "error" && typeof value.message !== "string") return false
  return true
}

/** Alias used by host code that names the direction explicitly. */
export const isHostToWebviewMessage = isHostMessage

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isGeneration(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
}

function isOptionalArray(value: unknown): boolean {
  return value === undefined || Array.isArray(value)
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === "string"
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === "boolean"
}
