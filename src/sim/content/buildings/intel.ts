/**
 * Buildings, batch 4 — intel, power and stealth (docs/plan/milestones/buildings.md): definitions only.
 *
 * - **Generator** (`generator`): a compact diesel power plant on skids. Supplies power within 10 m to friendly
 *   powered buildings (sentries, etc.); hums softly while running; explodes violently on destruction, damaging nearby
 *   soldiers and structures. One a player.
 * - **Camera Post** (`camera-post`): a tall surveillance pole with a sweeping camera head (90° vision cone, 20 m
 *   range, sweeping ±35° around its facing). Uses the shared perception service (`viewerFoes`: walls, smoke and
 *   darkness blind it) and spots visible enemies for its team. Shootable. Two a player.
 * - **Listening Post** (`listening-post`): an acoustic tripod dish that detects hostile running footsteps and
 *   unsuppressed gunfire within 16 m — even through walls — and spots noisy enemies for its team. Walking quietly
 *   or firing through a suppressor stays hidden. Two a player.
 * - **Decoy Projector** (`decoy-projector`): a compact acoustic/holo emitter that periodically broadcasts fake
 *   running footsteps and gunfire impulses to lure enemy bots and put false sound rings on enemy screens. Two a player.
 *
 * APPEND ONLY: a new building at the end of `buildings`.
 */
import type { BuildingDef } from "../../build/types";
import type { BlastPayload } from "../../projectiles/types";
import type { BuildingBatch } from "./index";

const DEG = Math.PI / 180;

/** A generator's fuel tank and alternator blowing: violent enough to hurt nearby soldiers and structures alike. */
export const GENERATOR_BLAST = {
  kind: "blast",
  damage: 140,
  radius: 5.5,
  lift: 0.55,
  bodyZ: 1.0,
  penetration: 0.5,
  push: true,
  carve: true,
  tiles: 0.5,
  bang: { near: 4, far: 26, throughWall: 0.6, min: 0.08, z: 1 },
} as const satisfies BlastPayload;

export const GENERATOR: BuildingDef = {
  id: "generator",
  name: "Generator",
  blurb: "Supplies power within 10 m to friendly buildings. Explodes violently if destroyed.",
  geometry: { kind: "object", length: 1.3, width: 0.85, height: 1.15 },
  hp: 260,
  profile: "structure",
  buildTime: 6,
  dismantle: 2.5,
  cap: 2,
  price: 1100,
  turns: 4,
  spacing: 0.8,
  power: { gives: 10 },
  works: [{ kind: "power", radius: 10 }],
  damaged: 0.5,
  wreck: { life: 75, burn: 20 },
  explosion: GENERATOR_BLAST,
};

export const CAMERA_POST: BuildingDef = {
  id: "camera-post",
  name: "Camera Post",
  blurb: "Sweeping pole camera. Spots enemies in its arc; smoke, walls and dark blind it.",
  geometry: { kind: "object", length: 0.55, width: 0.55, height: 2.6 },
  hp: 90,
  profile: "turret",
  buildTime: 4,
  dismantle: 1.5,
  cap: 2,
  price: 900,
  turns: 16,
  spacing: 0.6,
  works: [{ kind: "camera", range: 20, arc: 45 * DEG, z: 2.4, sweep: 35 * DEG, period: 8, every: 0.25, hold: 1.8 }],
  damaged: 0.5,
  wreck: { life: 60, burn: 4 },
};

export const LISTENING_POST: BuildingDef = {
  id: "listening-post",
  name: "Listening Post",
  blurb: "Acoustic tripod. Hears enemy steps and shots within 16 m, even through walls.",
  geometry: { kind: "object", length: 0.75, width: 0.75, height: 1.55 },
  hp: 110,
  profile: "turret",
  buildTime: 4.5,
  dismantle: 1.5,
  cap: 2,
  price: 950,
  turns: 4,
  spacing: 0.7,
  works: [{ kind: "listener", range: 16, hold: 2.2, chime: 1.2 }],
  damaged: 0.5,
  wreck: { life: 60, burn: 4 },
};

export const DECOY_PROJECTOR: BuildingDef = {
  id: "decoy-projector",
  name: "Decoy Projector",
  blurb: "Fakes footsteps and gunfire to lure enemy bots and ring false sounds.",
  geometry: { kind: "object", length: 0.65, width: 0.65, height: 1.1 },
  hp: 100,
  profile: "turret",
  buildTime: 4,
  dismantle: 1.5,
  cap: 2,
  price: 850,
  turns: 4,
  spacing: 0.7,
  works: [{ kind: "decoy", every: 2.2, range: 2.5, gun: "carbine" }],
  damaged: 0.5,
  wreck: { life: 60, burn: 5 },
};

/** Batch 4: intel, power and stealth. */
export const INTEL: BuildingBatch = {
  id: "intel",
  buildings: [GENERATOR, CAMERA_POST, LISTENING_POST, DECOY_PROJECTOR],
};
