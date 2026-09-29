/**
 * Icons as inline SVG (the kill feed, the ammo corner, the belts' chips, the
 * respawn prompt): an icon's path (client/looks ICONS — CS2D style: side
 * view, muzzle to the right, so "killer ⌐╦═ victim" reads along the shot) in
 * its 64 × 20 viewBox, filled with the current text colour. What dealt a blow
 * shows its look's icon (`iconOf`).
 */
import { ICONS, WORLD_ICON } from "../client/looks";

/** Inline SVG for an icon (one that is not in ICONS shows the world's). */
export function glyphSvg(icon: string, className = "glyph"): string {
  const path = (ICONS.find(icon) ?? ICONS.get(WORLD_ICON)).path;
  return `<svg class="${className}" viewBox="0 0 64 20" aria-hidden="true" fill="currentColor" fill-rule="evenodd"><path d="${path}"/></svg>`;
}
