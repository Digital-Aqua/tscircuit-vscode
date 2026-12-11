/**
 * What a BackgroundBuild reports to the previews. `generation` increases with
 * every file change or build start; anything tagged with an older generation
 * is obsolete.
 */
export interface BuildState {
  type: "loading" | "render" | "error"
  generation: number
  /** The tool's artifact, as returned by `readArtifact`. On an error, the previous drawing. */
  payload?: unknown
  message?: string
  /** True when `payload` is from an earlier build, or unsaved edits exist. */
  stale?: boolean
  /**
   * Views that draw this fresh artifact as a normal render while every other
   * view still sees the error. Set when a failed build left something usable.
   */
  recovered?: {
    readonly viewIds: readonly string[]
    readonly payload: unknown
    readonly stale?: boolean
  }
}

/**
 * A build is pending or running. The previous drawing, if any, stays visible
 * and is marked stale.
 */
export function loadingState(generation: number, previousPayload?: unknown): BuildState {
  return {
    type: "loading",
    generation,
    payload: previousPayload,
    stale: previousPayload !== undefined ? true : undefined,
  }
}

/** The build failed. The previous drawing, if any, stays visible and is marked stale. */
export function errorState(generation: number, message: string, previousPayload?: unknown): BuildState {
  return {
    type: "error",
    generation,
    message,
    payload: previousPayload,
    stale: previousPayload !== undefined ? true : undefined,
  }
}

/** The build produced `payload`. `stale` flags unsaved edits made since. */
export function renderState(generation: number, payload: unknown, stale: boolean): BuildState {
  return {
    type: "render",
    generation,
    payload,
    stale: stale ? true : undefined,
  }
}
