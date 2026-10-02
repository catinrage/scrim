/**
 * Arcana, batch 4 — light and shadow: the looks of the Dusk Lantern, the Sunlance, the Nightveil and the Will-o'-Wisp
 * (their definitions: sim/content/arcana/light.ts; their models and icons beside this file).
 *
 * - **Dusk Lantern**: a small storm lantern of black glass in the right hand (`grenade` hold), thrown as the grenades
 *   are, a deep violet arc; a solid knock if it bounces off a body. Where it lands it breaks and the dark pours out of
 *   it (its area's look, `dark`: render/dark.ts, client/systems/arcana/dark-fx.ts): shards of black glass, wisps of
 *   black flung out and drawn back, the air going in after the light — then a dome of darkness, black at its heart
 *   whatever shines there, its tendrils crawling out along the ground, the light round its rim eaten in streaks and
 *   motes of it drawn in to die there. A searing light burns holes through it whose rims glow and spit. It sounds
 *   its glass and a breath drawn in (`shatter: "dark"`).
 * - **Sunlance**: a long gun of ivory and brass, held as a rifle, its cell lifted off the stock in a reload; its
 *   collars glow as it heats and it vents when it overheats. What it calls down is its area's look (`column`:
 *   render/column.ts, client/systems/arcana/column-fx.ts): a shaft of warm white light from the sky with dust
 *   glinting in it, a footprint with a white-hot heart and a rim that spits, a light hung low over it so that
 *   everything round it throws a long shadow outward, the heat's shimmer, sparks and smoke off what it burns and the
 *   scorch it drags along the ground. It is heard coming down, searing while it stands (a fire's loop in its own
 *   voice) and letting go.
 * - **Nightveil**: a mantle worn down the back, never in the hands. As its veil gathers, whoever can still make its
 *   wearer out — itself, its friends, an eye within its reach — sees the body thin to glass, its edge catching what
 *   light there is, the air over it rippling and cold glints running up it (its `light.veil`: client/veil-body.ts,
 *   client/systems/arcana/veil-fx.ts); drawn in over it as it settles whole, thrown off as it breaks. Its wearer
 *   hears it settle, and anyone near hears it break: a whisper of cloth.
 * - **Will-o'-Wisp**: the orb cupped in the right hand (`grenade` hold) and let go: a ball of pale sea-green light
 *   in three silver hoops, a short straight lead where the throw's arc would be. In flight and over a head it is its
 *   `light.orb` (client/systems/arcana/wisp-fx.ts): a heart of light in a soft halo, flickering, shedding motes; a
 *   light that moves with it and throws the shadows of the walls, the props and the bodies as it drifts. Whoever it
 *   settles on wears its status's chip. It has a small glassy voice as it is let go, and three climbing notes as it
 *   settles.
 *
 * APPEND ONLY.
 */
import type { AreaLook, ColumnLook, DarkLook } from "../area-looks";
import type { OrbLook, VeilLook } from "../light-looks";
import type { StatusLook } from "../status-looks";
import type { GrenadeLook, ItemLook, StreamVoice } from "../types";
import type { ArcanaLooks } from "./index";
import { LIGHT_ICONS } from "./light-icons";
import { LIGHT_MATERIALS, LIGHT_MODELS } from "./light-models";

/** Thrown ones are drawn this much larger than life (the grenades' 1.62: they read from the camera's height). */
const THROWN_SCALE = 1.62;

/** A thrown one's trail: its arc's colour, dimmer (the grenades'). */
const trail = (arc: readonly [number, number, number]): [number, number, number] => [arc[0] * 0.35, arc[1] * 0.35, arc[2] * 0.35];

// ------------------------------------------------------------------ the Dusk Lantern

const DUSK_ARC: readonly [number, number, number] = [1.15, 0.4, 2.3];

const DUSK_LANTERN_THROWN: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.062,
  radius: 0.03,
  shader: 2,
  arc: DUSK_ARC,
  trail: trail(DUSK_ARC),
  ring: 0.5,
};

/**
 * Its darkness: the faintest violet in veins over its crests under the sun, and a ghost of them at night — their own
 * glow is a little over a night eye's sky (client/looks/heist/night.ts) times a fiftieth: against a night drawn
 * brighter for an eye used to the dark, its brightest vein is a quarter of the ground beside it, and it is black —; a dozen
 * tendrils out of its rim, the longest a third of its radius past it, crawling slowly; the light eaten a third of its
 * radius past it, by two thirds; two dozen motes of light a second drawn in to die at its rim. A burnt hole's rim
 * glows sun-gold and spits a dozen sparks a beat. As it breaks out: three dozen wisps of black and two dozen shards
 * of black glass.
 */
const DUSK_DARK: DarkLook = {
  tint: [0.021, 0.013, 0.036],
  ember: [3.4, 2.0, 0.55],
  sparks: 12,
  tendrils: 0.14,
  crawl: 0.05,
  halo: 0.34,
  dim: 0.68,
  motes: 24,
  mote: [1.5, 1.25, 0.95],
  wisps: 36,
  shards: 24,
  glass: [0.03, 0.02, 0.055],
  veins: 0.03,
};

const DUSK_LOOK: AreaLook = { style: "dark", dark: DUSK_DARK };

// ------------------------------------------------------------------ the Sunlance

/**
 * Its column: a shaft of warm white drawn 11 m up, dust in it; a white-hot heart; a light hung 2.3 m over where it
 * lands, reaching 13 m and falling off slowly (so the ground under it is not burnt out of the picture while the yard
 * round it is lit) — low enough that a body 3 m off throws a shadow to the edge of it —, the shadows all but black;
 * 46 motes, 34 sparks and 9 wisps of smoke a second; a strong shimmer; a scorch every half metre it is dragged; a
 * ring of light out to 3.4 of its radius as it comes down. Under the sun three tenths of its light and of its
 * footprint are added: a disc of white gold on the sand with its rim, its sparks and its scorch to be seen — not a
 * ball of glare.
 */
const SUN_COLUMN: ColumnLook = {
  shaft: [1.5, 1.28, 0.85],
  heart: [1.3, 1.15, 0.8],
  height: 11,
  dust: 0.8,
  light: [2.8, 2.35, 1.5],
  reach: 13,
  lightZ: 2.3,
  falloff: 0.05,
  shadow: 0.92,
  penumbra: 0.035,
  motes: 46,
  sparks: 34,
  smoke: 9,
  spark: [3.6, 2.2, 0.6],
  haze: 0.75,
  scorch: 0.5,
  step: 0.55,
  flash: [3.2, 2.7, 1.7],
  ring: 3.4,
  day: 0.3,
};

/** Its voice while it stands: a searing roar, higher and drier than a fire's, crackling fast (no pilot's hiss). */
const SUN_VOICE: StreamVoice = { pilot: { freq: 4000, gain: 0 }, roar: { low: 150, freq: 1850, q: 1.3, gain: 0.42 }, crackle: { rate: 23, gain: 0.2 } };

const SUNBEAM_LOOK: AreaLook = { style: "column", column: SUN_COLUMN, voice: SUN_VOICE };

// ------------------------------------------------------------------ the Nightveil

/**
 * Its veil, whole: three tenths of the body left to see, its rim light ten times its own (a figure of glass: the
 * edge is what shows of it); the air over it rippling within 0.85 m; 14 cold glints a second twinkling over it; two
 * dozen drawn in as it settles, as many thrown off as it breaks.
 */
const NIGHTVEIL_VEIL: VeilLook = {
  alpha: 0.3,
  rim: 10,
  haze: 0.6,
  hazeRadius: 0.85,
  glints: 14,
  glint: [0.7, 0.85, 1.9],
  settle: 24,
  scatter: 24,
};

// ------------------------------------------------------------------ the Will-o'-Wisp

const WISP_ARC: readonly [number, number, number] = [0.55, 2.2, 1.85];

const WISP_THROWN: GrenadeLook = {
  scale: THROWN_SCALE,
  half: 0.034,
  radius: 0.034,
  shader: 2,
  arc: WISP_ARC,
  trail: trail(WISP_ARC),
  ring: 0.22,
};

/**
 * Its orb: a heart of white sea-green 8.5 cm in radius in a halo four times as wide (small enough that the head it
 * hangs over still shows under it); a light that reaches 7.5 m and
 * fades fast (what it lights well is what the sim counts as lit by it: 3.5 m), flickering by a fifth; the bodies'
 * shadows from it dark; nine motes a second; over a head it hangs 0.42 m up and bobs 7 cm; settling, a ring 1.6 m
 * wide and a scatter of 18 motes.
 */
const WISP_ORB: OrbLook = {
  core: [2.6, 4.6, 4.1],
  halo: [0.3, 1.0, 0.85],
  size: 0.085,
  haloSize: 4,
  light: [1.0, 2.5, 2.1],
  reach: 7.5,
  falloff: 0.3,
  flicker: 0.2,
  shadow: 0.85,
  penumbra: 0.05,
  motes: 9,
  mote: [0.7, 2.2, 1.85],
  over: 0.42,
  bob: 0.07,
  bobRate: 0.7,
  ring: 1.6,
  burst: 18,
};

/** Marked by a wisp: a chip in the HUD's row for the one it hangs over (the orb itself is its item's `light.orb`). */
const WISP_GLOW_LOOK: StatusLook = { id: "wisp-glow", icon: "status-wisp", label: "Marked", color: "#8fe9d6", hud: true };

const ITEM_LOOKS: readonly ItemLook[] = [
  {
    id: "dusk-lantern",
    model: "dusk-lantern",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: DUSK_LANTERN_THROWN,
    sound: { draw: "grenade", bounce: "solid", shatter: "dark" },
    icon: "dusk-lantern",
    short: "Dusk",
  },
  {
    id: "sunlance",
    model: "sunlance",
    hold: "rifle",
    holdOffset: { forward: 0.03, up: 0 },
    reload: "mag-rifle",
    fire: "sustain",
    sound: { draw: "rifle", clatter: 1.2, reload: { light: 1.2, bolt: "handle" }, overheat: "vent" },
    icon: "sunlance",
  },
  {
    id: "nightveil",
    model: "nightveil",
    pack: "nightveil",
    hold: "grenade",
    reload: "none",
    fire: "none",
    light: { veil: NIGHTVEIL_VEIL },
    sound: { draw: "grenade" },
    icon: "nightveil",
    short: "Veil",
  },
  {
    id: "will-o-wisp",
    model: "will-o-wisp",
    hold: "grenade",
    reload: "none",
    fire: "throw",
    grenade: WISP_THROWN,
    light: { orb: WISP_ORB },
    sound: { draw: "grenade", bounce: "solid" },
    icon: "will-o-wisp",
    short: "Wisp",
  },
];

export const LIGHT_LOOKS: ArcanaLooks = {
  id: "light",
  icons: LIGHT_ICONS,
  looks: ITEM_LOOKS,
  models: LIGHT_MODELS,
  materials: LIGHT_MATERIALS,
  areaLooks: { dusk: DUSK_LOOK, sunbeam: SUNBEAM_LOOK },
  statusLooks: [WISP_GLOW_LOOK],
};
