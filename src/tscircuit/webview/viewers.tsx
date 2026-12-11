import { useEffect, useRef, useState, type ComponentProps } from "react"
import { CadViewer } from "@tscircuit/3d-viewer"
import { PCBViewer } from "@tscircuit/pcb-viewer"
import { SchematicViewer } from "@tscircuit/schematic-viewer"
import type { ViewerRegistry } from "../../previewer/webview/App"
import type { CircuitJson } from "../circuitJson"
import { placeOrphanSchematicElements } from "./schematicSheet"

/** The viewer for each view id in views.ts. */
export const TSCIRCUIT_VIEWERS: ViewerRegistry = {
  schematic: ({ payload }) => <SchematicCanvas circuitJson={payload as CircuitJson} />,
  pcb: ({ payload }) => <PcbCanvas circuitJson={payload as CircuitJson} />,
  "3d": ({ payload }) => <CadCanvas circuitJson={payload as CircuitJson} />,
}

function SchematicCanvas({ circuitJson }: { circuitJson: CircuitJson }) {
  const schematicJson = placeOrphanSchematicElements(circuitJson) as ComponentProps<
    typeof SchematicViewer
  >["circuitJson"]
  return (
    <div className="viewer">
      <SchematicViewer circuitJson={schematicJson} containerStyle={{ width: "100%", height: "100%" }} />
    </div>
  )
}

/** The PCB viewer needs an explicit pixel height, so measure the container. */
function PcbCanvas({ circuitJson }: { circuitJson: CircuitJson }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(0)

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const measure = () => setHeight(element.clientHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const pcbJson = circuitJson as ComponentProps<typeof PCBViewer>["circuitJson"]
  return (
    <div className="viewer" ref={containerRef}>
      {height > 0 ? (
        <PCBViewer circuitJson={pcbJson} allowEditing={false} renderer="canvas" height={height} />
      ) : null}
    </div>
  )
}

function CadCanvas({ circuitJson }: { circuitJson: CircuitJson }) {
  const cadJson = circuitJson as ComponentProps<typeof CadViewer>["circuitJson"]
  return (
    <div className="viewer">
      <CadViewer circuitJson={cadJson} />
    </div>
  )
}
