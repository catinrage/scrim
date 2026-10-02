/**
 * Buildings, batch 2 (sim/content/buildings/sentries.ts): the Spotter Mortar — definitions only.
 *
 * A 60 mm tube on a turntable that shells what its team's radar shows (the `radar` sense: sim/build/
 * sentry-senses.ts), all round, 6.5 to 62 m off: it lays on a spotted enemy, takes 1.5 s over it, then drops a shell
 * every 5 s on where the radar has it — for as long as someone of its side sees it, and 2 s after. A shell flies 2.2
 * to 2.6 s on its high arc and whistles in for its last 1.8 s: whoever hears it and runs is clear of it. It lands in a
 * circle 1 m plus 3 % of the range wide (radius: 1.9 m at 30 m) and bursts 110 at its heart, nothing from 5.5 m — a
 * grenade and a little more; half the pit's 81 mm.
 *
 * It shells nobody it was not shown, nothing under a roof (the shell would burst on it), nothing within its own
 * least range, and never where one of its side stands within the burst and the scatter (the pit crews' rule:
 * sim/seats/shelling.ts). It stands under the open sky only. Ten shells, restocked as a belt is; they cook off when
 * it is wrecked. One a player. *Counter:* stay unspotted; keep moving when it whistles; a roof; its feet.
 *
 * APPEND ONLY.
 */
import type { BuildingDef } from "../../build/types";
import type { AmmoDef, ItemDef } from "../../items/types";
import type { BlastPayload, ProjectileDef } from "../../projectiles/types";
import { TURRET, WRECK } from "./sentry-armour";

/** The shell's round: what the tube loads (the HUD and the kill feed call it by the tube's name). */
export const SPOTTER_AMMO: AmmoDef = { id: "60mm-he", name: "HE 60 mm", penetration: 0.45, projectile: "spotter-shell" };

/**
 * How much faster its shell flies its arcs than under true gravity (the pit's 81 mm flies the same way:
 * content/emplacements.ts SHELL_PACE): the same paths in half the time.
 */
const PACE = 2;

/** A 60 mm HE shell's burst: 110 at the heart, nothing from 5.5 m; its centre 0.3 m up; it chips walls a little. */
export const SPOTTER_BLAST = {
  kind: "blast",
  damage: 110,
  radius: 5.5,
  lift: 0.3,
  bodyZ: 1.0,
  penetration: 0.45,
  push: true,
  carve: true,
  tiles: 0.35,
  bang: { near: 3.5, far: 22, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

/** Its shell in flight: a finned bomb on a ballistic arc, armed after 8 m, announced 1.8 s before it lands. */
export const SPOTTER_SHELL: ProjectileDef = {
  id: "spotter-shell",
  motion: "ballistic",
  radius: 0.035,
  gravity: 9.8 * PACE * PACE,
  drag: 0.004 * PACE,
  arm: { distance: 8, time: 0 },
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 0,
  payload: SPOTTER_BLAST,
  incoming: 1.8,
  intercept: "detonate",
};

/** The Spotter Mortar's tube: mounted only. A shell every 5 s at 50 m/s on the high arc solved to its aim point. */
export const SPOTTER_TUBE: ItemDef = {
  id: "spotter-tube",
  name: "Spotter mortar",
  category: "heavy",
  tags: ["mounted", "sentry", "mortar"],
  weight: 30,
  runSpeed: 1,
  drawTime: 0.5,
  stack: 1,
  droppable: false,
  aim: "floor",
  ammo: { types: [SPOTTER_AMMO.id], magazine: 10, reserve: 0, reload: { kind: "none" } },
  fire: {
    kind: "projectile",
    trigger: { press: "press", rpm: 12 },
    projectile: SPOTTER_SHELL.id,
    speed: 25 * PACE,
    pitch: "solve-high",
    spread: { base: 0, moving: 0, perShot: 0, max: 0, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
    dispersion: { base: 1, perMetre: 0.03 },
  },
};

/** Its shells cooking off as it is wrecked whole: a burst at its feet — keep your distance when you bring it down. */
const SHELLS_BURST = {
  kind: "blast",
  damage: 80,
  radius: 4,
  lift: 0.5,
  bodyZ: 1.0,
  penetration: 0.3,
  push: true,
  carve: true,
  tiles: 0,
  bang: { near: 2.5, far: 16, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

export const SPOTTER_MORTAR: BuildingDef = {
  id: "spotter-mortar",
  name: "Spotter Mortar",
  blurb: "Shells what your team has spotted, 6 to 62 m off. It whistles 1.8 s ahead.",
  // (1.25 m to the top of its loader: a round at chest height strikes it. Its tube stands over that.)
  geometry: { kind: "object", length: 1.1, width: 1.1, height: 1.25 },
  hp: 220,
  profile: TURRET.id,
  buildTime: 8,
  dismantle: 2.5,
  cap: 1,
  price: 2600,
  turns: 4,
  spacing: 1,
  // Its shell goes up: never under a roof.
  ground: { sky: true },
  power: { needs: true },
  works: [
    {
      kind: "sentry",
      // All round. Its muzzle stands over its own box (`z`): a shell leaves clear of it.
      mount: { item: SPOTTER_TUBE.id, at: { x: 0, y: 0, z: 1.3 }, arc: Math.PI, turn: 1.4, reach: 0.2 },
      sense: { kind: "radar", memory: 2 },
      react: 1.5,
      linger: 1,
      laid: 0.02,
    },
  ],
  damaged: 0.5,
  wreck: WRECK,
  explosion: SHELLS_BURST,
};
