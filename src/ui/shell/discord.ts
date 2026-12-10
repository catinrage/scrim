/**
 * The developer's Discord on the main menu (ui/css/discord.css): a plate under the feed, the Discord mark on its
 * blurple badge, that opens the profile. Pointer only, as the scene's corner is: the menu's own devices never reach it.
 *
 * In a browser it opens in a tab of its own; inside the desktop app the window keeps to the game's site and hands a
 * link anywhere else to the system's browser (desktop/window.ts `keepOnSite`).
 */
import { el, fromHtml } from "../dom";

/** Official Scrim Discord community invite. */
export const DISCORD_URL = "https://discord.gg/vnHCYHsHek";

/** The Discord mark (its brand kit's "Clyde"), drawn in the badge's ink. */
const MARK = `<svg class="shell-discord-mark" viewBox="0 0 127.14 96.36" aria-hidden="true" fill="currentColor"><path d="M107.7 8.07A105.15 105.15 0 0 0 81.47 0a72.06 72.06 0 0 0-3.36 6.83 97.68 97.68 0 0 0-29.11 0A72.37 72.37 0 0 0 45.64 0a105.89 105.89 0 0 0-26.25 8.09C2.79 32.65-1.71 56.6.54 80.21a105.73 105.73 0 0 0 32.17 16.15 77.7 77.7 0 0 0 6.89-11.11 68.42 68.42 0 0 1-10.85-5.18c.91-.66 1.8-1.34 2.66-2a75.57 75.57 0 0 0 64.32 0c.87.71 1.76 1.39 2.66 2a68.68 68.68 0 0 1-10.87 5.19 77 77 0 0 0 6.89 11.1 105.25 105.25 0 0 0 32.19-16.14c2.64-27.38-4.51-51.11-18.9-72.15ZM42.45 65.69C36.18 65.69 31 60 31 53s5-12.74 11.43-12.74S54 46 53.89 53s-5.05 12.69-11.44 12.69Zm42.24 0C78.41 65.69 73.25 60 73.25 53s5-12.74 11.44-12.74S96.23 46 96.12 53s-5.04 12.69-11.43 12.69Z"/></svg>`;

/** Out of the page: an arrow to the top right. */
const OUT = `<svg class="shell-discord-out" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M3.5 8.5 8.5 3.5M4.5 3.5h4v4"/></svg>`;

/** The plate: the badge, "Discord" in the display face, who it reaches under it. */
export function discordLink(url = DISCORD_URL): HTMLAnchorElement {
  const link = el("a", "shell-discord shell-rise");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.draggable = false;
  // (Out of the keyboard's way: Enter is the menu's, and a link that kept the focus after a click would take it.)
  link.tabIndex = -1;
  link.setAttribute("aria-label", "Join the Scrim Discord community");
  const badge = el("span", "shell-discord-badge");
  badge.append(fromHtml(MARK));
  const text = el("span", "shell-discord-text");
  const name = el("span", "shell-discord-name", "Discord");
  name.append(fromHtml(OUT));
  text.append(name, el("span", "shell-discord-note k-label", "Join community"));
  link.append(badge, text);
  link.addEventListener("click", () => link.blur());
  return link;
}
