# tscircuit Preview

Desktop VS Code and Cursor extension that previews a saved tscircuit board in three read-only editor panels: **Schematic**, **PCB**, and **3D**. The TypeScript editor stays the place you edit the board.

The prototype has been tested on Linux x64; other extension hosts and tscircuit versions have not yet been verified.

This project is licensed under the MIT License. See [LICENSE](LICENSE).

## Develop and package

Use Node.js 24 or newer and npm to build the extension:

```sh
npm install
npm run package -- --stage-only
npm run build
```

Press F5 to launch an Extension Development Host. The staging command uses the official `bun` npm dependency for the current host; no Bun installation is needed.

Run `npm test` for unit tests. After installing the sample dependencies below, `npm run test:host` runs the desktop extension-host test; set `VSCODE_EXECUTABLE_PATH` to an existing VS Code or Cursor executable to avoid downloading VS Code. On a headless Linux machine, run it under `xvfb-run -a`.

To package a platform-specific VSIX, run `npm run package -- --target linux-x64` (substitute another supported VS Code target as needed). Cross-packaging fetches and verifies the corresponding official Bun npm tarball at build time. Bun bundles LGPL-licensed JavaScriptCore and other third-party code; review [Bun's license and relinking information](https://github.com/oven-sh/bun/blob/bun-v1.4.5/LICENSE.md) before distributing a VSIX.

## Prerequisites

- Desktop VS Code or Cursor (the extension manifest asks for VS Code `^1.96.0`).
- A trusted workspace folder that contains the circuit project (see [Workspace trust](#workspace-trust)).
- For the circuit project only: a package manager that can install that project's dependencies (npm is enough for the sample). The preview does not run `npm install`, `npx`, or `tsci dev`, and it does not download Bun on first launch.

You do not need a global `tscircuit` install or a user-installed Bun for the preview.

## Extension runtime

The extension runs one local build. It executes the **project's** installed `tscircuit/cli.mjs` with Bun that is **packaged inside the extension** (`bin/bun` or `bin/bun.exe`), with the project directory as the working directory and no shell. The CLI and tscircuit packages stay dependencies of the circuit project.

Supported extension hosts are desktop Linux, macOS, and Windows where an official Bun binary exists for that x64 or arm64 target. Other architectures and C libraries are rejected. The binary runs on the extension host, including when that host is remote. Packaging and execution on hosts other than the machine used for development are not claimed here.

Node is not a substitute for that Bun process.

## Install the sample project

The sample is a separate circuit project. From the repository root:

```sh
cd sample
npm install
```

That installs the pinned versions in `sample/package.json`:

| Package | Version |
| --- | --- |
| `tscircuit` | 0.0.3321 |
| `react` | 19.1.10 |
| `react-dom` | 19.1.10 |

The sample pins TypeScript 5.9.3 and `@types/react` 19.1.17. Its `tsconfig` loads the official `tscircuit` types for editor checking. The type graph is large and may cause the TypeScript language server to approach its memory limit. The CLI build does not use that tsconfig. Compatibility is not claimed for every tscircuit version.

Open the repository (or the `sample` folder) as the workspace. The sample entry is `sample/index.tsx`. There is no `tscircuit.config.json`, so entry resolution uses `index.tsx` when you open a preview from that project. `index.tsx` imports `components/StatusLed.tsx`.

The board is a resistor (`0402`) and an LED (`0603`) on an A4 schematic sheet, with fixed schematic and PCB positions and two named traces. `index.tsx` passes a `partsEngine` whose `findPart` returns no supplier part numbers, so the sample does not name JLCPCB or other remote parts. Footprints are built-in names. With tscircuit 0.0.3321 the LED still produces a missing-manufacturer-part-number warning; schematic, PCB, and CAD elements are still emitted. `doNotPlace` removes the CAD elements, so the sample does not set it. This does not make the CLI or the 3D viewer offline; see [Network](#network).

`sample/package.json` has a `build` script that runs the same project-local CLI through a Bun already on your `PATH`. The extension does not use that script. It uses its bundled Bun.

## Commands and panels

The extension manifest registers these commands under the **tscircuit** category. Each preview command opens or reveals an editor webview beside the source:

- **Open Schematic** (`tscircuit.openSchematic`)
- **Open PCB** (`tscircuit.openPcb`)
- **Open 3D** (`tscircuit.open3d`)

When the active editor is a `.tsx` file in a project that has the local tscircuit CLI installed, or a Schematic, PCB, or 3D tab is active, the editor title toolbar shows one **tscircuit** menu. It lists Schematic, PCB, and 3D, then a disabled BOM placeholder. On a preview tab it also lists Open Entry Source. The menu icon is the thin Phosphor blueprint glyph; the three views use cpu, circuitry, and cube. Those view glyphs are also the preview tab icons, and they use the workbench icon color. Preview commands use that same project walk: the nearest `package.json` inside the workspace that has the local tscircuit CLI.

Each panel is independent. VS Code or Cursor tabs and split groups control layout. There is no tab strip inside the webview. Panels for the same project and entry share one build: the first open starts it, and another panel uses that result.

A panel stays bound to the project and entry it was opened for. Changing the active editor does not switch that panel to a different circuit.

**Open Entry Source** (`tscircuit.openSource`) on a panel opens the entry file used for that preview. Invoking a preview command from a source file opens that preview. Navigation is file-level only.

Entrypoint resolution, when you do not pass a specific file:

1. `mainEntrypoint` in `tscircuit.config.json` in the project, if that file exists.
2. Otherwise `index.tsx`.
3. If neither exists, you are asked to pick an entry TSX file.

The project is the nearest `package.json` at or above the source file, still inside the workspace folder that contains it. Multi-root workspaces use that containing folder. If no workspace folder can be resolved, the extension reports that instead of building.

## On save

Rebuilds run when relevant saved project source or config changes, including changes made outside the editor. Edits that are not saved do not rebuild. Dirty buffers are not saved for you. When a buffer that affects the build is dirty, the preview is marked as showing the last saved files.

`dist`, `node_modules`, `.tscircuit`, and extension output are ignored so a build does not trigger another build. A newer build replaces an older in-flight result. After a failed build, the panel shows the error; a previous render, if kept, is labeled stale.

## Workspace trust

The extension does not run in an untrusted workspace. Building runs project code with the privileges of the user account that runs the extension host. Trust the workspace before expecting a preview.

## Artifacts

A successful CLI build writes the project's normal `dist/` and `.tscircuit/` artifacts. The preview reads circuit JSON only after the current build succeeds and the output checks out. It does not delete existing `dist` files to force a clean build. The sample gitignores both directories.

Full build logs go to the extension output channel.

## What the preview does not do

- Component selection, cross-highlighting, source maps, or jumping from a drawn part to its JSX.
- Editing the board from Schematic, PCB, or 3D. Those views are read-only. PCB is not an editor (`allowEditing` is off).
- Replacing the TypeScript editor with a custom editor.
- Installing dependencies, running a dev server, or offering a second build path.
- Guaranteeing offline operation or identical results on untested tscircuit versions.

## Network

`tscircuit build` may use the network even when the board source only names local footprints. The 3D viewer currently loads its Manifold runtime from jsDelivr and may request model assets. The prototype is not an offline or air-gapped fixture; the webview restricts network access to its configured origins.

## Verification

The Linux x64 prototype has been checked with the sample, separate viewer browser smoke tests, a Cursor extension-host test and a platform-specific VSIX build. Visual rendering inside the editor, remote hosts, other operating systems and other tscircuit versions remain unverified.
