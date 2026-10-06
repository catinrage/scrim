/**
 * Emplacements (docs/ROADMAP.md Phase 7; docs/tracks/emplacements.md): what the map's `mg` and `mortar` placements
 * stand for — each a definition of seats and mounts (sim/seats/types.ts) — and the mounted weapons they carry, which
 * are ordinary items (tagged "mounted": nobody carries one, the give picker leaves them out), with their rounds.
 * APPEND ONLY.
 *
 * The M2 nest: a Browning M2 (.50 BMG) on its tripod behind a sandbag ring, ±60° either side of where the nest faces,
 * traversing at 1.6 rad/s. A body round kills in two, a centre hit in one; through kevlar nearly all of it. 550 rounds a
 * minute from a 150-round belt, a 7 s box change; it walks off the aim as it fires (a learnable wander) and overheats
 * after ~7.5 s of continuous fire (70 rounds), then takes ~4 s to cool enough to fire again — bursts keep it cool.
 *
 * The mortar pit: an M252 81 mm mortar on its baseplate in a sandbagged pit, all round, its crew kneeling by the tube
 * behind the bags. A stack of twelve shells (HE or smoke: the number keys pick the next), one every 3 s, another stack
 * fetched in 6 s. Each shell leaves at 84 m/s on the high arc solved to come down on the aim point — its steepest arc,
 * 88°, still lands ~12 m off (the least range), its farthest ~178 m — and lands in a circle round it 1.2 m plus 2.8 %
 * of the range wide (radius: ~5.5 m at 150 m); 3.3–4.3 s in the air (the playtest halved it: the arcs a 42 m/s shell
 * flies under true gravity, flown twice as fast — SHELL_PACE), it whistles in for the last 0.9.
 * Its HE is a big blast (160 at the heart, out to 7.5 m, a bang heard far off); its smoke a cloud where it lands.
 */
import type { AmmoDef, ItemDef } from "../items/types";
import type { BlastPayload, ProjectileDef } from "../projectiles/types";
import { punchDeg } from "../punch";
import type { EmplacementDef } from "../seats/types";
import { sway } from "./arsenal/rifles";

const DEG = Math.PI / 180;

export const EMPLACEMENT_AMMO: readonly AmmoDef[] = [
  // A .50's round beats light hull armour; it knocks a soldier's aim hardest of any small arm.
  { id: "50bmg", name: ".50 BMG", penetration: 0.7, punch: punchDeg(0.09) },
  // The mortar's shells: what each loads (the HUD calls them by their name's first word).
  { id: "81mm-he", name: "HE 81 mm", penetration: 0.6, projectile: "mortar-he" },
  { id: "81mm-smoke", name: "Smoke 81 mm", penetration: 0, projectile: "mortar-smoke" },
];

/**
 * How much faster a mortar shell flies its arcs than a 42 m/s shell would under true gravity (the playtest: flights
 * halved, from 6.6–8.5 s to 3.3–4.3 s). Launched this much faster, with gravity × its square and drag × it, a shell
 * flies exactly the same path in 1/SHELL_PACE of the time: the same range rings, least range and dispersion.
 */
const SHELL_PACE = 2;

/**
 * A mortar shell's body in flight: a finned bomb on a ballistic arc, a little drag, armed from the tube (it goes off on
 * whatever it strikes, however close: no dud — the owner, 2026-10-06), announced 0.9 s out (the same stretch of its
 * fall as 1.8 s at the old pace).
 */
const SHELL = {
  motion: "ballistic",
  radius: 0.045,
  gravity: 9.8 * SHELL_PACE * SHELL_PACE,
  drag: 0.004 * SHELL_PACE,
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 0,
  incoming: 1.8 / SHELL_PACE,
} as const;

/**
 * An 81 mm HE shell's blast: 160 at the heart, nothing from 7.5 m (an HE grenade's 95 to 4.5 m); its centre 0.3 m
 * up, reaching for the torso; it beats light armour, shoves and carves smoke like a grenade, and takes 60 % to the
 * wall tiles it reaches (sim/damage/tiles.ts). Its bang deafens whole within 5 m, fading out by 30 m.
 */
export const MORTAR_BLAST = {
  kind: "blast",
  damage: 160,
  radius: 7.5,
  lift: 0.3,
  bodyZ: 1.0,
  penetration: 0.6,
  push: true,
  carve: true,
  tiles: 0.6,
  bang: { near: 5, far: 30, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

export const EMPLACEMENT_PROJECTILES: readonly ProjectileDef[] = [
  // (Shot in the air by what looks for what flies — sim/projectiles/intercept.ts —, an HE shell bursts up there; a smoke shell is spent.)
  { id: "mortar-he", ...SHELL, payload: MORTAR_BLAST, intercept: "detonate" },
  { id: "mortar-smoke", ...SHELL, payload: { kind: "area", area: "smoke" }, intercept: "destroy" },
];

/** The M2 on its tripod: mounted only (a nest's), never carried. */
export const M2: ItemDef = {
  id: "m2",
  name: "M2 .50",
  category: "heavy",
  tags: ["mounted", "hmg", "automatic"],
  weight: 38,
  runSpeed: 1,
  drawTime: 0.4,
  stack: 1,
  droppable: false,
  aim: "chest",
  ammo: {
    types: ["50bmg"],
    magazine: 150,
    reserve: 300,
    // Cover up, the old belt out, the new box on and the belt laid in, cover down and charged twice.
    reload: { kind: "mag", time: 7, stages: [["start", 0.14], ["magOut", 0.3], ["magIn", 0.34], ["bolt", 0.22]] },
  },
  fire: {
    kind: "hitscan",
    trigger: { press: "hold", rpm: 550 },
    damage: 85,
    damageType: "bullet",
    pellets: 1,
    range: 180,
    falloff: 0.99,
    falloffStart: 20,
    armourPierce: 0.9,
    // Steady on its tripod (a mount never moves), a cone that opens as a burst goes on.
    spread: { base: 0.008, moving: 0, perShot: 0.0022, max: 0.03, recovery: 0.1 },
    // It walks off the aim as a burst goes on: a slow wander either side, the same every burst, a little noise on it.
    recoil: sway(40, [
      [0, 0],
      [4, 0.006],
      [10, -0.005],
      [17, 0.009],
      [25, -0.004],
      [32, 0.008],
      [39, -0.002],
    ]),
    recoilJitter: 0.0025,
    tracerEvery: 4,
  },
  heat: { perShot: 0.0143, coolPerSecond: 0.15, lockAt: 1, unlockAt: 0.42 },
};

/** The M252 81 mm mortar: its tube on the baseplate, a stack of shells beside it; mounted only (a pit's). */
export const M252: ItemDef = {
  id: "m252",
  name: "M252 81 mm",
  category: "heavy",
  tags: ["mounted", "mortar"],
  weight: 41,
  runSpeed: 1,
  drawTime: 0.5,
  stack: 1,
  droppable: false,
  aim: "floor",
  // Twelve shells stacked by the tube (HE or smoke: the round it loads next), another stack fetched in 6 s.
  ammo: { types: ["81mm-he", "81mm-smoke"], magazine: 12, reserve: 24, reload: { kind: "mag", time: 6 } },
  fire: {
    kind: "projectile",
    // Hang a shell, let it drop, fetch the next: one every 3 s.
    trigger: { press: "press", rpm: 20 },
    projectile: "mortar-he",
    speed: 42 * SHELL_PACE,
    pitch: "solve-high",
    spread: { base: 0, moving: 0, perShot: 0, max: 0, recovery: 1 },
    recoil: [0],
    recoilJitter: 0,
    dispersion: { base: 1.2, perMetre: 0.028 },
  },
};

/** The mounted weapons, in the registry's order. */
export const EMPLACEMENT_ITEMS: readonly ItemDef[] = [M2, M252];

/** A sandbagged MG nest: the M2's pivot over the front of the nest, its gunner behind the spade grips. */
export const MG_NEST: EmplacementDef = {
  id: "mg-nest",
  name: "M2 nest",
  placement: "mg",
  mounts: [{ item: M2.id, at: { x: 0.3, y: 0, z: 1.12 }, arc: 60 * DEG, turn: 1.6, reach: 1.4 }],
  seats: [{ name: "gunner", at: { x: -0.85, y: 0, z: 0 }, control: "aim", mounts: [0], stance: "stand" }],
  reach: 1.8,
  // The tripod's legs and the gun's body round the pivot.
  footprint: { x: 0.3, y: 0, r: 0.32 },
  // Behind the gun the gunner's screen is a little taller (the nest's look holds the camera to it).
  screen: { height: 19 },
};

/** A mortar pit: the tube on its baseplate in the middle, all round; its crew kneeling by it, left and behind. */
export const MORTAR_PIT: EmplacementDef = {
  id: "mortar-pit",
  name: "Mortar pit",
  placement: "mortar",
  mounts: [{ item: M252.id, at: { x: 0, y: 0, z: 0.85 }, arc: Math.PI, turn: 1.2, reach: 0.3 }],
  seats: [{ name: "crew", at: { x: -0.5, y: -0.5, z: 0 }, control: "aim", mounts: [0], stance: "kneel" }],
  reach: 2.2,
  footprint: { x: 0, y: 0, r: 0.4 },
};

/** Every emplacement, in the registry's order. */
export const EMPLACEMENT_DEFS: readonly EmplacementDef[] = [MG_NEST, MORTAR_PIT];
