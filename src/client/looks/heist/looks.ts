/**
 * Heist's item looks (P7a's recipe: a definition, a look, a model — the
 * models are models.ts): the thief's lockpick and the guard's keys, tools
 * that are carried and never raised (nothing fires), and his handcuffs —
 * held by their chain when raised (key 7), worked with E or Fire —, what
 * the dial calls the work done with them, and their icons — side views in
 * the kill feed's 64 × 20 frame, as every item's. And how the safe, the loot
 * and cuffs locked on someone are drawn (their renderers').
 */
import type { IconDef, ItemLook, ModelId } from "../types";
import { SAFE_DIAL } from "./models";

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
    // Down on a knee at the lock, the pick raked in it, the wrench held under it (client/rig/work.ts).
    channel: { label: "Picking the lock", work: "pick" },
  },
  {
    id: "keys",
    model: "keys",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", clatter: 0.3 },
    icon: "keys",
    // Down at a friend's cuffed wrists, a key worked in their lock (client/rig/work.ts; the dial's label: "Uncuffing").
    channel: { label: "Uncuffing", work: "pick" },
  },
  {
    id: "cuffs",
    model: "cuffs",
    hold: "grenade",
    reload: "none",
    fire: "restrain",
    sound: { draw: "grenade", clatter: 0.4 },
    icon: "cuffs",
    short: "Cuffs",
    // Down beside him, the cuffs ratcheted shut on the wrists behind his back (client/rig/work.ts).
    channel: { label: "Cuffing", work: "cuff" },
  },
];

/** How cuffs locked on a soldier are drawn (client/renderers/cuffs.ts): larger than life, so they read at his back from the camera's height. */
export const CUFFS_WORN = { scale: 1.7 } as const;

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
  // appended (the loot about the depot: client/looks/heist/loot-models.ts)
  "cash-box": { model: "cash-box", scale: 1.35, lie: 0.3, shadow: 0.65 },
  "jewel-case": { model: "jewel-case", scale: 1.4, lie: -0.4, shadow: 0.6 },
  "gold-crate": { model: "gold-crate", scale: 1.1, lie: 0.15, shadow: 0.8 },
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
  /** Where the hands work its lock (its model's frame, m): the face of its dial. */
  readonly dial: { readonly x: number; readonly y: number; readonly z: number };
}

export const SAFE_LOOKS: Readonly<Record<string, SafeLook>> = {
  safe: { model: "safe", scale: 1.25, shadow: 0.6, swing: 1.95, time: 0.9, dial: SAFE_DIAL },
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
  {
    // A pair of handcuffs: two bracelets, each with its lock's housing, the links of the chain between them.
    id: "cuffs",
    path: [
      circle(19, 10, 7.6),
      circle(19, 10, 5.2, false),
      circle(45, 10, 7.6),
      circle(45, 10, 5.2, false),
      "M25.4 7.2H29.6V12.8H25.4Z",
      "M34.4 7.2H38.6V12.8H34.4Z",
      "M29.6 9.1H32.6V10.9H29.6Z",
      "M31.4 9.1H34.4V10.9H31.4Z",
    ].join(""),
  },
];
