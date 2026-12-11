import assert from "node:assert/strict";
import test from "node:test";
import { convertCircuitJsonToSchematicSvg } from "circuit-to-svg";
import { placeOrphanSchematicElements } from "../../../../src/tscircuit/webview/schematicSheet.ts";

const sheet = {
  type: "schematic_sheet",
  schematic_sheet_id: "schematic_sheet_0",
  name: "main",
};

const resistor = {
  type: "schematic_component",
  schematic_component_id: "schematic_component_0",
  center: { x: -4, y: 0 },
  size: { width: 2, height: 1 },
};

test("a single sheet adopts schematic elements that have no sheet id", () => {
  const placed = placeOrphanSchematicElements([sheet, resistor, { type: "pcb_board" }]);
  assert.equal(placed[1].schematic_sheet_id, "schematic_sheet_0");
  assert.equal(placed[2].type, "pcb_board");
  assert.equal("schematic_sheet_id" in placed[2], false);
  assert.equal(placed[0], sheet);
});

test("elements that already name a sheet are left in place", () => {
  const tagged = { ...resistor, schematic_sheet_id: "schematic_sheet_0" };
  const placed = placeOrphanSchematicElements([sheet, tagged]);
  assert.equal(placed[1], tagged);
});

test("multiple sheets are not guessed", () => {
  const second = { ...sheet, schematic_sheet_id: "schematic_sheet_1", name: "power" };
  const placed = placeOrphanSchematicElements([sheet, second, resistor]);
  assert.equal("schematic_sheet_id" in placed[2], false);
});

test("untagged symbols on one sheet are drawn", () => {
  const circuit = [sheet, resistor];
  const before = convertCircuitJsonToSchematicSvg(circuit, { width: 400, height: 300 });
  const after = convertCircuitJsonToSchematicSvg(placeOrphanSchematicElements(circuit), {
    width: 400,
    height: 300,
  });
  assert.equal((before.match(/data-schematic-component-id/g) ?? []).length, 0);
  assert.equal((after.match(/data-schematic-component-id/g) ?? []).length, 1);
});
