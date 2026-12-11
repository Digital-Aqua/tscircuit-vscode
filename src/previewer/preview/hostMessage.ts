import type { BuildState } from "../build/buildState"
import type { HostToWebviewMessage } from "../protocol"

/**
 * Translate a build state into the message one view's webview understands.
 * A failed build can still be a normal render for views named in `recovered`.
 */
export function buildStateToMessage(state: BuildState, viewId?: string): HostToWebviewMessage {
  if (state.recovered && viewId !== undefined && state.recovered.viewIds.includes(viewId)) {
    return {
      type: "render",
      generation: state.generation,
      payload: state.recovered.payload,
      stale: state.recovered.stale === true,
    }
  }
  switch (state.type) {
    case "loading":
      return {
        type: "loading",
        generation: state.generation,
        payload: state.payload,
        message: state.message,
        stale: state.stale,
      }
    case "render":
      return {
        type: "render",
        generation: state.generation,
        payload: state.payload ?? null,
        stale: state.stale === true,
      }
    case "error":
      return {
        type: "error",
        generation: state.generation,
        message: state.message ?? "Build failed",
        payload: state.payload,
        stale: state.stale === true,
      }
  }
}
