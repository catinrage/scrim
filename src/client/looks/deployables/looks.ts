/**
 * The deployables' looks (ROADMAP Phase 5; P7a's recipe: a definition, a look,
 * a model): the items' looks and kill-feed icons, how each mine looks where it
 * lies (MINE_LOOKS, by its definition: client/renderers/mine.ts) and how
 * something burning looks (BURN_LOOKS, by its area: the flare, in the air and
 * where it lies — client/systems/flares.ts).
 */
import type { IconDef, ItemLook, ModelId } from "../types";

/** A linear HDR colour. */
type RGB = readonly [number, number, number];

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** A thrown one's faint trail, from its arc's colour. */
const trail = (c: RGB): RGB => [c[0] * 0.35, c[1] * 0.35, c[2] * 0.35];

/**
 * Something planted: held in the right hand, nothing to reload; its icon and model its own; planted down on one knee,
 * lowered to the floor ahead and steadied (the channel bar's `label`).
 */
function planted(id: string, short: string, label: string): ItemLook {
  return { id, model: id, hold: "grenade", reload: "none", fire: "deploy", sound: { draw: "grenade", clatter: 0.5 }, icon: id, short, channel: { label, hands: "set-down" } };
}

export const AP_MINE_LOOK = planted("ap-mine", "AP", "Planting mine");
export const AT_MINE_LOOK = planted("at-mine", "AT", "Planting AT mine");
export const TRIPWIRE_LOOK = planted("tripwire", "Wire", "Rigging tripwire");

/** The satchel: thrown like a grenade (a heavy bag: a dull thud where it lands), its detonator on Alt and V. */
export const SATCHEL_LOOK: ItemLook = {
  id: "satchel",
  model: "satchel",
  hold: "grenade",
  reload: "none",
  fire: "throw",
  grenade: { scale: 1.35, half: 0.13, radius: 0.05, shader: 2, arc: [1.8, 1.4, 0.5], trail: trail([1.8, 1.4, 0.5]), ring: 0.6 },
  sound: { draw: "grenade", bounce: "solid", clatter: 0.6, pin: "switch" },
  icon: "satchel",
  short: "C4",
};

/** The flare: thrown lit, a red arc, a hollow clatter where it lands. */
export const FLARE_LOOK: ItemLook = {
  id: "flare",
  model: "flare",
  hold: "grenade",
  reload: "none",
  fire: "throw",
  grenade: { scale: 1.5, half: 0.12, radius: 0.02, shader: 1, arc: [2.6, 0.5, 0.35], trail: trail([2.6, 0.5, 0.35]), ring: 0.35 },
  sound: { draw: "grenade", bounce: "hollow", pin: "strike" },
  icon: "flare",
  short: "Flare",
};

/** In the items' order (content/deployables.ts). */
export const DEPLOYABLE_LOOKS: readonly ItemLook[] = [AP_MINE_LOOK, AT_MINE_LOOK, TRIPWIRE_LOOK, SATCHEL_LOOK, FLARE_LOOK];

/** Side on, front to the right (64 × 20, filled even-odd: overlaps cut lines). */
export const DEPLOYABLE_ICONS: readonly IconDef[] = [
  // A squat drum, its fuze on top and three prongs splayed up.
  {
    id: "ap-mine",
    path: [
      "M24 9.6Q24 8 25.6 8H38.4Q40 8 40 9.6V16.4Q40 18 38.4 18H25.6Q24 18 24 16.4Z",
      R(24, 11.6, 16, 0.9),
      R(27, 6, 10, 2),
      R(30.4, 3.4, 3.2, 2.6),
      "M30.6 4L26.2 0.9L27 0.3L31.3 3.4Z",
      R(31.4, 0.2, 1.2, 3.2),
      "M33.4 4L37.8 0.9L37 0.3L32.7 3.4Z",
    ].join(""),
  },
  // A wide plate with a rolled rim, its pressure cap and knob, a strap at its side.
  {
    id: "at-mine",
    path: ["M9 11.4Q9 9 12 9H52Q55 9 55 11.4V15.6Q55 18 52 18H12Q9 18 9 15.6Z", R(9, 12.4, 46, 0.9), R(24.5, 5.8, 15, 3.2), R(29.4, 3.8, 5.2, 2), R(55, 12.2, 3, 2.4)].join(""),
  },
  // The claymore's curved box on its scissor legs, its sensor on top, its beam out to the right.
  {
    id: "tripwire",
    path: [
      "M13 5.2Q29 2.2 45 5.2V14.2Q29 11.2 13 14.2Z",
      R(22, 7.8, 14, 0.8),
      "M17.6 13.4L14.6 19.4H16.4L19.8 13.1Z",
      "M40.6 13.1L44 19.4H45.8L42.8 13.4Z",
      R(27.2, 1.4, 6.4, 2.4),
      R(47, 8.8, 5, 0.9),
      R(54, 8.8, 4, 0.9),
      R(60, 8.8, 3, 0.9),
    ].join(""),
  },
  // A canvas bag, its flap and two straps cut into it, the handle on top, the cap and its wire at the front.
  {
    id: "satchel",
    path: [
      "M11 9.6Q11 7.4 13.4 7.4H42.6Q45 7.4 45 9.6V17Q45 19.2 42.6 19.2H13.4Q11 19.2 11 17Z",
      R(11, 11.4, 23, 0.9),
      R(18, 7.4, 2, 11.8),
      R(36, 7.4, 2, 11.8),
      "M22.6 7.4Q27.8 1.8 33 7.4H31.2Q27.8 4.2 24.4 7.4Z",
      R(45, 12, 6, 2.2),
      R(51, 12.7, 8, 0.8),
    ].join(""),
  },
  // A stick with its cap, its band, and the burning end throwing sparks.
  {
    id: "flare",
    path: [
      R(8.6, 8.2, 34.4, 4),
      R(24, 8.2, 3, 4),
      R(4, 7.6, 5, 5.2),
      R(43, 8.6, 3.4, 3.2),
      "M47.6 10.2L52.4 7.4L50.8 9.8L56.8 9.2L51.4 10.8L55.4 13.8L50.2 11.6L48.6 14.4L48.8 11.2Z",
      R(56.6, 5.4, 1.4, 1.4),
      R(58.4, 12.6, 1.2, 1.2),
    ].join(""),
  },
];

/** How a mine looks where it lies (by its definition's id: MINES). */
export interface MineLook {
  readonly id: string;
  readonly model: ModelId;
  /** Drawn this much larger than life (it reads from the camera's height). */
  readonly scale: number;
  /** How deep it sits in the dirt (m, life size: only its top shows); 0 on a wall. */
  readonly sink: number;
  /** The ring its own team sees round it (m, drawn size). */
  readonly ring: number;
  /** Its LED as it arms and once armed (HDR). */
  readonly led: RGB;
  /**
   * A tripwire's laser (HDR colour; its core's half width, m): faint by day, bright at night (`day`, `night`: its
   * brightness), glowing where smoke, dust or mist catch it (`haze`: how much a cloud lights up along it).
   */
  readonly beam?: { readonly color: RGB; readonly width: number; readonly day: number; readonly night: number; readonly haze: number };
}

export const MINE_LOOKS: readonly MineLook[] = [
  { id: "ap-mine", model: "ap-mine", scale: 1.9, sink: 0.1, ring: 0.32, led: [3.5, 0.25, 0.1] },
  { id: "at-mine", model: "at-mine", scale: 1.35, sink: 0.075, ring: 0.44, led: [3.5, 0.25, 0.1] },
  { id: "tripwire", model: "tripwire", scale: 1.9, sink: 0, ring: 0.3, led: [3.5, 0.25, 0.1], beam: { color: [5, 0.05, 0.025], width: 0.008, day: 0.3, night: 1, haze: 1 } },
];

/**
 * How something burning looks (by its area's id: AREAS): its light — colour × strength, reach, how much it
 * flickers —, the sparks it spits and the smoke it trails downwind, and its glow in the air while it is thrown.
 */
export interface BurnLook {
  readonly id: string;
  readonly light: RGB;
  readonly radius: number;
  readonly flicker: number;
  readonly spark: RGB;
  readonly smoke: RGB;
  /** The burning end's flame (HDR) and its size (m). */
  readonly flame: RGB;
  readonly size: number;
}

export const BURN_LOOKS: readonly BurnLook[] = [
  { id: "flare", light: [3.4, 0.42, 0.26], radius: 11, flicker: 0.28, spark: [4.5, 1.4, 0.6], smoke: [0.5, 0.4, 0.4], flame: [7, 1.3, 0.6], size: 0.07 },
];

/**
 * What a deployable's blast adds to the stock one (client/systems/deployables-blasts.ts), by the item that went off:
 * `fan` a claymore's fan of fragments out of its face (the blast's facing: the `explode` event's), `fragments` an air
 * burst's sphere of them raking the ground, `column` a big charge's column of smoke and dust, wider ring and scorch.
 */
export interface BlastExtra {
  readonly id: string;
  readonly fan?: boolean;
  readonly fragments?: boolean;
  readonly column?: boolean;
}

export const BLAST_EXTRAS: readonly BlastExtra[] = [
  { id: "ap-mine", fragments: true },
  { id: "at-mine", column: true },
  { id: "tripwire", fan: true },
  { id: "satchel", column: true },
];
