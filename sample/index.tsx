import { StatusLed } from "./components/StatusLed"

const noRemoteParts = {
  findPart: () => ({}),
}

export default () => (
  <board width="20mm" height="12mm" partsEngine={noRemoteParts}>
    <schematicsheet name="main" sheetSize="A4" />
    <resistor
      name="R1"
      resistance="1k"
      footprint="0402"
      schX={-4}
      pcbX={-4}
    />
    <StatusLed name="D1" schX={4} pcbX={4} />
    <trace name="series" from=".R1 > .pin2" to=".D1 > .pin1" />
    <trace name="return" from=".R1 > .pin1" to=".D1 > .pin2" />
  </board>
)
