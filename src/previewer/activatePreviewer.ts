import * as vscode from "vscode"
import { registerCommands } from "./commands/registerCommands"
import type { PreviewerDefinition } from "./PreviewerDefinition"
import { PreviewManager } from "./preview/PreviewManager"
import { trackProjectContext } from "./project/projectContext"

/**
 * Start a previewer for `definition`: register its commands, keep the editor
 * toolbar context in step, and open previews on demand. Call from `activate`.
 *
 * Dispose the result from `deactivate`. It closes every preview and stops
 * every background build.
 */
export function activatePreviewer(
  context: vscode.ExtensionContext,
  definition: PreviewerDefinition,
): vscode.Disposable {
  const output = vscode.window.createOutputChannel(definition.displayName)
  const previews = new PreviewManager(definition, context.extensionUri, output)
  const previewer: vscode.Disposable = {
    dispose() {
      previews.dispose()
      output.dispose()
    },
  }

  context.subscriptions.push(previewer)
  registerCommands(context, definition, previews)
  trackProjectContext(context, definition)
  return previewer
}
