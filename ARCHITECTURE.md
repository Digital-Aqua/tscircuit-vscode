# Architecture

An editor extension that rebuilds your project in the background whenever you edit it, and shows the result in preview panels.

The code is split in two:

- **`src/previewer/`** is the generic machinery. It knows nothing about any particular tool.
- **`src/tscircuit/`** is everything specific to tscircuit. A new tool (e.g. build123d) is a sibling folder that supplies its own `PreviewerDefinition`.

`previewer/` must never import from a tool's folder (`test/unit/previewer/independence.test.mjs` enforces it).

## One edit, end to end

```
save a file
  -> BackgroundBuild    debounce, bump generation, kill any running build   (previewer/build)
  -> definition.planBuild         what to run (tscircuit: bundled Bun + project's CLI)
  -> BuildProcess                 run it; check the artifact really was rewritten
  -> definition.readArtifact      parse the output (tscircuit: circuit.json)
  -> PreviewManager -> PreviewPanel   post { generation, payload } to each open view   (previewer/preview)
  -> webview viewer               draw the payload (tscircuit: schematic, PCB, 3D)    (tscircuit/webview)
```

Opening a view: `commands/` checks trust, `definition.resolveProject` finds the project and entry file, and `PreviewManager` opens the panel (one background build per project entry, shared by its views).

## What a tool supplies

Everything is in one `PreviewerDefinition` (`previewer/PreviewerDefinition.ts`); `tscircuit/definition.ts` is the example.

| Concern | Field |
| --- | --- |
| Views (command, tab, icon) | `views` |
| Which editor files qualify | `isPreviewableFile`, `isInProject` |
| Find project and entry | `resolveProject` |
| What counts as source | `isSourceFile` |
| How to build | `planBuild` |
| Where the output lands, how to read it | `artifactPath`, `readArtifact` |
| Webview bundle and allowed remote origins | `webview` |

Plus a webview entry that registers one viewer per view id (`tscircuit/webview/index.tsx`) and the matching entries in `package.json` (`test/unit/tscircuit/manifest.test.mjs` checks they agree).

## Repo layout

| Path | Purpose |
| --- | --- |
| `src/previewer/` | generic pipeline, panels, commands, webview shell |
| `src/tscircuit/` | tscircuit definition, project lookup, CLI/Bun, viewers |
| `build/` | build tooling: `bundle.mjs` (esbuild), `stage-bun.mjs`, `package-vsix.mjs` |
| `out/` | bundled JavaScript (generated) |
| `resources/` | icons; `resources/bun/` is the staged runtime (generated) |
| `sample/` | an example tscircuit project |
| `test/` | tests, mirroring `src/` |
