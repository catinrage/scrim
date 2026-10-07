/**
 * The launchers (docs/ROADMAP.md Phase 5): the RPG-7 and the M32 grenade
 * launcher, their rounds (AMMO) and what they fire (PROJECTILES). One file for
 * the family; its looks, icons and models live in client/looks/arsenal/
 * launchers*.ts. APPEND ONLY.
 *
 * - **RPG-7**: one PG-7V rocket in the tube and a slow reload (3 s, loaded at
 *   the muzzle); 7 kg. The rocket leaves at 35 m/s and its motor pushes it to
 *   125 m/s within half a second (P4's rocket motion, its small wobble); it
 *   blows up on anything it strikes, however close (no arming distance, no dud:
 *   the owner, 2026-10-06) — and self-destructs after 4.5 s. On impact a big blast, bigger than an HE (150 at the body, out
 *   to 5.5 m), with an anti-tank warhead's penetration (0.95: it beats a tank's
 *   side) and full damage to the wall tiles it reaches (nothing breaks yet). Its
 *   backblast (sim/items/backblast.ts): a 6 m cone of hot gas out of the back of
 *   the tube that hurts and shoves anyone behind it — teammates as friendly fire
 *   allows — and that a wall within 3 m behind throws back at the shooter. Its
 *   smoke — the trail along the rocket's first 22 m, the cloud behind the tube —
 *   is smoke as a grenade's (sim/projectiles/trail.ts: it hides, walls stop it,
 *   bullets and blasts carve it, it drifts and thins): a few seconds of a thin
 *   line, thicker by the launcher.
 * - **M32 MGL**: a six-round revolving cylinder, semi-automatic, reloaded
 *   round by round (the shell reload: a press with a round in it cuts it short).
 *   Its 40 mm HE rounds leave at 32 m/s on a low arc solved to come down on the
 *   aim point (P4's `solve-low`) and burst on any impact, however close: a
 *   medium blast, smaller than an HE's (80 out to 3.2 m).
 *
 * Bots use them at range against groups and into cover (`BotHints.splash`),
 * never closer than their blast reaches (`minRange`), and never with a wall or a
 * friend behind the tube (sim/bot-launchers.ts).
 */
import type { AmmoDef, ItemDef } from "../../items/types";
import type { BlastPayload, ProjectileDef } from "../../projectiles/types";

// ------------------------------------------------------------------ projectiles

/**
 * The PG-7V's HEAT warhead: 150 at the body, nothing from 5.5 m (an HE's 95 and 4.5 m); its centre 0.3 m off where it
 * struck; it beats nearly every facing armour class (a tank's side, not quite its front); it shoves, carves smoke and
 * gives the wall tiles it reaches its whole damage (nothing breaks until a material has hp). Its bang deafens whole
 * within 4 m, out to 20 m.
 */
export const RPG_BLAST = {
  kind: "blast",
  damage: 150,
  radius: 5.5,
  lift: 0.3,
  bodyZ: 1.0,
  penetration: 0.95,
  push: true,
  carve: true,
  tiles: 1,
  bang: { near: 4, far: 20, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

/** The 40 mm HE round's burst: 80 at the body, nothing from 3.2 m; a light armour's worth of penetration; a little tile damage. */
export const GRENADE_40MM_BLAST = {
  kind: "blast",
  damage: 80,
  radius: 3.2,
  lift: 0.15,
  bodyZ: 1.0,
  penetration: 0.35,
  push: true,
  carve: true,
  tiles: 0.4,
  bang: { near: 2.5, far: 14, throughWall: 0.5, min: 0.05, z: 1 },
} as const satisfies BlastPayload;

/**
 * The RPG's rocket: out of the tube at 35 m/s, its motor pushing 180 m/s² for 0.55 s up to 125 m/s with a slight
 * wobble, then coasting; armed from the tube: it goes off on whatever it strikes (walls, floors, props, bodies, hulls),
 * however close, or by itself after 4.5 s.
 * It flies true over its fighting range — its fins and motor hold it up against 0.9 of gravity (`lift`): it sinks at a
 * tenth of a free fall, 0.5 m in its first 100 m, and meets flat ground some 160 m out — and announces its strike
 * 0.4 s before (`incoming`: the hiss arriving).
 */
export const RPG_ROCKET: ProjectileDef = {
  id: "rpg-rocket",
  motion: "rocket",
  radius: 0.04,
  gravity: 9.8,
  drag: 0.03,
  thrust: { accel: 180, burn: 0.55, top: 125, wobble: 0.008, wobbleRate: 2.6, lift: 0.9 },
  fuse: 4.5,
  trigger: "impact",
  hitsBodies: true,
  tumble: 7,
  payload: RPG_BLAST,
  incoming: 0.4,
  // Shot in the air (by what looks for what flies: sim/projectiles/intercept.ts), its warhead goes off there.
  intercept: "detonate",
  // Its smoke (sim/projectiles/trail.ts): a thin line that hides what is behind it — a puff 2.3 m across every 1.5 m
  // (each well into the next: no gaps to see through) over its first 22 m (14 puffs), 4.5 s each, thinning over the
  // last 1.5 s; by the launcher (its first 4 m) 2.9 m across and 5.5 s.
  trail: { area: "rocket-smoke", every: 1.5, reach: 22, radius: 1.15, life: 4.5, near: { reach: 4, radius: 1.45, life: 5.5 } },
};

/** The 40 mm HE round: a low ballistic arc, armed from the muzzle (it bursts on any impact), no fuse of its own. */
export const ROUND_40MM_HE: ProjectileDef = {
  id: "40mm-he",
  motion: "ballistic",
  radius: 0.02,
  gravity: 9.8,
  drag: 0.015,
  fuse: -1,
  trigger: "impact",
  hitsBodies: true,
  tumble: 14,
  payload: GRENADE_40MM_BLAST,
  intercept: "detonate",
};

export const LAUNCHER_PROJECTILES: readonly ProjectileDef[] = [RPG_ROCKET, ROUND_40MM_HE];

// ------------------------------------------------------------------------ ammo

export const LAUNCHER_AMMO: readonly AmmoDef[] = [
  // The punch of a blast is none (a round's jolt to the aim: sim/punch.ts), so no `punch`.
  { id: "rpg-heat", name: "PG-7V HEAT rocket", penetration: 0.95, projectile: RPG_ROCKET.id },
  { id: "40mm-he", name: "40 × 46 mm HE", penetration: 0.35, projectile: ROUND_40MM_HE.id },
];

// ----------------------------------------------------------------------- items

export const RPG7: ItemDef = {
  id: "rpg7",
  name: "RPG-7",
  category: "heavy",
  tags: ["launcher", "rocket", "anti-tank"],
  // The launcher with its optic and a rocket in it: heavy to carry.
  weight: 7,
  runSpeed: 4.3,
  drawTime: 1.3,
  stack: 1,
  droppable: true,
  aim: "chest",
  // One rocket in the tube, two more on the back; loaded at the muzzle: fetch one, push it in, cock the hammer.
  ammo: {
    types: ["rpg-heat"],
    magazine: 1,
    reserve: 2,
    reload: {
      kind: "mag",
      time: 3,
      stages: [
        ["start", 0.2],
        ["magOut", 0.35],
        ["magIn", 0.3],
        ["bolt", 0.15],
      ],
    },
  },
  fire: {
    kind: "projectile",
    trigger: { press: "press", rpm: 30 },
    projectile: RPG_ROCKET.id,
    speed: 35,
    pitch: "level",
    // Steady on the shoulder, standing or crouched; wild on the move.
    spread: { base: 0.008, moving: 0.12, perShot: 0, max: 0.12, recovery: 0.5 },
    recoil: [0],
    recoilJitter: 0.004,
    backblast: {
      length: 6,
      arc: 0.38,
      damage: 70,
      back: 0.35,
      push: 7,
      reflect: { reach: 3, damage: 55, push: 5 },
      deafen: 0.7,
      // The cloud it leaves behind the tube: 4 m across, 2.2 m back (short of a wall), 5 s (sim/projectiles/trail.ts).
      smoke: { area: "rocket-smoke", radius: 2, life: 5, at: 2.2 },
    },
  },
  // The PGO-7 optic: one level, most of the speed kept.
  alt: { kind: "zoom", levels: 1, speed: 0.7 },
  // It likes 30 m, opens fire from 70 m, a rocket at a time; never within 10 m (its own blast), and it is what a bot
  // takes up against two or more enemies within 4 m of each other, or one behind cover.
  bot: { range: 30, fireRange: 70, burst: [1, 1], role: "fight", minRange: 10, splash: { group: 2, radius: 4 } },
};

export const M32: ItemDef = {
  id: "m32",
  name: "M32 MGL",
  category: "heavy",
  tags: ["launcher", "grenade-launcher"],
  weight: 6,
  runSpeed: 4.5,
  drawTime: 1.1,
  stack: 1,
  droppable: true,
  aim: "floor",
  // Six in the cylinder, twelve more on the vest; the cylinder swung open, a round at a time, swung shut. A press
  // with a round in it cuts the reload short (sim/items/reload.ts).
  ammo: { types: ["40mm-he"], magazine: 6, reserve: 12, reload: { kind: "shell", perShell: 0.5, start: 0.65, pump: 0.5 } },
  fire: {
    kind: "projectile",
    // Double-action: as fast as the trigger is pulled, the cylinder turning between rounds.
    trigger: { press: "press", rpm: 160 },
    projectile: ROUND_40MM_HE.id,
    // Slower than life (76 m/s), so the arc shows from above: 1.8 m high at 30 m, 3.2 m at 45 m; 100 m at most.
    speed: 32,
    pitch: "solve-low",
    spread: { base: 0.012, moving: 0.07, perShot: 0.012, max: 0.06, recovery: 0.35 },
    recoil: [0, 0.018, 0.026, 0.03],
    recoilJitter: 0.008,
  },
  // It likes 25 m, lobs from 60 m, two or three rounds a volley; never within 6 m; groups and cover as the RPG.
  bot: { range: 25, fireRange: 60, burst: [2, 3], role: "fight", minRange: 6, splash: { group: 2, radius: 3 } },
};

export const LAUNCHERS: readonly ItemDef[] = [RPG7, M32];
