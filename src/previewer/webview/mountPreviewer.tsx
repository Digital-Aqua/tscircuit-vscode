import { createRoot } from "react-dom/client"
import { App, type ViewerRegistry } from "./App"
import "./shell.css"

/**
 * The webview entry point of every previewer: draw the page's view with the
 * matching viewer. Call once from the tool's own webview `index.tsx`.
 */
export function mountPreviewer(viewers: ViewerRegistry): void {
  const root = document.getElementById("root")
  if (root) {
    createRoot(root).render(<App viewers={viewers} />)
  }
}
