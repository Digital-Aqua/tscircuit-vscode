import path from "node:path";
import { pathToFileURL } from "node:url";

const receivers = [];
const disposeHandlers = [];
const viewStateHandlers = [];

export const mockState = {
  trusted: true,
  workspaceFolders: [],
  activeEditor: undefined,
  warningMessages: [],
  errorMessages: [],
  infoMessages: [],
  commands: [],
  executed: [],
  panels: [],
  outputLines: [],
  openDialogUris: undefined,
  contexts: [],
  activeEditorListeners: [],
  watchers: [],
  saveListeners: [],
  changeListeners: [],
  trustListeners: [],
  findFiles: [],
  quickPickResult: undefined,
  documents: [],
};

export function resetMock() {
  mockState.trusted = true;
  mockState.workspaceFolders = [];
  mockState.activeEditor = undefined;
  mockState.warningMessages.length = 0;
  mockState.errorMessages.length = 0;
  mockState.infoMessages.length = 0;
  mockState.commands.length = 0;
  mockState.executed.length = 0;
  mockState.panels.length = 0;
  mockState.outputLines.length = 0;
  mockState.openDialogUris = undefined;
  mockState.contexts.length = 0;
  mockState.activeEditorListeners.length = 0;
  mockState.watchers.length = 0;
  mockState.saveListeners.length = 0;
  mockState.changeListeners.length = 0;
  mockState.trustListeners.length = 0;
  mockState.findFiles = [];
  mockState.quickPickResult = undefined;
  mockState.documents = [];
  receivers.length = 0;
  disposeHandlers.length = 0;
  viewStateHandlers.length = 0;
}

export class Uri {
  constructor(fsPath) {
    this.scheme = "file";
    this.authority = "";
    this.fsPath = path.resolve(fsPath);
    this.path = this.fsPath;
    this.query = "";
    this.fragment = "";
  }

  static file(fsPath) {
    return new Uri(fsPath);
  }

  static joinPath(base, ...parts) {
    return new Uri(path.join(base.fsPath, ...parts));
  }

  static parse(value) {
    return new Uri(value.startsWith("file:") ? new URL(value).pathname : value);
  }

  with(change) {
    const next = new Uri(change.fsPath ?? change.path ?? this.fsPath);
    if (change.scheme) next.scheme = change.scheme;
    return next;
  }

  toString() {
    return pathToFileURL(this.fsPath).href;
  }

  toJSON() {
    return { scheme: this.scheme, path: this.path, fsPath: this.fsPath };
  }
}

export const ViewColumn = { One: 1, Beside: -2, Active: -1 };

export const workspace = {
  get isTrusted() {
    return mockState.trusted;
  },
  get workspaceFolders() {
    return mockState.workspaceFolders.map((uri) => ({
      uri,
      name: path.basename(uri.fsPath),
      index: 0,
    }));
  },
  getWorkspaceFolder(uri) {
    if (!uri) return undefined;
    const folders = [...mockState.workspaceFolders].sort(
      (a, b) => b.fsPath.length - a.fsPath.length,
    );
    return folders
      .filter((folder) => uri.fsPath === folder.fsPath || uri.fsPath.startsWith(folder.fsPath + path.sep))
      .map((folder) => ({ uri: folder, name: path.basename(folder.fsPath), index: 0 }))[0];
  },
  asRelativePath(uri) {
    const folder = workspace.getWorkspaceFolder(uri);
    if (!folder) return uri.fsPath;
    return path.relative(folder.uri.fsPath, uri.fsPath);
  },
  openTextDocument: async (uri) => ({
    uri: uri instanceof Uri ? uri : Uri.file(String(uri)),
    isDirty: false,
    getText: () => "",
  }),
  createFileSystemWatcher() {
    const callbacks = { change: [], create: [], delete: [] };
    const watcher = {
      callbacks,
      onDidChange(cb) {
        callbacks.change.push(cb);
        return { dispose() {} };
      },
      onDidCreate(cb) {
        callbacks.create.push(cb);
        return { dispose() {} };
      },
      onDidDelete(cb) {
        callbacks.delete.push(cb);
        return { dispose() {} };
      },
      dispose() {},
    };
    mockState.watchers.push(watcher);
    return watcher;
  },
  onDidSaveTextDocument(cb) {
    mockState.saveListeners.push(cb);
    return { dispose() {} };
  },
  onDidChangeTextDocument(cb) {
    mockState.changeListeners.push(cb);
    return { dispose() {} };
  },
  onDidGrantWorkspaceTrust(cb) {
    mockState.trustListeners.push(cb);
    return { dispose() {} };
  },
  async findFiles() {
    return mockState.findFiles;
  },
  get textDocuments() {
    return mockState.documents;
  },
  fs: {
    async readFile(uri) {
      const { readFile } = await import("node:fs/promises");
      return readFile(uri.fsPath);
    },
    async stat(uri) {
      const { stat } = await import("node:fs/promises");
      const info = await stat(uri.fsPath);
      return { type: info.isDirectory() ? 2 : 1, mtime: info.mtimeMs, size: info.size };
    },
  },
};

export const window = {
  get activeTextEditor() {
    return mockState.activeEditor;
  },
  onDidChangeActiveTextEditor(cb) {
    mockState.activeEditorListeners.push(cb);
    return { dispose() {} };
  },
  showWarningMessage: async (message, ...items) => {
    mockState.warningMessages.push({ message, items });
    return undefined;
  },
  showErrorMessage: async (message, ...items) => {
    mockState.errorMessages.push({ message, items });
    return undefined;
  },
  showInformationMessage: async (message, ...items) => {
    mockState.infoMessages.push({ message, items });
    return undefined;
  },
  showOpenDialog: async () => mockState.openDialogUris,
  showQuickPick: async (items) => {
    mockState.quickPickItems = items;
    return mockState.quickPickResult;
  },
  createOutputChannel(name) {
    return {
      name,
      append(text) {
        mockState.outputLines.push(String(text));
      },
      appendLine(text) {
        mockState.outputLines.push(String(text));
      },
      clear() {
        mockState.outputLines.length = 0;
      },
      show() {},
      dispose() {},
      replace() {},
    };
  },
  createWebviewPanel(viewType, title) {
    const localDispose = [];
    const localReceivers = [];
    const panel = {
      viewType,
      title,
      active: true,
      visible: true,
      disposed: false,
      webview: {
        html: "",
        cspSource: "vscode-webview:",
        options: {},
        asWebviewUri(uri) {
          return uri;
        },
        async postMessage(message) {
          panel.posted.push(message);
          return true;
        },
        onDidReceiveMessage(cb) {
          localReceivers.push(cb);
          receivers.push(cb);
          return { dispose() {} };
        },
      },
      posted: [],
      onDidDispose(cb) {
        localDispose.push(cb);
        disposeHandlers.push(cb);
        return { dispose() {} };
      },
      onDidChangeViewState(cb) {
        viewStateHandlers.push(cb);
        return { dispose() {} };
      },
      reveal() {
        panel.active = true;
      },
      dispose() {
        panel.disposed = true;
        for (const cb of localDispose) cb();
      },
      async deliver(message) {
        for (const cb of localReceivers) await cb(message);
      },
    };
    mockState.panels.push(panel);
    return panel;
  },
  showTextDocument: async (document) => {
    mockState.activeEditor = { document };
    return mockState.activeEditor;
  },
};

export const commands = {
  registerCommand(id, callback) {
    mockState.commands.push({ id, callback });
    return { dispose() {} };
  },
  async executeCommand(id, ...args) {
    mockState.executed.push({ id, args });
    const found = mockState.commands.find((command) => command.id === id);
    if (found) return found.callback(...args);
    return undefined;
  },
};

export const env = { appName: "Visual Studio Code" };

export const extensions = { all: [] };

export class EventEmitter {
  constructor() {
    this.listeners = new Set();
  }

  event = (listener) => {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  };

  fire(value) {
    for (const listener of this.listeners) listener(value);
  }

  dispose() {
    this.listeners.clear();
  }
}

export class RelativePattern {
  constructor(base, pattern) {
    this.base = base;
    this.pattern = pattern;
  }
}

export class ThemeIcon {
  constructor(id, color) {
    this.id = id;
    this.color = color;
  }
}

export class Disposable {
  static from(...items) {
    return {
      dispose() {
        for (const item of items) item.dispose?.();
      },
    };
  }
}

export const vscode = {
  Uri,
  ViewColumn,
  workspace,
  window,
  commands,
  env,
  extensions,
  RelativePattern,
  Disposable,
  EventEmitter,
  ThemeIcon,
};
