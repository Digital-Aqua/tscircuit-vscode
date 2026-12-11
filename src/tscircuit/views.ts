import type { ViewDefinition } from "../previewer/PreviewerDefinition"

/**
 * The three previews. Each id is also the key of its viewer in
 * webview/viewers.tsx, and each command, panel type and icon is declared in
 * package.json (test/unit/tscircuit/manifest.test.mjs checks they agree).
 */
export const TSCIRCUIT_VIEWS: readonly ViewDefinition[] = [
  {
    id: "schematic",
    commandId: "tscircuit.openSchematic",
    panelType: "tscircuit.schematic",
    title: "Schematic",
    iconId: "tscircuit-schematic",
  },
  {
    id: "pcb",
    commandId: "tscircuit.openPcb",
    panelType: "tscircuit.pcb",
    title: "PCB",
    iconId: "tscircuit-pcb",
  },
  {
    id: "3d",
    commandId: "tscircuit.open3d",
    panelType: "tscircuit.3d",
    title: "3D",
    iconId: "tscircuit-3d",
    // Manifold's Emscripten build creates WASM invokers with `new Function`.
    allowUnsafeEval: true,
  },
]
