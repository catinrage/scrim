/**
 * The piloted quadcopter (docs/ROADMAP.md Phase 7; docs/tracks/drone.md), as data: its definition (DRONES), the kit
 * that launches one from a soldier's hands, the grenade its clamp lets go of, and how its airframe takes a blow.
 * APPEND ONLY.
 *
 * The quad: it climbs to 10 m (7–14 on the wheel), above every roof and palm, and flies at up to 12 m/s with a
 * little lag (it leans into each push); 75 s of battery; its radio reaches 60 m from its pilot in the open, a fifth
 * less for each wall between them, and half a second beyond it the link is lost and it falls. It carries four HE
 * grenades on an impact fuze (the HE's blast; the sandbox's No reloads: never spent); its camera spots every enemy within 55° of straight down (up to 24 m
 * out) that no roof or canopy hides, for its pilot's team, twice a second. 40 hit points in a disc of 0.36 m: a
 * rifle round or two brings it down.
 *
 * The kit: a deployable (key 6) — Fire held 0.9 s sets the quad down in front of the soldier (under open sky), who
 * kneels over its controller and flies it at once; the drone flies home when let go (E) and lands where it rose from —
 * its battery flat or its link lost, where it is — and lies there for E to pick up: the kit is carried again, ready
 * to launch (sim/drone/set-down.ts).
 */
import { escortDefs, ESCORT_ITEMS } from "./escort-drones";
import type { DroneDef } from "../drone/types";
import type { ResistanceProfile } from "../damage/types";
import type { ItemDef } from "../items/types";
import type { ProjectileDef } from "../projectiles/types";
import { GRENADE_BOUNCE, HE_BLAST } from "./projectiles";

const DEG = Math.PI / 180;

export const QUAD: DroneDef = {
  id: "quad",
  name: "Remote-Controlled Drone",
  seats: [{ name: "pilot", at: { x: 0, y: 0, z: 0 }, control: "fly", mounts: [], stance: "kneel", remote: true }],
  mounts: [],
  cruise: 10,
  minAlt: 7,
  maxAlt: 14,
  altStep: 1,
  climb: 4,
  speed: 12,
  response: 2.6,
  accel: 16,
  yawRate: 3.5,
  battery: 75,
  range: 60,
  wallLoss: 0.2,
  lostAfter: 0.5,
  hp: 40,
  radius: 0.36,
  band: 0.14,
  profile: "drone",
  bombs: 4,
  bomb: "drone-he",
  bombItem: "he",
  dropEvery: 0.8,
  spot: { every: 0.5, halfAngle: 55 * DEG, reach: 24, hold: 1.2 },
  spinUp: 0.5,
  landSpeed: 2.5,
  landNear: 0.35,
  fallSpin: 9,
  wreckTime: 25,
  gravity: 9.8,
  recharge: 25,
  restock: 40,
  // Its feed: 30 m tall at its cruise height, wider the higher it climbs, leaning up to 6 m toward the pointer.
  screen: { height: 30, widen: 1.4, from: 10, lean: 6 },
};

export const DRONE_DEFS: readonly DroneDef[] = [QUAD, ...escortDefs(QUAD)];

/** The kit: a quadcopter folded in its case and its controller. Fire held sets it down and flies it. */
export const DRONE_KIT: ItemDef = {
  id: "drone",
  name: "Remote-Controlled Drone",
  category: "deployable",
  tags: ["gadget"],
  weight: 1.6,
  runSpeed: 4.8,
  drawTime: 0.5,
  stack: 1,
  droppable: "hand",
  aim: "floor",
  fire: { kind: "deploy", entity: "drone", def: "quad", place: "ahead", reach: 0.9, time: 0.9, maxOwned: 1, pilot: true, breaks: { hurt: true }, sky: true },
};

export const DRONE_ITEMS: readonly ItemDef[] = [DRONE_KIT, ...ESCORT_ITEMS];

/**
 * The grenade the drone lets go of: the HE's body and blast, fuzed to go off where it first strikes (the floor, a
 * roof, a wall's top) — so it lands where the reticle shows, and goes off there.
 */
export const DRONE_BOMB: ProjectileDef = {
  id: "drone-he",
  motion: "bounce",
  radius: 0.06,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  hitsBodies: false,
  tumble: 4,
  fuse: 6,
  trigger: "impact",
  payload: HE_BLAST,
  intercept: "detonate",
  incoming: 1.2,
};

export const DRONE_PROJECTILES: readonly ProjectileDef[] = [DRONE_BOMB];

/** A quadcopter's airframe: rounds and pellets whole, blasts and fire more (it is light), no bleeding, no gas. */
export const DRONE_PROFILE: ResistanceProfile = { id: "drone", scale: { gas: 0, bleed: 0, explosive: 1.5, fire: 1.5 } };
