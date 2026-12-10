import type { CircuitJsonPayload } from "../protocol"

/**
 * circuit-to-svg drops every schematic element that is not tagged with the
 * selected sheet. A circuit with one sheet and untagged symbols then draws
 * a blank page. When there is exactly one sheet, those symbols belong on it.
 * Multiple sheets stay untouched, because an untagged symbol has no sheet to join.
 */
export function placeOrphanSchematicElements(circuitJson: CircuitJsonPayload): CircuitJsonPayload {
  const sheetIds: string[] = []
  for (const element of circuitJson) {
    if (!isRecord(element) || element.type !== "schematic_sheet") continue
    if (typeof element.schematic_sheet_id === "string" && element.schematic_sheet_id.length > 0) {
      sheetIds.push(element.schematic_sheet_id)
    }
  }
  if (sheetIds.length !== 1) return circuitJson
  const sheetId = sheetIds[0]

  let changed = false
  const next = circuitJson.map((element) => {
    if (!isRecord(element)) return element
    if (!isUntaggedSchematicElement(element)) return element
    changed = true
    return { ...element, schematic_sheet_id: sheetId }
  })
  return changed ? next : circuitJson
}

function isUntaggedSchematicElement(element: Record<string, unknown>): boolean {
  const type = element.type
  if (typeof type !== "string" || !type.startsWith("schematic_") || type === "schematic_sheet") {
    return false
  }
  return typeof element.schematic_sheet_id !== "string" || element.schematic_sheet_id.length === 0
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
