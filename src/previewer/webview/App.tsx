import { useEffect, useRef, useState, type ComponentType } from "react"
import { isHostMessage, VIEW_ID_ATTRIBUTE } from "../protocol"
import {
  applyHostMessage,
  bannerText,
  emptyStageText,
  INITIAL_PREVIEW_STATE,
  type PreviewState,
} from "./previewState"
import { getVsCodeApi } from "./vscode"

/** A viewer draws one payload. Registered per view id by the tool's webview entry. */
export type Viewer = ComponentType<{ payload: unknown }>
export type ViewerRegistry = Record<string, Viewer>

export function App({ viewers }: { viewers: ViewerRegistry }) {
  const viewer = readViewer(viewers)
  const [state, setState] = useState<PreviewState>(INITIAL_PREVIEW_STATE)
  const newestGeneration = useRef(-1)

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const message: unknown = event.data
      if (!isHostMessage(message)) return
      if (message.generation < newestGeneration.current) return
      newestGeneration.current = message.generation
      setState((previous) => applyHostMessage(message, previous))
    }
    window.addEventListener("message", onMessage)
    // Tell the host we are listening; it sends the current state in reply.
    getVsCodeApi().postMessage({ type: "ready" })
    return () => window.removeEventListener("message", onMessage)
  }, [])

  return (
    <div className="shell">
      <Stage viewer={viewer} state={state} />
      <Banner state={state} hasViewer={viewer !== null} />
    </div>
  )
}

function Stage({ viewer: Viewer, state }: { viewer: Viewer | null; state: PreviewState }) {
  if (!Viewer) {
    return (
      <div className="stage">
        <p className="empty">This preview panel has no view.</p>
      </div>
    )
  }
  if (!state.payload) {
    return (
      <div className="stage">
        <p className="empty">{emptyStageText(state)}</p>
      </div>
    )
  }
  return (
    <div className="stage">
      {/* Keyed by generation so each new build gets a fresh viewer. */}
      <Viewer key={state.generation} payload={state.payload} />
    </div>
  )
}

function Banner({ state, hasViewer }: { state: PreviewState; hasViewer: boolean }) {
  if (!hasViewer) return null
  const text = bannerText(state)
  if (!text) return null
  const tone = state.phase === "error" ? "error" : state.stale ? "stale" : "loading"
  return <div className={`banner ${tone}`}>{text}</div>
}

/** The host tells the page which view to draw through a `data-view` attribute on <body>. */
function readViewer(viewers: ViewerRegistry): Viewer | null {
  const id = document.body?.getAttribute(VIEW_ID_ATTRIBUTE)
  return id && Object.hasOwn(viewers, id) ? viewers[id] : null
}
