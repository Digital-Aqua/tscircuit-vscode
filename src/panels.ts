import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { BuildSession, type BuildState } from "./buildSession";
import type { Project } from "./project";
import { isWebviewMessage, type HostToWebviewMessage } from "./protocol";

export type PreviewView = "schematic" | "pcb" | "3d";

const VIEW_TYPE: Record<PreviewView, string> = {
  schematic: "tscircuit.schematic",
  pcb: "tscircuit.pcb",
  "3d": "tscircuit.3d",
};

const VIEW_TITLE: Record<PreviewView, string> = {
  schematic: "Schematic",
  pcb: "PCB",
  "3d": "3D",
};

const VIEW_ICON: Record<PreviewView, string> = {
  schematic: "tscircuit-schematic",
  pcb: "tscircuit-pcb",
  "3d": "tscircuit-3d",
};

interface LivePanel {
  panel: vscode.WebviewPanel;
  ready: boolean;
  generationSeen: number;
}

interface LiveSession {
  key: string;
  project: Project;
  session: BuildSession;
  panels: Map<PreviewView, LivePanel>;
  subscription: vscode.Disposable;
}

const sessions = new Map<string, LiveSession>();
let focused: { key: string; view: PreviewView } | undefined;

export async function openPreview(
  context: vscode.ExtensionContext,
  output: vscode.OutputChannel,
  view: PreviewView,
  project: Project,
): Promise<void> {
  const live = getOrCreateSession(context, output, project);
  const iconPath = new vscode.ThemeIcon(VIEW_ICON[view]) as unknown as vscode.Uri;
  const existing = live.panels.get(view);
  if (existing) {
    existing.panel.iconPath = iconPath;
    existing.panel.reveal(vscode.ViewColumn.Beside, false);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    VIEW_TYPE[view],
    VIEW_TITLE[view],
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, "dist")],
    },
  );

  panel.iconPath = iconPath;

  const livePanel: LivePanel = { panel, ready: false, generationSeen: -1 };
  live.panels.set(view, livePanel);

  panel.onDidDispose(() => {
    live.panels.delete(view);
    if (focused?.key === live.key && focused.view === view) {
      focused = undefined;
      void vscode.commands.executeCommand("setContext", "tscircuit.previewFocused", false);
    }
    if (live.panels.size === 0) disposeSession(live.key);
  });

  panel.onDidChangeViewState(() => {
    if (!panel.active) return;
    focused = { key: live.key, view };
    void vscode.commands.executeCommand("setContext", "tscircuit.previewFocused", true);
  });

  panel.webview.onDidReceiveMessage((message: unknown) => {
    if (!isWebviewMessage(message)) return;
    livePanel.ready = true;
    postState(livePanel, live.session.state);
  });
  panel.webview.html = html(panel.webview, context, view);

  if (panel.active) {
    focused = { key: live.key, view };
    void vscode.commands.executeCommand("setContext", "tscircuit.previewFocused", true);
  }
}

export async function openFocusedSource(): Promise<void> {
  const entry = focusedEntry();
  if (!entry) {
    void vscode.window.showInformationMessage(
      "Focus a tscircuit Schematic, PCB, or 3D panel to open its entry source.",
    );
    return;
  }
  const document = await vscode.workspace.openTextDocument(entry);
  await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.One });
}

export function focusedProject(resource?: vscode.Uri): Project | undefined {
  if (!focused) return undefined;
  const live = sessions.get(focused.key);
  const panel = live?.panels.get(focused.view);
  if (!live || !panel) return undefined;
  // The preview tab stays the right project when its toolbar command receives
  // the webview resource, even if the panel's active flag has already flipped.
  if (panel.panel.active || isPreviewResource(resource)) return live.project;
  return undefined;
}

function isPreviewResource(resource: vscode.Uri | undefined): boolean {
  return resource?.scheme === "webview-panel" || resource?.scheme === "vscode-webview";
}

export function disposePanels(): void {
  for (const key of [...sessions.keys()]) disposeSession(key);
  focused = undefined;
  void vscode.commands.executeCommand("setContext", "tscircuit.previewFocused", false);
}

function focusedEntry(): vscode.Uri | undefined {
  if (!focused) return undefined;
  return sessions.get(focused.key)?.project.entrypoint;
}

function getOrCreateSession(
  context: vscode.ExtensionContext,
  output: vscode.OutputChannel,
  project: Project,
): LiveSession {
  const key = sessionKey(project);
  const existing = sessions.get(key);
  if (existing) return existing;

  const session = new BuildSession(project, context, output);
  const live: LiveSession = {
    key,
    project,
    session,
    panels: new Map(),
    subscription: session.onDidChange(() => {
      for (const panel of live.panels.values()) postState(panel, session.state);
    }),
  };
  sessions.set(key, live);
  session.start();
  return live;
}

function disposeSession(key: string): void {
  const live = sessions.get(key);
  if (!live) return;
  sessions.delete(key);
  live.subscription.dispose();
  for (const panel of live.panels.values()) panel.panel.dispose();
  live.panels.clear();
  live.session.dispose();
}

function postState(panel: LivePanel, state: BuildState): void {
  if (!panel.ready) return;
  if (state.generation < panel.generationSeen) return;
  panel.generationSeen = state.generation;
  void panel.panel.webview.postMessage(toMessage(state));
}

function toMessage(state: BuildState): HostToWebviewMessage {
  if (state.type === "loading") {
    return { type: "loading", generation: state.generation, circuitJson: state.circuitJson, message: state.message, stale: state.stale };
  }
  if (state.type === "render") {
    return {
      type: "render",
      generation: state.generation,
      circuitJson: state.circuitJson ?? [],
      stale: state.stale === true,
    };
  }
  return {
    type: "error",
    generation: state.generation,
    message: state.message ?? "Build failed",
    circuitJson: state.circuitJson,
    stale: state.stale === true,
  };
}

function sessionKey(project: Project): string {
  return `${project.root.toString()}\n${project.entrypoint.toString()}`;
}

function html(webview: vscode.Webview, context: vscode.ExtensionContext, view: PreviewView): string {
  const nonce = randomBytes(32).toString("base64");
  const script = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", "webview.js"));
  const stylesheet = webview.asWebviewUri(vscode.Uri.joinPath(context.extensionUri, "dist", "webview.css"));
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    // Manifold's Emscripten build creates WASM invokers with `new Function`.
    // `wasm-unsafe-eval` allows compiling the module, not that constructor.
    `script-src 'nonce-${nonce}' 'wasm-unsafe-eval'${view === "3d" ? " 'unsafe-eval'" : ""} https://cdn.jsdelivr.net`,
    "worker-src blob:",
    `img-src ${webview.cspSource} blob: data: https://cdn.jsdelivr.net https://unpkg.com`,
    `font-src ${webview.cspSource} data: https://cdn.jsdelivr.net https://unpkg.com`,
    `connect-src ${webview.cspSource} https://cdn.jsdelivr.net https://unpkg.com https://raw.githubusercontent.com`,
  ].join("; ");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${VIEW_TITLE[view]}</title>
<link rel="stylesheet" href="${stylesheet}">
</head>
<body data-view="${view === "3d" ? "cad" : view}">
<div id="root"></div>
<script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
}
