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
 *
 * APPEND ONLY.
 */
import type { AreaLook, DarkLook } from "../area-looks";
import type { GrenadeLook, ItemLook } from "../types";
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
 * Its darkness: the faintest violet in veins over its crests under the sun, and a ghost of them at night; a dozen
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
  veins: 0.28,
};

const DUSK_LOOK: AreaLook = { style: "dark", dark: DUSK_DARK };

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
];

export const LIGHT_LOOKS: ArcanaLooks = {
  id: "light",
  icons: LIGHT_ICONS,
  looks: ITEM_LOOKS,
  models: LIGHT_MODELS,
  materials: LIGHT_MATERIALS,
  areaLooks: { dusk: DUSK_LOOK },
};
