import type * as vscode from "vscode"
import { activatePreviewer } from "../previewer/activatePreviewer"
import { createTscircuitDefinition } from "./definition"

let previewer: vscode.Disposable | undefined

export function activate(context: vscode.ExtensionContext): void {
  previewer = activatePreviewer(context, createTscircuitDefinition(context.extensionPath))
}

export function deactivate(): void {
  previewer?.dispose()
  previewer = undefined
}
