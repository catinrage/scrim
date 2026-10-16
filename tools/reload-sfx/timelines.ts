/**
 * When within a reload each audible event happens, read off the rig's keyframes (client/rig/reloads.ts and
 * reload-*.ts) and the emplacements' renderer (client/renderers/emplacement.ts). A magazine-style reload's keys are
 * fractions `u` of the whole reload time, whatever its stages' shares (client/rig/actions.ts `reloadLayer`); a shell
 * reload's and an emplacement's are seconds into a stage. tools/reload-sfx/sheet.ts turns them into offsets from the
 * sim's stage events.
 */
import type { ReloadStage } from "../../src/sim/state";

/** A sound at fraction `u` of a magazine-style reload. */
export interface Mark {
  readonly u: number;
  readonly clip: string;
  readonly gain?: number;
}

/** A sound `at` seconds — or `share` of the stage's duration — after a stage's event. */
export interface StageMark {
  readonly stage: ReloadStage;
  readonly at?: number;
  readonly share?: number;
  readonly clip: string;
  readonly gain?: number;
}

/** The rig's magazine keys (reloads.ts `magReloadKeys`), the fractions a sound sits on. */
export const MAG_KEYS = {
  /** The magazine goes from the well into the off hand (`mag` InHand): the release pressed, the magazine out. */
  out: 0.16,
  /** The off hand at the pouch (`left` at POUCH 0.4..0.46): the fresh magazine drawn. */
  pouch: 0.4,
  /** The fresh magazine seated (`mag` In). */
  seat: 0.645,
  /** The off hand's charging handle (or slide, or pump) at the back of its travel (`action` 1), and home again (0). */
  offBack: 0.9,
  home: 0.94,
  /** The firing hand on a bolt (`bolt-right`): lifted (its hand up 0.03 at 0.87), back (0.91), forward (0.94), down (0.96). */
  boltUp: 0.87,
  boltBack: 0.91,
  boltDown: 0.96,
} as const;

/** A magazine swap: the release, the pouch, the seat (no `out`: nothing to release — a Garand's clip is gone). */
interface MagClips {
  readonly out?: string;
  readonly in: string;
  readonly back: string;
  /** Home again (none: `back` is the whole of it — a cell's charging lever, pulled and let go in one sound). */
  readonly home?: string;
  /** Who works the action: the off hand (`mag-rifle`, `mag-pistol`) or the firing hand (`bolt-right`). */
  readonly hand: "off" | "right";
  /** A bolt-action's lift and drop (the firing hand's). */
  readonly up?: string;
  readonly down?: string;
  readonly gain?: number;
}

/** A magazine reload (styles mag-rifle, mag-pistol, bolt-right). */
export function magTimeline(c: MagClips): Mark[] {
  const k = MAG_KEYS;
  const g = c.gain;
  const marks: Mark[] = [{ u: 0, clip: "foley-start", gain: 0.5 }];
  if (c.out) marks.push({ u: k.out, clip: c.out, gain: g });
  marks.push({ u: k.pouch, clip: "foley-pouch", gain: 0.6 }, { u: k.seat, clip: c.in, gain: g });
  const home: Mark[] = c.home ? [{ u: k.home, clip: c.home, gain: g }] : [];
  if (c.hand === "off") return [...marks, { u: k.offBack, clip: c.back, gain: g }, ...home];
  if (c.up) marks.push({ u: k.boltUp, clip: c.up, gain: g });
  marks.push({ u: k.boltBack, clip: c.back, gain: g }, ...home);
  if (c.down) marks.push({ u: k.boltDown, clip: c.down, gain: g });
  return marks;
}

/**
 * A revolver's cylinder (reload-cylinder.ts): the crane swung out (0.05..0.11), the ejector slapped (0.15), a
 * speedloader from the pouch (0.4), its rounds into the chambers (0.62), the cylinder flicked shut (0.81).
 */
export const CYLINDER: readonly Mark[] = [
  { u: 0.05, clip: "revolver-open" },
  { u: 0.15, clip: "revolver-eject" },
  { u: 0.4, clip: "foley-pouch", gain: 0.6 },
  { u: 0.62, clip: "revolver-load" },
  { u: 0.81, clip: "revolver-close" },
];

/** The belt box's keys (reload-belt.ts): cover lifted (0.06), box off (0.18), pouch (0.34), box on (0.5), belt in the tray (0.56), cover slammed (0.8). */
export const BELT_KEYS = { cover: 0.06, off: 0.18, pouch: 0.34, on: 0.5, belt: 0.56, slam: 0.8 } as const;

/** A light machine gun's belt box (reload-belt.ts). */
export const BELT: readonly Mark[] = [
  { u: 0, clip: "foley-start", gain: 0.5 },
  { u: BELT_KEYS.cover, clip: "mg-cover-open" },
  { u: BELT_KEYS.off, clip: "mg-box-off" },
  { u: BELT_KEYS.pouch, clip: "foley-pouch", gain: 0.6 },
  { u: BELT_KEYS.on, clip: "mg-box-on" },
  { u: BELT_KEYS.belt, clip: "mg-belt-lay" },
  { u: BELT_KEYS.slam, clip: "mg-cover-slam" },
];

/** The minigun on the same keys: its chute's coupling for the cover, a big can for the box. */
export const MINIGUN: readonly Mark[] = [
  { u: 0, clip: "foley-start", gain: 0.5 },
  { u: BELT_KEYS.cover, clip: "minigun-chute-unlatch" },
  { u: BELT_KEYS.off, clip: "ammo-can-off" },
  { u: BELT_KEYS.on, clip: "ammo-can-on" },
  { u: BELT_KEYS.belt, clip: "mg-belt-lay" },
  { u: BELT_KEYS.slam, clip: "minigun-chute-latch" },
];

/** The flamethrower on the belt keys: its valve body is the `handle` (shut, opened), its hose coupling the `magWell`. */
export const FLAMETHROWER: readonly Mark[] = [
  { u: BELT_KEYS.cover, clip: "flame-valve-close" },
  { u: BELT_KEYS.off, clip: "flame-coupling-off" },
  { u: BELT_KEYS.on, clip: "flame-coupling-on" },
  { u: BELT_KEYS.slam, clip: "flame-valve-open" },
];

/** The RPG (reload-muzzle.ts): a rocket off the back (0.3), its tail into the mouth (0.66), seated (0.74), the hammer back (0.92). */
export const MUZZLE: readonly Mark[] = [
  { u: 0, clip: "foley-start", gain: 0.5 },
  { u: 0.3, clip: "rpg-rocket-draw" },
  { u: 0.66, clip: "rpg-rocket-slide" },
  { u: 0.74, clip: "rpg-rocket-seat" },
  { u: 0.92, clip: "rpg-hammer" },
];

/** The chainsaw (reload-refuel.ts): the can off the hip (0.22), the pour (0.4..0.82), the can back (0.86), the cord yanked (0.9). */
export const REFUEL: readonly Mark[] = [
  { u: 0.22, clip: "can-lift" },
  { u: 0.4, clip: "fuel-pour" },
  { u: 0.86, clip: "can-stow", gain: 0.8 },
  { u: 0.9, clip: "chainsaw-pull-start" },
];

/** The taser (reload-cartridge.ts): the spent cartridge off (0.16), a fresh one from the belt (0.42), pushed on (0.74). */
export const CARTRIDGE: readonly Mark[] = [
  { u: 0.16, clip: "taser-cart-off" },
  { u: 0.42, clip: "foley-pouch", gain: 0.5 },
  { u: 0.74, clip: "taser-cart-on" },
];

/**
 * A tube loaded shell by shell (reloads.ts `shellStart`, `shellCycle`, `shellPump`): the gun tipped up and the hand at
 * the pouch by 0.22 s; each `shell` event is a shell pushed home (the cycle's end); the closing `bolt` stage's travel
 * back at 0.11 s and home at 0.25 s (`pumpTravel`).
 */
export const SHELL_KEYS = { pouch: 0.2, back: 0.11, home: 0.25 } as const;

/** The closing stage of a pump (or a semi-auto's handle): travel back, and home. */
export const pumpClose = (back: string, home: string): readonly (readonly [number, string])[] => [
  [SHELL_KEYS.back, back],
  [SHELL_KEYS.home, home],
];

/** A tube's reload: `insert` per shell, `close` the bolt stage's sounds (s into it), `open` an M32's cylinder swung out. */
export function shellTimeline(insert: string, close: readonly (readonly [number, string])[], open?: string): StageMark[] {
  const marks: StageMark[] = [{ stage: "start", at: 0, clip: "foley-start", gain: 0.5 }];
  if (open) marks.push({ stage: "start", at: 0.15, clip: open });
  marks.push({ stage: "start", at: open ? 0.4 : SHELL_KEYS.pouch, clip: "foley-pouch", gain: 0.5 }, { stage: "shell", at: 0, clip: insert });
  return [...marks, ...close.map(([at, clip]): StageMark => ({ stage: "bolt", at, clip }))];
}

/**
 * The M2 on its mount (emplacement.ts): its belt out through magOut and magIn, in again as the bolt stage starts (the
 * cover slammed on it); the handle worked twice through the bolt stage (|sin 2πt|: back at a quarter and three
 * quarters, home at a half and at the end).
 */
export const M2: readonly StageMark[] = [
  { stage: "start", at: 0, clip: "m2-cover-open" },
  { stage: "magOut", at: 0, clip: "ammo-can-off" },
  { stage: "magIn", at: 0, clip: "ammo-can-on" },
  { stage: "magIn", share: 0.45, clip: "mg-belt-lay", gain: 1.2 },
  { stage: "bolt", at: 0, clip: "m2-cover-slam" },
  { stage: "bolt", share: 0.25, clip: "m2-handle-back" },
  { stage: "bolt", share: 0.5, clip: "m2-handle-release" },
  { stage: "bolt", share: 0.75, clip: "m2-handle-back" },
  { stage: "bolt", share: 0.97, clip: "m2-handle-release" },
];

/** The M252's crates restocked (no keys of its own: the rounds shown change when it is done) — on the stages' events. */
export const MORTAR: readonly StageMark[] = [
  { stage: "start", at: 0, clip: "crate-open" },
  { stage: "magIn", at: 0, clip: "crate-shells" },
  { stage: "bolt", at: 0, clip: "crate-close" },
];
