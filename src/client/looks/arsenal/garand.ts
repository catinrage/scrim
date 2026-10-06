/**
 * The M1 Garand's look, kill-feed icon and voice (the gun: sim/content/arsenal/garand.ts; its model:
 * garand-model.ts). APPEND ONLY.
 *
 * A full-power .30-06 from a long barrel with nothing on its muzzle: a big flash and a hard kick, a heavy splash
 * behind a body, a tracer every other round; brass flying up out of the open top. No magazine falls in a reload —
 * the clip leaves by itself: thrown up out of the action, spinning, with the last round (the sim's `clip` event: its
 * `clip` look here, its ping audio/synth-clip.ts), and the clip's brass shows in the receiver only while it is loaded
 * (`showsLoad`). The new clip goes in from above (its magazine well is on top), the firing hand on the operating
 * rod's handle at the end (`bolt-right`), and the bolt slams home on it (its reload's last sound: one sharp clack).
 * Its report: a deep, round boom with a long roll behind it — rounder and lower than the 7.62 NATO auto-snipers'
 * bark — and the operating rod's clack right after it.
 */
import type { SplashLook } from "../../wall-splash";
import type { IconDef, ItemLook } from "../types";

/** A linear colour (core/math RGB). */
type RGB = [number, number, number];

const BRASS: RGB = [0.88, 0.56, 0.16];
/** The clip's parkerised spring steel, dark grey. */
const CLIP_STEEL: RGB = [0.17, 0.17, 0.155];
/** A full-power rifle round's exit wound: the auto-snipers'. */
const SPLASH: SplashLook = { spread: 0.46, wound: 0.24, count: 150, size: 0.018, mist: 0.9, core: 0.75, drips: [3, 5], dripLength: [0.3, 1.0], dripWidth: 0.009, foot: 0.36, footChance: 1 };

export const GARAND_LOOK: ItemLook = {
  id: "garand",
  model: "garand",
  hold: "rifle",
  // A long gun: a little further forward and up on the shoulder.
  holdOffset: { forward: 0.02, up: 0.012 },
  reload: "bolt-right",
  fire: "gun",
  gun: {
    flash: 0.42,
    stretch: 2.1,
    light: 1.4,
    reach: 8,
    kick: 0.22,
    shake: 0.09,
    casing: { width: 0.029, stretch: 1.9, color: BRASS, delay: 0 },
    mag: null,
    smoke: 3,
    tracer: 1.05,
    splash: SPLASH,
    clip: { width: 0.024, stretch: 1.25, color: CLIP_STEEL },
  },
  showsLoad: true,
  sound: {
    shot: {
      crack: { freq: 2900, decay: 0.013, gain: 1.45 },
      body: { freq: 860, to: 300, q: 0.62, decay: 0.18, gain: 2.45 },
      thump: { f0: 80, f1: 31, decay: 0.2, gain: 0.95 },
      tail: { freq: 640, to: 150, decay: 1.2, gain: 0.45 },
      roll: { at: 0.26, freq: 400, decay: 0.95, gain: 0.18 },
      action: { at: 0.028, freq: 2700, gain: 0.2 },
    },
    casing: "brass",
    casingDelay: 0.36,
    reload: { light: 1, bolt: "slide" },
    draw: "rifle",
    clatter: 1.1,
  },
  icon: "garand",
};

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/**
 * Side view, muzzle to the right: the butt with its drop, the receiver with the aperture sight on its heel, the
 * trigger guard's loop (a hole), the long forend and handguards, the front band, the bare barrel, the gas cylinder
 * with the front sight on top. Shapes meet edge to edge (the icons are filled even-odd).
 */
export const GARAND_ICON: IconDef = {
  id: "garand",
  path: [
    "M1 9.2L16.8 7.4V11.6L13.4 12Q10 12.4 7.6 14.4L2.8 17.4H1Z",
    R(16.8, 6.2, 12.2, 4.4),
    R(17.4, 4.2, 2.8, 2),
    R(16.8, 10.6, 12.2, 1.4),
    "M19.8 12H25.6Q25.6 15.8 22.4 15.8H19.8ZM21 12V14.6H22.4Q24.3 14.6 24.4 12Z",
    "M29 6.8H50.6L51.4 7.6V11.2L50.6 12H29Z",
    R(51.4, 7.2, 1.4, 4.4),
    R(52.8, 8, 3.4, 1.6),
    R(56.2, 7.6, 6.4, 3.2),
    "M60.2 7.6L60.8 4.6H61.8L62.4 7.6Z",
    R(62.6, 8, 0.9, 1.6),
  ].join(""),
};
