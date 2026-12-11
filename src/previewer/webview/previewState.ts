import type { HostToWebviewMessage } from "../protocol"

type Phase = "idle" | "loading" | "ready" | "error"

/** Everything the webview needs to decide what to draw. */
export interface PreviewState {
  generation: number
  phase: Phase
  /** The artifact to draw; null until the first one arrives. */
  payload: unknown
  message: string
  stale: boolean
}

export const INITIAL_PREVIEW_STATE: PreviewState = {
  generation: -1,
  phase: "idle",
  payload: null,
  message: "",
  stale: false,
}

/** Fold a message from the extension host into the current state. */
export function applyHostMessage(message: HostToWebviewMessage, previous: PreviewState): PreviewState {
  if (message.type === "loading") {
    return {
      generation: message.generation,
      phase: "loading",
      payload: message.payload ?? previous.payload,
      message: message.message ?? "",
      stale: message.stale === true,
    }
  }
  if (message.type === "render") {
    return {
      generation: message.generation,
      phase: "ready",
      payload: message.payload,
      message: message.message ?? "",
      stale: message.stale === true,
    }
  }
  const keptPayload = message.payload
  return {
    generation: message.generation,
    phase: "error",
    payload: keptPayload ?? null,
    message: message.message,
    stale: message.stale ?? keptPayload !== undefined,
  }
}

/** What to say in place of a drawing, when there is none yet. */
export function emptyStageText(state: PreviewState): string {
  if (state.phase === "error") return state.message || "Preview failed."
  if (state.phase === "loading") return state.message || "Building preview…"
  return "Waiting for preview…"
}

/** The banner shown over a drawing; empty when there is nothing to say. */
export function bannerText(state: PreviewState): string {
  if (state.phase === "error") {
    const detail = state.message || "Preview failed."
    return state.payload ? `${detail}\nStale preview.` : detail
  }
  if (state.phase === "loading") {
    const detail = state.message || "Building preview…"
    return state.stale ? `${detail} Showing the previous build.` : detail
  }
  return state.stale ? "Showing an older build." : ""
}
