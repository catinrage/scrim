/**
 * Scrim Standard Tactical HUD — Built-in 100% Scrim Surface `PackageUiBundle` (`std/hud`).
 *
 * Runs inside the exact same hardened `<iframe sandbox="allow-scripts">` and `window.ScrimUI`
 * contract as every community custom game UI — zero privileged DOM access — while inheriting
 * Scrim's live typography (Cinzel + Jost), tokens, circular compass radar, weapon silhouettes,
 * sliding tile bar, and mode bar CSS for pixel-for-pixel native visual parity.
 */
import type { PackageUiBundle } from "../../../packages/ui";
import { STD_HUD_CSS } from "./css";
import { STD_HUD_EXTRA_CSS } from "./css-extra";
import { STD_HUD_HTML } from "./html";
import { STD_HUD_JS } from "./js";
import { STD_HUD_RADAR_JS } from "./radar-js";

const enc = new TextEncoder();

/** Collect live same-origin CSS rules (fonts, tokens, native HUD stylesheets) from the host document. */
function extractHostHudCss(): string {
  if (typeof document === "undefined" || !document.styleSheets) return "";
  const chunks: string[] = [];
  for (let i = 0; i < document.styleSheets.length; i++) {
    const sheet = document.styleSheets[i]!;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (let j = 0; j < rules.length; j++) {
      const text = rules[j]!.cssText;
      // Never copy Surface host suppression rules into the iframe itself.
      if (text.includes(".is-surface-hud") || text.includes(".hud-hide-") || text.includes(".surface-host")) continue;
      chunks.push(text);
    }
  }
  if (chunks.length === 0) return "";
  return `${chunks.join("\n")}\nhtml, body { background: transparent !important; }\n`;
}

/** Build the default Scrim Standard Tactical HUD bundle for `SurfaceHost`. */
export function defaultHudBundle(): PackageUiBundle {
  const hostCss = extractHostHudCss();
  const fullCss = hostCss ? `${hostCss}\n${STD_HUD_EXTRA_CSS}` : `${STD_HUD_CSS}\n${STD_HUD_EXTRA_CSS}`;
  const fullJs = `${STD_HUD_RADAR_JS}\n${STD_HUD_JS}`;
  const files = new Map<string, Uint8Array>([
    ["ui/index.html", enc.encode(STD_HUD_HTML)],
    ["ui/hud.css", enc.encode(fullCss)],
    ["ui/hud.js", enc.encode(fullJs)],
  ]);
  return {
    entry: "ui/index.html",
    files,
    hud: "default",
    crosshair: true,
  };
}
