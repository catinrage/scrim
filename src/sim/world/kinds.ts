/**
 * ENTITY_KINDS (foundation §3.2, §3.3): the code registry of entity kinds,
 * by the `kind` string every entity record carries (`entityKinds()`). A
 * plain record filled in a fixed order; a new kind is its module plus one
 * entry in `fill`. Tests may add kinds of their own under ids starting with
 * `test-` (`addTestKind`), and take them out again when they are done
 * (`removeTestKind`, through tests/test-kinds.ts): a kind's `begin` runs in
 * every sim of the process.
 *
 * It fills itself on first use, not as this module loads: the kinds' modules
 * import half the sim (a pickup's E, a grenade's blast), and some of that
 * leads back here, so at load time a kind may not be defined yet.
 */
import { AREA } from "../areas/area";
import { PICKUP, RACK } from "../drops";
import { DUMMY } from "../dummies";
import { PROJECTILE } from "../projectiles/projectile";
import { PORTAL } from "../portals/portal";
import { MINE } from "../deployables/mine";
import { EMPLACEMENT } from "../seats/emplacement";
import { SUPPLY } from "../supply/supply";
import { DRONE } from "../drone/drone";
import { DRONE_STATION } from "../drone/station";
import { VEHICLE } from "../vehicles/vehicle";
import { WRECK } from "../vehicles/wreck";
import { SWITCH } from "../lamps/switch";
import { DOOR } from "../doors/door";
import { LOOT } from "../heist/loot";
import { SAFE } from "../heist/safe";
import { CUFFS } from "../heist/cuffs";
import { WINDOW } from "../heist/security";
import { BUILDING } from "../build/building";
import { RUIN } from "../build/ruin";
import { PULSE_KIND } from "../pulse";
import { DECOY_KIND } from "../decoys/decoy";
import { FORCE_KIND } from "../forces/held";
import { BOMB } from "../strike/bomb";
import { BEACON } from "../beacon/beacon";
import { FLAG } from "../ctf/flag";
import { LANE } from "../units/lane";
import { UNIT } from "../units/unit";
import type { KnownEntity } from "../known";
import type { AnyKindDef, Entity, EntityKindDef, EntityKindId } from "./entity";

const KINDS: Record<EntityKindId, AnyKindDef> = {};
let filled = false;

function add(def: AnyKindDef): void {
  if (Object.hasOwn(KINDS, def.id)) throw new Error(`Duplicate entity kind "${def.id}"`);
  KINDS[def.id] = def;
}

/** Every kind, in the order of the tick's phases. */
function fill(): void {
  if (filled) return;
  filled = true;
  add(PICKUP);
  add(RACK);
  add(DUMMY);
  add(PROJECTILE);
  add(AREA);
  // appended (the portal gun: no phase, it never steps)
  add(PORTAL);
  // appended (the emplacements: MG nests and mortar pits, stepping in the control phase)
  add(EMPLACEMENT);
  // appended (Phase 6: the ammo box's crate)
  add(SUPPLY);
  // appended (Phase 5: mines and tripwires, sim/deployables/)
  add(MINE);
  // appended (Phase 7: the drone, flying in the control phase; its station's table, charging in the static phase)
  add(DRONE);
  add(DRONE_STATION);
  // appended (Phase 8: vehicles, stepping in the control phase, and the wrecks they leave)
  add(VEHICLE);
  add(WRECK);
  // appended (Heist's world pieces: what turns the lamps off and on; it never steps)
  add(SWITCH);
  // appended (Heist's world pieces: doors, their leaves swinging in the static phase)
  add(DOOR);
  // appended (Heist: the loot, riding with its carrier once the soldiers have moved; the safe, which never steps)
  add(LOOT);
  add(SAFE);
  // appended (Heist: cuffs locked on a soldier, riding with him)
  add(CUFFS);
  // appended (Buildings: what a builder's kit puts up, stepping with the deployed things; the ruin a wrecked one leaves)
  add(BUILDING);
  add(RUIN);
  // appended (sound: a wave running out from where it was made, stepping with what is deployed)
  add(PULSE_KIND);
  // appended (sound: a decoy lying where it was left, playing its script with what is deployed)
  add(DECOY_KIND);
  // appended (forces: one left standing for a moment — a scream's cone —, ageing in the control phase)
  add(FORCE_KIND);
  // appended (Strike's bomb: carried, dropped, planted, defused — stepping with what is deployed)
  add(BOMB);
  // appended (Beacon's lanterns: one on every beacon spot, the one that burns a lamp of the dark rule's; they never step)
  add(BEACON);
  // appended (Capture the Flag: a team's flag, riding with its carrier once the soldiers have moved)
  add(FLAG);
  // appended (the base-war mode: units fighting by themselves, stepping in the control phase; the lanes they walk)
  add(UNIT);
  add(LANE);
  // appended (Heist security pass, M14: breakable glass windows on sill tiles)
  add(WINDOW);
}

/** ENTITY_KINDS: every entity kind by id (a record: iterate it in registration order). */
export function entityKinds(): Readonly<Record<EntityKindId, AnyKindDef>> {
  fill();
  return KINDS;
}

/**
 * The kind of an entity (throws on a kind nobody registered: the state and the code disagree) — of the sim's own
 * record `e`, or of what a client knows of one (sim/known.ts): the kind's questions take either.
 */
export function kindOf<E extends Entity>(e: E): EntityKindDef<E>;
export function kindOf<V extends KnownEntity>(e: V): EntityKindDef<Entity, V>;
export function kindOf(e: Pick<Entity, "kind">): AnyKindDef {
  if (!filled) fill();
  const def = KINDS[e.kind];
  if (!def) throw new Error(`Unknown entity kind "${e.kind}" (known: ${Object.keys(KINDS).join(", ")})`);
  return def;
}

/** A test's own kind (id starting with `test-`); adding the same one again is a no-op. */
export function addTestKind<E extends Entity>(def: EntityKindDef<E>): EntityKindDef<E> {
  if (!def.id.startsWith("test-")) throw new Error(`Test entity kinds start with "test-" (got "${def.id}")`);
  fill();
  if (KINDS[def.id] !== def) add(def);
  return def;
}

/** Take a test's own kind out again (a kind of the game is never removed: the id must start with `test-`). */
export function removeTestKind(id: EntityKindId): void {
  if (!id.startsWith("test-")) throw new Error(`Only test entity kinds (ids starting with "test-") are removed, not "${id}"`);
  delete KINDS[id];
}
