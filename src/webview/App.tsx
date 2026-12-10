import { useEffect, useRef, useState, type ComponentProps } from "react"
import { CadViewer } from "@tscircuit/3d-viewer"
import { PCBViewer } from "@tscircuit/pcb-viewer"
import { SchematicViewer } from "@tscircuit/schematic-viewer"
import {
  isHostMessage,
  isViewKind,
  VIEW_KIND_ATTRIBUTE,
  type CircuitJsonPayload,
  type HostToWebviewMessage,
  type ViewKind,
} from "../protocol"
import { placeOrphanSchematicElements } from "./schematicSheet"
import { getVsCodeApi } from "./vscode"

type Phase = "idle" | "loading" | "ready" | "error"

interface PreviewState {
  generation: number
  phase: Phase
  circuitJson: CircuitJsonPayload | null
  message: string
  stale: boolean
}

const INITIAL: PreviewState = {
  generation: -1,
  phase: "idle",
  circuitJson: null,
  message: "",
  stale: false,
}

export function App() {
  const view = readViewKind()
  const [state, setState] = useState<PreviewState>(INITIAL)
  const generationRef = useRef(-1)

  useEffect(() => {
    const vscode = getVsCodeApi()
    const onMessage = (event: MessageEvent) => {
      const message: unknown = event.data
      if (!isHostMessage(message)) return
      if (message.generation < generationRef.current) return
      generationRef.current = message.generation
      setState((previous) => applyHostMessage(message, previous))
    }
    window.addEventListener("message", onMessage)
    vscode.postMessage({ type: "ready" })
    return () => window.removeEventListener("message", onMessage)
  }, [])

  return (
    <div className="shell">
      <Stage view={view} state={state} />
      <Banner state={state} view={view} />
    </div>
  )
}

function Stage({ view, state }: { view: ViewKind | null; state: PreviewState }) {
  if (!view) {
    return (
      <div className="stage">
        <p className="empty">This preview panel has no view kind.</p>
      </div>
    )
  }
  if (!state.circuitJson) {
    return (
      <div className="stage">
        <p className="empty">{emptyText(state)}</p>
      </div>
    )
  }
  return (
    <div className="stage">
      <CircuitView key={state.generation} view={view} circuitJson={state.circuitJson} />
    </div>
  )
}

function CircuitView({ view, circuitJson }: { view: ViewKind; circuitJson: CircuitJsonPayload }) {
  if (view === "schematic") {
    const schematicJson = placeOrphanSchematicElements(circuitJson) as ComponentProps<
      typeof SchematicViewer
    >["circuitJson"]
    return (
      <div className="viewer">
        <SchematicViewer
          circuitJson={schematicJson}
          containerStyle={{ width: "100%", height: "100%" }}
        />
      </div>
    )
  }
  if (view === "pcb") {
    return <PcbCanvas circuitJson={circuitJson} />
  }
  const cadJson = circuitJson as ComponentProps<typeof CadViewer>["circuitJson"]
  return (
    <div className="viewer">
      <CadViewer circuitJson={cadJson} />
    </div>
  )
}

function PcbCanvas({ circuitJson }: { circuitJson: CircuitJsonPayload }) {
  const ref = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const update = () => setHeight(element.clientHeight)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const pcbJson = circuitJson as ComponentProps<typeof PCBViewer>["circuitJson"]
  return (
    <div className="viewer" ref={ref}>
      {height > 0 ? (
        <PCBViewer
          circuitJson={pcbJson}
          allowEditing={false}
          renderer="canvas"
          height={height}
        />
      ) : null}
    </div>
  )
}

function Banner({ state, view }: { state: PreviewState; view: ViewKind | null }) {
  if (!view || state.phase === "idle" || state.phase === "ready") {
    if (state.stale && state.circuitJson) {
      return <div className="banner stale">Showing an older build.</div>
    }
    return null
  }
  const text = bannerText(state)
  if (!text) return null
  const tone = state.phase === "error" ? "error" : state.stale ? "stale" : "loading"
  return <div className={`banner ${tone}`}>{text}</div>
}

function applyHostMessage(message: HostToWebviewMessage, previous: PreviewState): PreviewState {
  if (message.type === "loading") {
    return {
      generation: message.generation,
      phase: "loading",
      circuitJson: message.circuitJson ?? previous.circuitJson,
      message: message.message ?? "",
      stale: message.stale === true,
    }
  }
  if (message.type === "render") {
    return {
      generation: message.generation,
      phase: "ready",
      circuitJson: message.circuitJson,
      message: message.message ?? "",
      stale: message.stale === true,
    }
  }
  const keep = message.circuitJson
  return {
    generation: message.generation,
    phase: "error",
    circuitJson: keep ?? null,
    message: message.message,
    stale: message.stale ?? keep !== undefined,
  }
}

function emptyText(state: PreviewState): string {
  if (state.phase === "error") return state.message || "Preview failed."
  if (state.phase === "loading") return state.message || "Building preview…"
  return "Waiting for preview…"
}

function bannerText(state: PreviewState): string {
  if (state.phase === "error") {
    const detail = state.message || "Preview failed."
    return state.circuitJson ? `${detail}\nStale preview.` : detail
  }
  if (state.phase === "loading") {
    const detail = state.message || "Building preview…"
    return state.stale ? `${detail} Showing the previous build.` : detail
  }
  return state.stale ? "Showing an older build." : ""
}

function readViewKind(): ViewKind | null {
  const value = document.body?.getAttribute(VIEW_KIND_ATTRIBUTE) ?? undefined
  return isViewKind(value) ? value : null
}
