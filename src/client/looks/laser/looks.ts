/**
 * The laser rifle's look (P7a's recipe: a definition, a look, a model — the model is model.ts): held like a rifle,
 * its energy cell lifted off the stock and a fresh one set down in a reload (`mag-rifle`: its well is over the bore),
 * the `beam` fire style — an emerald beam with a white-hot core, the light it throws along its length, its glow in
 * smoke, dust and mist, the emitter's glow, sparks and a molten spot cooling to a scorch where it burns
 * (client/systems/beams.ts) —, its loops (the charge hum, the crackle, the sizzle: audio/beam-loops.ts), the vent's
 * steam and hiss when it overheats, and its kill-feed icon.
 *
 * Emerald, so it reads as nothing else: not a tripwire's red, not a portal's blue or orange, not fire or a flare.
 * Right click turns it to the next of its six colours (the item's modes, sim/content/laser.ts): each mode's beam here
 * (LASER_BEAMS) — its glow and core, its light, its glow in smoke, the sparks' motes and the white heat of what it
 * burns — in that colour; and the rifle's own glow with it — its lens, coils, conduit and cell (./colours.ts: a model
 * a colour, in the hands and on the floor).
 */
import { LASER_TINTS } from "./colours";
import type { BeamLook, BeamVoice, IconDef, ItemLook, ModeLook } from "../types";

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
  molten: [6.2, 6.0, 3.0],
};

/** A colour (linear HDR RGB). */
type Tint = BeamLook["color"];

/** The beam in another colour: its glow, core, light, the splash where it strikes and the white heat of its burns. */
const tinted = (color: Tint, core: Tint, light: Tint, splash: Tint, molten: Tint): BeamLook => ({ ...LASER_BEAM, color, core, light, splash, molten });

/** The beam in each of the rifle's colours, by its mode's id (sim/content/laser.ts LASER_MODES). */
export const LASER_BEAMS: Readonly<Record<string, BeamLook>> = {
  emerald: LASER_BEAM,
  crimson: tinted([3.1, 0.14, 0.24], [4.6, 2.0, 2.0], [5.2, 0.42, 0.55], [5.4, 1.1, 1.1], [7.4, 4.0, 2.6]),
  cobalt: tinted([0.2, 0.7, 3.4], [2.2, 3.0, 4.8], [0.55, 1.5, 5.2], [1.2, 2.1, 5.4], [4.6, 5.0, 6.2]),
  violet: tinted([1.7, 0.22, 3.0], [3.8, 2.3, 4.8], [2.6, 0.6, 4.6], [3.4, 1.3, 5.0], [6.0, 4.2, 6.0]),
  amber: tinted([3.0, 1.15, 0.08], [4.8, 3.6, 1.6], [4.9, 2.1, 0.35], [5.4, 2.9, 0.8], [7.4, 5.2, 2.2]),
  "white-cyan": tinted([1.0, 2.4, 2.8], [4.2, 4.8, 5.0], [1.9, 3.8, 4.3], [2.8, 4.6, 5.0], [5.4, 6.2, 6.4]),
};

/** What each colour changes of the look: its beam, and the rifle drawn in it (emerald's: the look's own model). */
const LASER_MODE_LOOKS: readonly ModeLook[] = Object.entries(LASER_BEAMS).map(([mode, beam]) => {
  const model = LASER_TINTS.find((t) => t.mode === mode)?.model;
  return model ? { mode, beam, model } : { mode, beam };
});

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
  // Its colour turned: a thumb on the selector (the rig), its click.
  toggle: "selector",
  sound: { draw: "rifle", clatter: 1.15, reload: { light: 1.2, bolt: "handle" }, overheat: "vent", beam: LASER_VOICE, toggle: "selector" },
  icon: "laser-rifle",
  modes: LASER_MODE_LOOKS,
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
