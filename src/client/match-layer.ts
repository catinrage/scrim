/**
 * The page's layer for a match's DOM: `#ui` (src/index.html), where the HUD,
 * its panels and its menus are built (ui/game-ui.ts) and the team pings'
 * markers (client/systems/pings.ts). It is the match's: whatever a client
 * system mounts there — and the states set on it (`has-panel`, `has-mode` …)
 * — is taken out when the match ends (client/game.ts `dispose`), so nothing a
 * system forgot stays on the page for the next match.
 */

/** The layer, or null outside a page (tests, a headless game). */
export const matchLayer = (): HTMLElement | null => (typeof document === "undefined" ? null : document.getElementById("ui"));

/** Take everything out of the layer, and the states a match set on it and on the page (the pointer of a menu). */
export function clearMatchLayer(): void {
  const root = matchLayer();
  if (!root) return;
  root.replaceChildren();
  root.className = "";
  document.body.classList.remove("ui-cursor");
}
