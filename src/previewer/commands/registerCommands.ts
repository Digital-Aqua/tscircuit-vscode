import * as vscode from "vscode"
import type { PreviewerDefinition } from "../PreviewerDefinition"
import type { PreviewManager } from "../preview/PreviewManager"
import { openPreviewCommand } from "./openPreview"

/**
 * Register the commands every previewer contributes: one per view, plus
 * `<id>.openSource`. They must also be declared in package.json.
 */
export function registerCommands(
  context: vscode.ExtensionContext,
  definition: PreviewerDefinition,
  previews: PreviewManager,
): void {
  for (const view of definition.views) {
    context.subscriptions.push(
      vscode.commands.registerCommand(view.commandId, (commandArgument?: unknown) =>
        openPreviewCommand(definition, previews, view, commandArgument),
      ),
    )
  }

  context.subscriptions.push(
    vscode.commands.registerCommand(`${definition.id}.openSource`, () => previews.openFocusedSource()),
  )
}
