/**
 * The laser rifle's look (P7a's recipe: a definition, a look, a model — the model is model.ts): held like a rifle,
 * its energy cell lifted off the stock and a fresh one set down in a reload (`mag-rifle`: its well is over the bore),
 * the `beam` fire style — an emerald beam with a white-hot core, the light it throws along its length, its glow in
 * smoke, dust and mist, the emitter's glow, sparks and a molten spot cooling to a scorch where it burns
 * (client/systems/beams.ts) —, its loops (the charge hum, the crackle, the sizzle: audio/beam-loops.ts), the vent's
 * steam and hiss when it overheats, and its kill-feed icon.
 *
 * Emerald, so it reads as nothing else: not a tripwire's red, not a portal's blue or orange, not fire or a flare.
 */
import type { BeamLook, BeamVoice, IconDef, ItemLook } from "../types";

/** The beam: an emerald glow round a white-hot core; its light along its length and where it strikes. */
export const LASER_BEAM: BeamLook = {
  color: [0.22, 2.4, 0.5],
  core: [2.2, 4.2, 2.4],
  width: 0.014,
  glow: 0.09,
  light: [0.5, 3.9, 0.95],
  reach: 2.3,
  splash: [1.1, 4.6, 1.4],
  splashReach: 3.0,
  falloff: 1.6,
  muzzle: 0.085,
  sparks: 70,
  spot: 0.075,
  cool: 2.6,
  scatter: 1,
};

/** Its loops: a low hum charging up as it comes on, a crackling buzz over it, a sizzle where it burns. */
export const LASER_VOICE: BeamVoice = {
  hum: { from: 62, to: 196, gain: 0.17 },
  crackle: { freq: 2900, rate: 41, gain: 0.2 },
  sizzle: { freq: 4600, gain: 0.22 },
};

export const LASER_RIFLE_LOOK: ItemLook = {
  id: "laser-rifle",
  model: "laser-rifle",
  hold: "rifle",
  holdOffset: { forward: 0.03, up: 0 },
  reload: "mag-rifle",
  fire: "beam",
  beam: LASER_BEAM,
  sound: { draw: "rifle", clatter: 1.15, reload: { light: 1.2, bolt: "handle" }, overheat: "vent", beam: LASER_VOICE },
  icon: "laser-rifle",
};

export const LASER_LOOKS: readonly ItemLook[] = [LASER_RIFLE_LOOK];

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/**
 * Side on, the emitter to the right: the angled stock with the cell's capsule over it, the receiver, the grip, the
 * finned heat sink (its fins along the top), the fore grip, the three coils on the core, the flared collar and the
 * lens. The shapes meet edge to edge (the glyphs fill even-odd).
 */
export const LASER_ICONS: readonly IconDef[] = [
  {
    id: "laser-rifle",
    path: [
      "M2 7.4L18 5.8V12.4L4.4 14.8H2Z",
      "M7.4 2.2H15.2C16.2 2.2 16.8 2.9 16.8 3.7C16.8 4.5 16.2 5.1 15.2 5.1H7.4C6.4 5.1 5.8 4.5 5.8 3.7C5.8 2.9 6.4 2.2 7.4 2.2Z",
      "M18 5H34V12.2H18Z",
      "M20 12.2H25.4L23.6 19H18.8Z",
      "M34 6H50V11.2H34Z",
      [0, 1, 2, 3, 4].map((i) => R(35.2 + i * 3, 3.8, 1.4, 2.2)).join(""),
      "M38.6 11.2H42.2L41.4 17.2H39.2Z",
      [50, 51.8, 53.8, 55.8].map((x, i) => R(x, 7.2, i === 0 ? 0.6 : i === 3 ? 0.6 : 0.8, 2.8)).join(""),
      [50.6, 52.6, 54.6].map((x) => R(x, 5.6, 1.2, 6)).join(""),
      "M56.4 5.8H59.4L60.4 4.8V12.4L59.4 11.4H56.4Z",
      "M60.4 6.4C62.2 6.8 62.8 7.6 62.8 8.6C62.8 9.6 62.2 10.4 60.4 10.8Z",
    ].join(""),
  },
];
