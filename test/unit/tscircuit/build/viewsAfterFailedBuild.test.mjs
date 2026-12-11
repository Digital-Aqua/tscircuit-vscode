import "../../../helpers/register-vscode.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const { viewsAfterFailedBuild } = await import("../../../../src/tscircuit/build/viewsAfterFailedBuild.ts");

const cases = [
  {
    name: "pcb errors spare the schematic",
    circuit: [{ type: "pcb_trace_error", error_type: "pcb_trace_error" }],
    views: ["schematic"],
  },
  {
    name: "schematic errors spare the board views",
    circuit: [{ type: "schematic_error", error_type: "schematic_error" }],
    views: ["pcb", "3d"],
  },
  {
    name: "cad errors spare the schematic and the pcb",
    circuit: [{ type: "cad_collision_error", error_type: "cad_collision_error" }],
    views: ["schematic", "pcb"],
  },
  {
    name: "simulation errors spare every preview",
    circuit: [{ type: "simulation_unknown_experiment_error" }],
    views: ["schematic", "pcb", "3d"],
  },
  {
    name: "a footprint load error spares the schematic",
    circuit: [
      { type: "external_footprint_load_error", error_type: "external_footprint_load_error" },
      { type: "circuit_json_footprint_load_error" },
    ],
    views: ["schematic"],
  },
  {
    name: "pcb and schematic errors together spare nothing",
    circuit: [
      { type: "pcb_trace_error", error_type: "pcb_trace_error" },
      { type: "schematic_layout_error", error_type: "schematic_layout_error" },
    ],
    views: [],
  },
  {
    name: "source errors spare nothing",
    circuit: [{ type: "source_runtime_error", error_type: "source_runtime_error" }],
    views: [],
  },
  {
    name: "an unknown error spares nothing",
    circuit: [{ type: "future_domain_error", error_type: "future_domain_error" }],
    views: [],
  },
  {
    name: "a circuit with no errors spares nothing",
    circuit: [{ type: "source_component" }, { type: "pcb_trace_warning", warning_type: "pcb_trace_warning" }],
    views: [],
  },
];

for (const { name, circuit, views } of cases) {
  test(name, () => {
    assert.deepEqual(viewsAfterFailedBuild(circuit), views);
  });
}

test("a payload that is not circuit json spares nothing", () => {
  assert.deepEqual(viewsAfterFailedBuild({ type: "pcb_trace_error" }), []);
});
