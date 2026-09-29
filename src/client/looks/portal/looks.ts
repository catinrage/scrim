/**
 * The portal gun's look (P7a's recipe: a definition, a look, a model): held
 * like a rifle, nothing to reload, an `energy` fire style (no flash, casing or
 * smoke: its bolts are its projectiles' looks), its bolt's zap as its launch
 * sound (audio/synth-portal.ts), and its kill-feed icon — the white shell,
 * the coils, the emitter's claws. Its model is model.ts.
 *
 * And how the portals look, by end (PORTAL_ENDS: 0 blue, 1 orange): the
 * colours of their rims and swirls, their windows' tint, the light they spill
 * and their sparks — read by the portal renderer, the window pass and the
 * effects (client/renderers/portal.ts, render/portal-views.ts,
 * client/systems/portal-effects.ts).
 */
import type { IconDef, ItemLook } from "../types";

/** A linear HDR colour. */
type RGB = readonly [number, number, number];

export const PORTAL_GUN_LOOK: ItemLook = {
  id: "portal-gun",
  model: "portal-gun",
  hold: "rifle",
  reload: "none",
  fire: "energy",
  sound: { draw: "rifle", clatter: 0.7, launch: "portal" },
  icon: "portal-gun",
};

export const PORTAL_LOOKS: readonly ItemLook[] = [PORTAL_GUN_LOOK];

/** Side on, emitter to the right: the rounded shell, the grip, the coils' ridges, the claws round the core. */
export const PORTAL_ICONS: readonly IconDef[] = [
  {
    id: "portal-gun",
    path: [
      "M3 9.6C3 6.4 6.2 4.4 11 4.4H33.5C36.2 4.4 37.8 5.4 38.6 6.6H44.5V12.6H38.6C37.8 13.9 36.2 14.8 33.5 14.8H21.6L20.2 19.2H15.3L16.2 14.8H11C6.2 14.8 3 12.8 3 9.6Z",
      "M12 6.2H30V7.4H12Z",
      "M39.8 5.6H41.4V13.6H39.8ZM42.4 5.6H44V13.6H42.4Z",
      "M44.5 7.2L47.5 5.4H54L60.5 2.6L56 6.6H48.4ZM44.5 12L47.5 13.8H54L60.5 16.6L56 12.6H48.4Z",
      "M49 9.6C49 8.2 50.2 7.2 51.6 7.2C53 7.2 54.2 8.2 54.2 9.6C54.2 11 53 12 51.6 12C50.2 12 49 11 49 9.6Z",
    ].join(""),
  },
];

/** How one end of a pair looks (linear HDR colours). */
export interface PortalEndLook {
  readonly end: number;
  /** The rim of the opening and the swirl's bright threads. */
  readonly rim: RGB;
  /** The deep colour inside, and its window's rim and tint. */
  readonly core: RGB;
  /** The light it spills on the floor and walls round it. */
  readonly light: RGB;
  /** Its sparks and motes. */
  readonly spark: RGB;
  /** Its bolt in flight: the hot core and the glow round it. */
  readonly bolt: RGB;
}

export const PORTAL_ENDS: readonly PortalEndLook[] = [
  { end: 0, rim: [0.45, 1.45, 3.8], core: [0.03, 0.22, 0.75], light: [0.22, 0.7, 1.7], spark: [0.7, 1.8, 3.6], bolt: [0.8, 2.2, 5.0] },
  { end: 1, rim: [3.8, 1.25, 0.18], core: [0.8, 0.24, 0.02], light: [1.7, 0.62, 0.1], spark: [3.6, 1.6, 0.35], bolt: [5.0, 1.9, 0.4] },
];

/** The look of end `end` (0 blue; anything else orange). */
export const endLook = (end: number): PortalEndLook => PORTAL_ENDS[end === 1 ? 1 : 0]!;
