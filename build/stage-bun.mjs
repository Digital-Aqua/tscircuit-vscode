/**
 * Stages the Bun runtime into resources/bun/ for local development.
 *
 * Usage: node build/stage-bun.mjs [--target <vsce target>]
 * Defaults to the machine's own target, using the `bun` npm devDependency.
 */
import { requestedTarget, stageBun } from "./bun-runtime/stage.mjs";

await stageBun(requestedTarget());
