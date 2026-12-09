/**
 * Scrim Standard Tactical HUD (`std/hud`) packaged as a standard `PackageUiBundle`.
 *
 * Runs inside the exact same strict-CSP `<iframe sandbox="allow-scripts">` Surface runtime
 * as any community custom UI package, consuming ONLY `window.ScrimUI`.
 */
import type { PackageUiBundle } from "../../../packages/ui";
import { STD_HUD_CSS } from "./css";
import { STD_HUD_EXTRA_CSS } from "./css-extra";
import { STD_HUD_HTML } from "./html";
import { STD_HUD_JS } from "./js";

const enc = new TextEncoder();

let cachedBundle: PackageUiBundle | null = null;

/** Return Scrim's standard tactical HUD packaged as a read-only `PackageUiBundle`. */
export function defaultHudBundle(): PackageUiBundle {
  if (!cachedBundle) {
    const files = new Map<string, Uint8Array>([
      ["ui/index.html", enc.encode(STD_HUD_HTML)],
      ["ui/hud.css", enc.encode(STD_HUD_CSS + STD_HUD_EXTRA_CSS)],
      ["ui/hud.js", enc.encode(STD_HUD_JS)],
    ]);
    cachedBundle = {
      entry: "ui/index.html",
      files,
      hud: "default",
    };
  }
  return cachedBundle;
}
