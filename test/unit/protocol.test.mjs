import assert from "node:assert/strict";
import test from "node:test";

const protocol = await import("../../src/protocol.ts");

test("view kinds are schematic, pcb, and cad", () => {
  assert.deepEqual([...protocol.VIEW_KINDS], ["schematic", "pcb", "cad"]);
  assert.equal(protocol.VIEW_KIND_ATTRIBUTE, "data-view");
  assert.equal(protocol.isViewKind("schematic"), true);
  assert.equal(protocol.isViewKind("pcb"), true);
  assert.equal(protocol.isViewKind("cad"), true);
  assert.equal(protocol.isViewKind("3d"), false);
  assert.equal(protocol.isViewKind(""), false);
  assert.equal(protocol.isViewKind(null), false);
});

test("webview may only send ready", () => {
  const guard = protocol.isWebviewReadyMessage ?? protocol.isWebviewMessage;
  assert.equal(typeof guard, "function");
  assert.equal(guard({ type: "ready" }), true);
  assert.equal(guard({ type: "ready", extra: 1 }), false);
  assert.equal(guard({ type: "render" }), false);
  assert.equal(guard(null), false);
  assert.equal(guard([]), false);
  assert.equal(guard("ready"), false);
});

test("host messages require a generation and type-specific fields", () => {
  const ok = protocol.isHostMessage;
  assert.equal(protocol.isHostToWebviewMessage, protocol.isHostMessage);

  assert.equal(ok({ type: "loading", generation: 0 }), true);
  assert.equal(ok({ type: "loading", generation: 2, stale: false }), true);
  assert.equal(ok({ type: "render", generation: 3, circuitJson: [] }), true);
  assert.equal(
    ok({
      type: "render",
      generation: 4,
      circuitJson: [{ type: "source_component" }],
      stale: true,
    }),
    true,
  );
  assert.equal(ok({ type: "error", generation: 5, message: "build failed" }), true);
  assert.equal(
    ok({ type: "error", generation: 6, message: "nope", circuitJson: [], stale: true }),
    true,
  );

  assert.equal(ok({ type: "loading", generation: -1 }), false);
  assert.equal(ok({ type: "loading", generation: 1.5 }), false);
  assert.equal(ok({ type: "loading", generation: "1" }), false);
  assert.equal(ok({ type: "render", generation: 1 }), false);
  assert.equal(ok({ type: "render", generation: 1, circuitJson: {} }), false);
  assert.equal(ok({ type: "error", generation: 1 }), false);
  assert.equal(ok({ type: "error", generation: 1, message: 12 }), false);
  assert.equal(ok({ type: "ready", generation: 1 }), false);
  assert.equal(ok({ type: "loading", generation: 1, stale: "yes" }), false);
  assert.equal(ok(null), false);
  assert.equal(ok([]), false);
});

test("panel data-view values are accepted by isViewKind", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../../src/panels.ts", import.meta.url), "utf8");
  const block = source.match(/const VIEW_TYPE[\s\S]*?=\s*\{([\s\S]*?)\};/);
  assert.ok(block, "VIEW_TYPE should declare one webview type per preview");
  const keys = [...block[1].matchAll(/["']?(schematic|pcb|3d|cad)["']?\s*:/g)].map((match) => match[1]);
  assert.deepEqual(keys.sort(), ["3d", "pcb", "schematic"]);
  for (const key of keys.filter((value) => value !== "3d")) {
    assert.equal(
      protocol.isViewKind(key),
      true,
      `data-view="${key}" is ignored by the webview unless isViewKind accepts it`,
    );
  }
  assert.match(source, /view === "3d" \? "cad" : view/);
});
