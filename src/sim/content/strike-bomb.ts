/**
 * Strike's bomb, as data (docs/plan M6.4; the rules are sim/strike/bomb*.ts): how long it takes to plant and to
 * defuse, how long its fuse runs, the tempo of its beeps, the blast. CS2's numbers are the first ones: tune them
 * here.
 *
 * - **Plant** 3.2 s, E held in a site; **fuse** 40 s; **defuse** 10 s, 5 s with the kit (CS2: the same);
 * - **the beeps**: one a second as the fuse starts, quickening to eleven a second at the end (CS2's whine; the
 *   table is a piece-wise line: the gap in seconds at so many seconds left);
 * - **the blast**: 500 at its heart falling off over 14 m — a man standing in the open is dead within about 11 m of
 *   it, armour and all —, as a wall or a block holds it (the 2.5D line rule of every blast), deafening everyone
 *   within 30 m; it breaks no wall (Strike's are the map's, and the map's are whole). CS2's radius is 500 units, 12.7 m
 *   — the sites here are 15 × 15, so a little more;
 * - **the defuse kit**: carried equipment tagged `defuse` — the bomb asks for the tag, never the item. Its price and
 *   side are the catalogue's (content/strike-catalogue.ts).
 *
 * What the bomb pays is Strike's economy (content/strike.ts STRIKE_ECONOMY.bonus: "planted", "defused").
 *
 * APPEND-ONLY, like every content list.
 */
import type { ItemDef } from "../items/types";
import type { BombDef } from "../strike/bomb-types";

/** The tag of what makes a defuse shorter (BombDef.defuse.tool). */
export const DEFUSE_TAG = "defuse";

/** The defenders' defuse kit: pliers and a cutter in a pouch, carried and never raised (bought: sim/strike/buy.ts). */
export const DEFUSE_KIT: ItemDef = {
  id: "defuse-kit",
  name: "Defuse kit",
  category: "equipment",
  tags: ["tool", DEFUSE_TAG],
  weight: 0.3,
  runSpeed: 5.0,
  drawTime: 0,
  stack: 1,
  droppable: false,
  aim: "chest",
};

/** Strike's items besides the arsenal's, in the registry's order. */
export const STRIKE_ITEMS: readonly ItemDef[] = [DEFUSE_KIT];

/** The bomb: a block of plastic explosive with a timer and a blinking light. */
export const C4: BombDef = {
  id: "c4",
  name: "Bomb",
  plantTime: 3.2,
  fuse: 40,
  defuse: { time: 10, kit: 5, tool: DEFUSE_TAG },
  beeps: [
    [40, 1],
    [30, 0.8],
    [20, 0.55],
    [10, 0.3],
    [5, 0.18],
    [1, 0.09],
  ],
  // Made out from 70 m in the open (the audio's reach for it), a bot goes to look from 16 m.
  beep: { reach: 16, audible: 70, z: 0.2 },
  ahead: 0.45,
  blast: { kind: "blast", damage: 500, radius: 14, lift: 0.3, bodyZ: 1.0, penetration: 1, push: true, carve: true, tiles: 0, bang: { near: 8, far: 30, throughWall: 0.5, min: 0.05, z: 1 } },
};

/** The bomb a match is played with (BOMBS): the plain one. */
export const MATCH_BOMB = C4.id;

/** Every bomb, in the registry's order. */
export const BOMB_DEFS: readonly BombDef[] = [C4];
