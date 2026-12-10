export const StatusLed = (props: {
  name: string
  schX?: number
  schY?: number
  pcbX?: number
  pcbY?: number
}) => (
  <led
    name={props.name}
    footprint="0603"
    schX={props.schX}
    schY={props.schY}
    pcbX={props.pcbX}
    pcbY={props.pcbY}
  />
)
