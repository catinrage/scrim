/**
 * Strike's looks (P7a's recipe: a definition, a look, a model — the models are models.ts): the defenders' defuse kit,
 * a tool that is carried and never raised; the bomb as an item — held as a grenade is, set down with both hands while
 * it is planted —; the bomb's icon; and how the bomb is drawn (client/renderers/bomb.ts), by its definition's id
 * (BOMBS): lying, slung on its carrier's back, planted — its light blinking with its beeps. Nothing rings around it.
 */
import type { BlastExtra } from "../deployables/looks";
import type { BlastLook, IconDef, ItemLook, ModelId } from "../types";

export const STRIKE_LOOKS: readonly ItemLook[] = [
  {
    id: "defuse-kit",
    model: "defuse-kit",
    hold: "grenade",
    reload: "none",
    fire: "none",
    sound: { draw: "grenade", clatter: 0.3 },
    icon: "defuse-kit",
    short: "Kit",
  },
  {
    // The bomb in hand: held up as a grenade is; planting, both hands set it down (the channel's own words).
    id: "c4",
    model: "bomb",
    hold: "grenade",
    reload: "none",
    fire: "deploy",
    sound: { draw: "grenade", clatter: 0.5 },
    icon: "c4",
    short: "Bomb",
    channel: { label: "Planting the bomb", hands: "set-down" },
    // Laid on the floor, not dug in; no marker where it goes — nothing is drawn round the bomb (its hint says where).
    deploy: { mark: false, dust: false },
  },
];

/** How a kind of bomb is drawn (client/renderers/bomb.ts). */
export interface BombLook {
  /** Its model: lying flat on the floor, and slung across its carrier's back (its origin on the floor under its middle, its length along x). */
  readonly model: ModelId;
  /** How much larger than life it lies (it reads from the camera's height), and its contact shadow's strength. */
  readonly scale: number;
  readonly shadow: number;
  /** How large it is on a back (< 0: as the soldiers are drawn, as every item on a body is). */
  readonly worn: number;
  /** Its light: colour (HDR), how far it shines (m) when it blinks, how long a blink holds (s), and how much brighter the last seconds are. */
  readonly light: { readonly color: readonly [number, number, number]; readonly radius: number; readonly hold: number; readonly urgent: number };
  /** Its blast (client/systems/effects-blasts.ts `blastLookOf`): a size, a light and a few burning bits — beside the column of smoke and dust every big charge throws (BLAST_EXTRAS). */
  readonly blast: BlastLook;
}

export const BOMB_LOOKS: Readonly<Record<string, BombLook>> = {
  c4: {
    model: "bomb",
    scale: 2,
    shadow: 0.8,
    worn: -1,
    light: { color: [1.7, 0.1, 0.045], radius: 3.6, hold: 0.09, urgent: 1.6 },
    blast: { size: 2.3, light: 1.7, burning: 6, smoke: 1.3, boom: true },
  },
};

/** What its blast adds to the stock one (client/systems/deployables-blasts.ts), by what went off: the bomb's id. */
export const STRIKE_BLAST_EXTRAS: readonly BlastExtra[] = [{ id: "c4", column: true }];

const R = (x: number, y: number, w: number, h: number): string => `M${x} ${y}h${w}v${h}h${-w}z`;

/** Side on (64 × 20, filled even-odd: overlaps cut lines). */
export const STRIKE_ICONS: readonly IconDef[] = [
  {
    // A pouch with a flap and strap, a pair of cutters standing out of it, red grips to the right.
    id: "defuse-kit",
    path: [R(10, 6, 28, 11), R(10, 6, 28, 3), R(22, 6, 5, 6), "M38 8.4L52 5.6L53.6 7.4L40 11Z", "M38 12.4L52.4 12.6L52 14.4L38 14.6Z"].join(""),
  },
  {
    // The bomb: a slab with its straps, the timer housing on top with its window, three wires to the pencil at its end.
    // (Its definition's id: the kill feed's icon for whoever the blast killed.)
    id: "c4",
    path: [R(8, 8, 40, 9), R(14, 8, 3, 9), R(38, 8, 3, 9), R(18, 4, 20, 4), R(21, 5, 9, 2), R(47, 11, 9, 2.4), R(33, 2.4, 3, 2.4)].join(""),
  },
];
