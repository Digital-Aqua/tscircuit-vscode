import { TSCIRCUIT_VIEWS } from "../views"

/**
 * Which views a circuit-json error spoils. The prefix is the error's domain
 * (`pcb_trace_error`, `schematic_error`, ...). A domain that is not listed
 * spoils every view: source errors, and error types this extension does not
 * know yet. The 3D view draws the board, so PCB errors spoil it too.
 * Simulation has no preview, so it spoils none of them.
 */
const SPOILED_VIEWS: readonly { prefix: string; viewIds: readonly string[] }[] = [
  { prefix: "circuit_json_footprint_", viewIds: ["pcb", "3d"] },
  { prefix: "external_footprint_", viewIds: ["pcb", "3d"] },
  { prefix: "schematic_", viewIds: ["schematic"] },
  { prefix: "simulation_", viewIds: [] },
  { prefix: "pcb_", viewIds: ["pcb", "3d"] },
  { prefix: "cad_", viewIds: ["3d"] },
]

/**
 * View ids that can draw `payload` after a non-zero exit. Empty when the
 * circuit has no errors (the failure is elsewhere) or an error spoils every
 * remaining view.
 */
export function viewsAfterFailedBuild(payload: unknown): readonly string[] {
  const labels = errorLabels(payload)
  if (labels.length === 0) {
    return []
  }
  const spoiled = new Set<string>()
  for (const label of labels) {
    const rule = SPOILED_VIEWS.find((candidate) => label.startsWith(candidate.prefix))
    if (!rule) {
      return []
    }
    for (const viewId of rule.viewIds) {
      spoiled.add(viewId)
    }
  }
  return TSCIRCUIT_VIEWS.map((view) => view.id).filter((viewId) => !spoiled.has(viewId))
}

/** Error elements, using the same shape the tscircuit CLI counts as an error. */
function errorLabels(payload: unknown): string[] {
  if (!Array.isArray(payload)) {
    return []
  }
  const labels: string[] = []
  for (const item of payload) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      continue
    }
    const element = item as Record<string, unknown>
    const type = typeof element.type === "string" ? element.type : ""
    if (typeof element.warning_type === "string" || type.endsWith("_warning")) {
      continue
    }
    const errorType = typeof element.error_type === "string" ? element.error_type : ""
    if (errorType) {
      labels.push(errorType)
    } else if (type.endsWith("_error")) {
      labels.push(type)
    }
  }
  return labels
}
