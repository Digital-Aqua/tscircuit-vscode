import assert from "node:assert/strict";
import test from "node:test";

const protocol = await import("../../../src/previewer/protocol.ts");

test("the webview learns its view from the data-view attribute", () => {
  assert.equal(protocol.VIEW_ID_ATTRIBUTE, "data-view");
});

test("webview may only send ready", () => {
  const guard = protocol.isWebviewMessage;
  assert.equal(guard({ type: "ready" }), true);
  assert.equal(guard({ type: "ready", extra: 1 }), false);
  assert.equal(guard({ type: "render" }), false);
  assert.equal(guard(null), false);
  assert.equal(guard([]), false);
  assert.equal(guard("ready"), false);
});

test("host messages require a generation and type-specific fields", () => {
  const ok = protocol.isHostMessage;

  assert.equal(ok({ type: "loading", generation: 0 }), true);
  assert.equal(ok({ type: "loading", generation: 2, stale: false }), true);
  assert.equal(ok({ type: "render", generation: 3, payload: [] }), true);
  assert.equal(ok({ type: "render", generation: 3, payload: { any: "shape" } }), true);
  assert.equal(
    ok({ type: "render", generation: 4, payload: [{ type: "source_component" }], stale: true }),
    true,
  );
  assert.equal(ok({ type: "error", generation: 5, message: "build failed" }), true);
  assert.equal(
    ok({ type: "error", generation: 6, message: "nope", payload: [], stale: true }),
    true,
  );

  assert.equal(ok({ type: "loading", generation: -1 }), false);
  assert.equal(ok({ type: "loading", generation: 1.5 }), false);
  assert.equal(ok({ type: "loading", generation: "1" }), false);
  assert.equal(ok({ type: "render", generation: 1 }), false);
  assert.equal(ok({ type: "error", generation: 1 }), false);
  assert.equal(ok({ type: "error", generation: 1, message: 12 }), false);
  assert.equal(ok({ type: "ready", generation: 1 }), false);
  assert.equal(ok({ type: "loading", generation: 1, stale: "yes" }), false);
  assert.equal(ok(null), false);
  assert.equal(ok([]), false);
});
