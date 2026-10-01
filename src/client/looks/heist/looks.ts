/**
 * Heist's item looks (P7a's recipe: a definition, a look, a model — the
 * models are models.ts): the thief's lockpick and the guard's keys, tools
 * that are carried and never raised (`none`: nothing fires), what the dial
 * calls the work done with them, and their icons — side views in the kill
 * feed's 64 × 20 frame, as every item's.
 */
import type { IconDef, ItemLook, ModelId } from "../types";

/** A circle as a path (clockwise, or the other way to cut a hole: the glyphs fill even-odd). */
const circle = (cx: number, cy: number, r: number, cw = true): string =>
  `M${cx} ${cy - r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy + r}A${r} ${r} 0 1 ${cw ? 1 : 0} ${cx} ${cy - r}Z`;

export const HEIST_LOOKS: readonly ItemLook[] = [
  {
    id: "lockpick",
    model: "lockpick",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", clatter: 0.15 },
    icon: "lockpick",
    short: "Pick",
    channel: { label: "Picking the lock" },
  },
  {
    id: "keys",
    model: "keys",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", clatter: 0.3 },
    icon: "keys",
  },
];

/** How a kind of loot is drawn (client/renderers/loot.ts), by its definition's id (LOOTS). */
export interface LootLook {
  /** Its model: lying, and across its carrier's back (its origin on the floor under its middle, its length along x). */
  readonly model: ModelId;
  /** How much larger than life it lies (it reads from the camera's height), turned by how much (rad), over how strong a contact shadow. */
  readonly scale: number;
  readonly lie: number;
  readonly shadow: number;
}

export const LOOT_LOOKS: Readonly<Record<string, LootLook>> = {
  "loot-bag": { model: "loot-bag", scale: 1.2, lie: 0.5, shadow: 0.7 },
};

/** How a safe is drawn (client/renderers/safe.ts), by its definition's id (SAFES). */
export interface SafeLook {
  /** Its model: its door toward +x, swinging on the model's pivot (the `turret` channel). */
  readonly model: ModelId;
  /** How much larger than life it stands, and its contact shadow's strength. */
  readonly scale: number;
  readonly shadow: number;
  /** How far its door swings open (rad) and how long it takes (s). */
  readonly swing: number;
  readonly time: number;
}

export const SAFE_LOOKS: Readonly<Record<string, SafeLook>> = {
  safe: { model: "safe", scale: 1.12, shadow: 0.6, swing: 1.95, time: 0.9 },
};

export const HEIST_ICONS: readonly IconDef[] = [
  {
    // A pick side on, its hook to the right: the sleeved handle, the tapering shank and its hooked tip; under it the
    // tension wrench, an L.
    id: "lockpick",
    path: [
      "M12.6 6.4H27Q28.6 6.4 28.6 8V10.2Q28.6 11.8 27 11.8H12.6Q11 11.8 11 10.2V8Q11 6.4 12.6 6.4Z",
      "M28.6 8.2H48.6L51.4 4.6L53 5.8L49.6 10H28.6Z",
      "M18 14.6H45.2V12.4H47V16.4H18Z",
    ].join(""),
  },
  {
    // A ring of keys: the ring, one key along it with its two bits down, another hanging off at a slant.
    id: "keys",
    path: [
      circle(19, 9, 7.2),
      circle(19, 9, 5, false),
      "M26 7.4H50.6V9.4H47.8V12H45.6V9.4H43V13H40.8V9.4H26Z",
      "M24.6 12.2L43.4 16.6L42.9 18.6L40.2 18L39.7 19.9L37.6 19.4L38.1 17.5L24.1 14.2Z",
    ].join(""),
  },
];
