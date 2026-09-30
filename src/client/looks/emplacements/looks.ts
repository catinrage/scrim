/**
 * The emplacements' looks (docs/tracks/emplacements.md): the mounted weapons as items (the M2's flash, tracers, brass,
 * its heavy thud and its icon — P7a's recipe), and each emplacement as a whole (EMPLACEMENT_LOOKS, by its
 * EMPLACEMENTS id): the model on the floor under each mount (a tripod and its spare cans), the model each mount turns,
 * where the gunner's hands go on it, the brass that piles up under it, the camera while it is manned, and what the
 * E hint calls manning it (EMPLACEMENT_LOOKS: client/looks/emplacement-looks.ts). Read by the emplacement renderer (client/renderers/emplacement.ts), the soldier system's
 * seated pose, the effects' mount muzzle and brass, the camera and the HUD. APPEND ONLY.
 */
import type { WPoint } from "../../rig/holds";
import type { SplashLook } from "../../wall-splash";
import type { GunLook, IconDef, ItemLook, ModelId, ProjectileLook, SoundLook } from "../types";

type RGB = NonNullable<GunLook["casing"]>["color"];

const BRASS: RGB = [0.9, 0.58, 0.18];

/** A .50's exit wound: the biggest spray on the wall behind a body of any gun. */
const SPLASH_50: SplashLook = { spread: 0.58, wound: 0.36, count: 240, size: 0.023, mist: 1, core: 1, drips: [5, 9], dripLength: [0.55, 1.45], dripWidth: 0.012, foot: 0.5, footChance: 1 };

/** The M2's thud-thud: a deep, heavy report — a slow crack, a big low body, a long punch — and its bolt's knock. */
const M2_SOUND: SoundLook = {
  shot: {
    crack: { freq: 3100, decay: 0.009, gain: 1.6 },
    body: { freq: 560, to: 170, q: 0.6, decay: 0.16, gain: 2.5 },
    thump: { f0: 72, f1: 30, decay: 0.2, gain: 1.35 },
    tail: { freq: 420, to: 110, decay: 1.05, gain: 0.5 },
    roll: { at: 0.22, freq: 300, decay: 0.9, gain: 0.2 },
    action: { at: 0.035, freq: 900, gain: 0.32 },
  },
  casing: "brass",
  casingDelay: 0.32,
  // The box change: heavy parts, low clicks, the feed cover slammed down on the new belt.
  reload: { light: 0.6, bolt: "cover" },
  draw: "rifle",
  clatter: 1.6,
  // Run hot until it locks: the barrel's steam hissing, a tick as it frees.
  overheat: "steam",
};

/** The M2 as an item: a long flash, a bright tracer every fourth round, big brass dropping out under it. */
export const M2_LOOK: ItemLook = {
  id: "m2",
  model: "m2",
  hold: "rifle",
  reload: "mag-rifle",
  fire: "gun",
  gun: {
    flash: 0.52,
    stretch: 1.9,
    light: 2.6,
    reach: 11,
    kick: 0.07,
    shake: 0.1,
    casing: { width: 0.02, stretch: 2.6, color: BRASS, delay: 0 },
    mag: null,
    smoke: 4,
    tracer: 1.6,
    splash: SPLASH_50,
  },
  sound: M2_SOUND,
  icon: "m2",
};

/**
 * The M252 as an item: its Fire is a launcher's (the `projectile` style), its sound the tube's own on launch — the
 * shell's clank down the tube and the thoomp (audio/synth-mortar.ts) —; nothing flashes out of it but what the pit's
 * look adds (a puff of smoke up out of the tube, a ring of dust round the baseplate: client/systems/effects-mortar.ts).
 */
export const M252_LOOK: ItemLook = {
  id: "m252",
  model: "m252",
  hold: "rifle",
  reload: "mag-rifle",
  fire: "projectile",
  sound: { draw: "rifle", reload: { light: 0.75, bolt: "slide" }, clatter: 1.6, launch: "mortar" },
  icon: "m252",
};

export const EMPLACEMENT_ITEM_LOOKS: readonly ItemLook[] = [M2_LOOK, M252_LOOK];

/**
 * The mortar's shells in flight (PROJECTILE_LOOKS): the finned bomb larger than life so it reads from the camera's
 * height, turning slowly; the HE's blast two thirds bigger than a grenade's, with a bigger flash and more burning bits.
 */
export const MORTAR_HE_LOOK: ProjectileLook = { id: "mortar-he", model: "mortar-shell-he", scale: 1.6, spin: 4, blast: { size: 1.7, light: 1.9, burning: 9 }, incoming: "whistle" };
export const MORTAR_SMOKE_LOOK: ProjectileLook = { id: "mortar-smoke", model: "mortar-shell-smoke", scale: 1.6, spin: 4, incoming: "whistle" };

export const EMPLACEMENT_PROJECTILE_LOOKS: readonly ProjectileLook[] = [MORTAR_HE_LOOK, MORTAR_SMOKE_LOOK];

const n = (v: number): number => Math.round(v * 100) / 100;
const R = (x: number, y: number, w: number, h: number): string => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;

/** The M2 side on, muzzle right: the spade grips, the long receiver and feed cover, the perforated jacket, the barrel. */
export const EMPLACEMENT_ICONS: readonly IconDef[] = [
  {
    id: "m2",
    path: [
      // Spade grips, raked back, and the back plate.
      "M0.6 5.2L2.4 4.6L4 11.6L2.2 12.2Z",
      R(3.6, 5, 2, 7.2),
      // The receiver, the feed cover over it, the rear sight.
      R(5.4, 5.2, 21, 7.4),
      R(9.5, 3.6, 15.5, 1.8),
      R(7.2, 2.4, 1.6, 2.2),
      // The pintle under it.
      "M13.5 12.6H18.5L17.4 15.8H14.6Z",
      // The barrel support with its vents (holes), the front sight.
      `${R(26.2, 6.1, 9.4, 5.4)}${R(27.4, 7.3, 1.4, 1.2)}${R(29.8, 7.3, 1.4, 1.2)}${R(32.2, 7.3, 1.4, 1.2)}${R(28.6, 9.1, 1.4, 1.2)}${R(31, 9.1, 1.4, 1.2)}`,
      R(33.8, 4.2, 1, 1.9),
      // The barrel, its handle, the flash hider.
      R(35.4, 7.8, 22.6, 1.9),
      `${R(39, 5, 6.4, 2.9)}${R(40.2, 6, 4, 1.9)}`,
      "M57.8 7.1H63.2V10.4H57.8Z",
    ].join(""),
  },
  {
    // The M252 side on: the baseplate, the tube leaning up to the right with its cooling fins, the bipod, the sight.
    id: "m252",
    path: [
      "M4 17.4H24L22.6 19.2H5.4Z",
      "M12.2 15.6L15.6 13.2L48.6 1.6L50.6 4.6L17.6 16.8Z",
      "M15.6 13.6L24.6 10.4L25.8 13.6L17 16.6Z",
      "M47.6 1.2L52.4 0.2L53.4 3.8L50.4 5.2Z",
      "M35.4 7.4L37 7.2L42.4 19.2H40.4Z",
      "M35.4 7.4L36.4 7.8L33.6 19.2H31.8Z",
      R(31.2, 18.4, 12, 1.2),
      "M37.6 3.2H42.6V6.2H37.6Z",
    ].join(""),
  },
];

// ------------------------------------------------------------ emplacements

/** How one mount is drawn and manned. */
export interface MountLook {
  /** The model it turns (the gun), drawn at the soldiers' scale at its pivot: its origin the pivot. */
  readonly model: ModelId;
  /** Where the gunner's hands go on it (its frame, body units): the left, then the right. */
  readonly grips: readonly [WPoint, WPoint];
  /** Where a spent case leaves it (its frame), and which way it goes (a direction in its frame). */
  readonly eject: WPoint;
  readonly ejectDir: WPoint;
  /** The pile of brass under it, layer by layer: each layer's model shows once this many rounds have gone (its floor frame). */
  readonly brass?: readonly { readonly model: ModelId; readonly after: number }[];
  /** Its barrel's heat haze: where it shimmers (its frame) and how wide (m). */
  readonly haze?: { readonly at: WPoint; readonly radius: number };
  // (the mortar)
  /** The height its model's origin is drawn at (m; its pivot's height when absent): a mortar's breech sits on its baseplate. */
  readonly z?: number;
  /** It stands at the pitch the arc to its aim point calls for (a mortar's tube: the sim's solved high arc); level when absent. */
  readonly arc?: boolean;
  /** A model under the pitched gun, where the gun passes over it `yoke` m up from its pivot (a mortar's bipod). */
  readonly bipod?: { readonly model: ModelId; readonly yoke: number };
  /**
   * The rounds at hand, one model each at a spot of the floor round it (its floor frame), as many as its magazine
   * holds now (a mortar's stack of shells in the crates); and the round in the loader's hand (its model, by the round
   * it loads next).
   */
  readonly rounds?: { readonly spots: readonly WPoint[]; readonly yaws: readonly number[]; readonly model: ModelId; readonly inHand: Readonly<Record<string, ModelId>> };
  /** The launch (a mortar's): a puff of `smoke` puffs up out of its muzzle and a ring of `dust` round its foot, the flash's light. */
  readonly launch?: { readonly smoke: number; readonly dust: number; readonly light: number };
  // (the vehicles)
  /** How far ahead of its pivot its model's origin sits, along where it points (m): a gun forward in a turret's ring. */
  readonly ahead?: number;
}

export interface EmplacementLook {
  /** The emplacement it dresses (an EMPLACEMENTS id). */
  readonly id: string;
  /** The model on the floor under each mount (a tripod, a baseplate, the crates by it), turned with the emplacement. */
  readonly base: ModelId;
  readonly mounts: readonly MountLook[];
  /** The camera while it is manned: its view's height (m); a targeting view pulls up and follows the aim (the mortar). */
  readonly view: { readonly height: number; readonly targeting: boolean };
  /** What the E hint says ("Man the M2"). */
  readonly man: string;
}

const P = (x: number, y: number, z: number): WPoint => ({ x, y, z });

export const MG_NEST_LOOK: EmplacementLook = {
  id: "mg-nest",
  base: "mg-tripod",
  mounts: [
    {
      model: "m2",
      grips: [P(-0.64, -0.082, 0.0), P(-0.64, 0.082, 0.0)],
      eject: P(-0.18, 0.02, -0.07),
      ejectDir: P(0.1, 0.35, -1),
      brass: [
        { model: "mg-brass-a", after: 6 },
        { model: "mg-brass-b", after: 45 },
        { model: "mg-brass-c", after: 140 },
      ],
      haze: { at: P(0.78, 0, 0.05), radius: 0.55 },
    },
  ],
  // A little wider than on foot: its rounds reach far.
  view: { height: 19, targeting: false },
  man: "Man the M2",
};

/** The spots of six shells lying side by side in a crate at (x, y) turned `yaw` (the pit's frame). */
function crateSpots(x: number, y: number, yaw: number): WPoint[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return [-0.16, -0.095, -0.03, 0.035, 0.1, 0.165].map((v) => P(x - s * v, y + c * v, 0.065));
}

export const MORTAR_PIT_LOOK: EmplacementLook = {
  id: "mortar-pit",
  base: "mortar-base",
  mounts: [
    {
      model: "m252",
      // The left hand steadies the tube under the yoke, the right hangs the next shell over the muzzle.
      grips: [P(0.6, -0.07, 0.03), P(1.36, 0.02, 0.1)],
      eject: P(1.28, 0, 0),
      ejectDir: P(1, 0, 0),
      z: 0.07,
      arc: true,
      bipod: { model: "m252-bipod", yoke: 0.74 },
      rounds: {
        spots: [...crateSpots(-1.25, 1.35, 0.2), ...crateSpots(-1.6, -1.1, -0.35)],
        yaws: [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, -0.35, -0.35, -0.35, -0.35, -0.35, -0.35],
        model: "mortar-shell-he",
        inHand: { "81mm-he": "mortar-shell-he", "81mm-smoke": "mortar-shell-smoke" },
      },
      launch: { smoke: 16, dust: 22, light: 2.2 },
    },
  ],
  // The targeting view: pulled well up, leaning far toward the aim.
  view: { height: 64, targeting: true },
  man: "Man the mortar",
};

/** Every emplacement's look, in the registry's order (EMPLACEMENT_LOOKS, client/looks/emplacement-looks.ts). */
export const EMPLACEMENT_LOOK_DEFS: readonly EmplacementLook[] = [MG_NEST_LOOK, MORTAR_PIT_LOOK];
