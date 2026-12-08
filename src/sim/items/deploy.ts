/**
 * Deployables (the `deploy` behaviour: mines, tripwires, a placed charge, an
 * ammo box; later the drone). Fire pressed with one up in hand, where there
 * is a spot for it, starts a channel of the action's `time`
 * (sim/items/channel.ts) that needs Fire held all along; when it runs its
 * time — the spot still good — the entity kind the action names makes its
 * entity there (`EntityKindDef.deploy`, with the action's `def`), owned by
 * the soldier and its team (`deploy` follows its `entity` event), and one of
 * the stack is used up (`useUp`).
 *
 * The spot (`place`): "floor" — at the soldier's feet, `reach` ahead along
 * its facing (a mine, an ammo box: the user's playtest, "planted under the
 * player, a little forward"), pulled back toward it while that spot is
 * blocked (a wall, a prop, no clear floor line to it); "ahead" — exactly
 * `reach` straight ahead; "wall" — on the face of the wall in front, within
 * `reach`, at WALL_Z; what flies off it (the drone: `sky`) only under the
 * open sky. A press where it cannot go starts nothing, and `deployRefused`
 * says exactly why (`deployBlocked`, the HUD's hint too): "roof" (the drone
 * under a roof), "no-room" (no clear floor ahead: a wall, a prop, the map's
 * edge), "no-wall" (none in reach), or its kind's own refusal
 * (`EntityKindDef.refuse`: "too-close", a mine within another's spacing). The
 * soldier having turned meanwhile, nothing is placed and nothing used at the
 * channel's end. With a `maxOwned`, a soldier keeps at
 * most that many of a kind out (the drone, the ammo box): another takes the
 * oldest's place (`entityEnd` "replaced"); mines have none.
 */
import * as smath from "../../core/smath";
import type { SimContext, SimRead } from "../context";
import { TILES_ONLY, traceLine } from "../hitscan";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import type { DeploySpot, EntityKindDef } from "../world/entity";
import { entityKinds } from "../world/kind-registry";
import type { ActionBehaviour } from "./behaviour-registry";
import { startChannel } from "./channel";
import { stocked, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { DeployAction, ItemDef } from "./types";
import { crewOf, takeSeat } from "../seats/seats";
import type { CrewedEntity } from "../seats/types";
import type { KnownSoldier } from "../known";

/** Height (m) a thing placed on a wall goes at: a tripwire's box, low on the face. */
export const WALL_Z = 0.3;
/** How far off a wall's face it sits (m). */
const OFF_WALL = 0.02;

/** An item's deploy action, if Fire or Alt is one. */
const deployOf = (def: ItemDef): DeployAction | null =>
  def.fire?.kind === "deploy" ? def.fire : def.alt?.kind === "deploy" ? def.alt : null;

/** Deployables: a press, where there is a spot, starts the channel (its button held all along), or places one at once. */
export const deployBehaviour: ActionBehaviour<DeployAction> = {
  kind: "deploy",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    const s = w.soldier;
    if (!s || !item || !button.pressed || w.hands.drawTimer > 0 || !stocked(item, ctx.state.rules)) return false;
    // Nowhere it may go (or its kind refuses the spot: a mine too close to another): nothing starts, and the soldier
    // is told exactly why.
    const why = deployBlocked(ctx, s, action);
    if (why !== null) {
      const at = spotAhead(ctx, s, action);
      ctx.emit("deployRefused", { soldierId: s.id, item: def.id, reason: why, x: at?.x ?? s.x, y: at?.y ?? s.y });
      return false;
    }
    if (action.time > 0) startChannel(ctx, s, "deploy", item, action.time, button.bit, action.breaks);
    else place(ctx, s, item, def, action);
    return false;
  },
  botPress: () => "tap",
  finish(ctx, s, item, def) {
    const action = deployOf(def);
    if (action) place(ctx, s, item, def, action);
  },
};

/** The kind an action places: one that has a factory for it (content naming another is a bug). */
function kindFor(action: DeployAction): EntityKindDef & Required<Pick<EntityKindDef, "deploy">> {
  const kind = entityKinds()[action.entity];
  if (!kind?.deploy) throw new Error(`Entity kind "${action.entity}" does not deploy (a deploy action names a kind with a factory)`);
  return kind as EntityKindDef & Required<Pick<EntityKindDef, "deploy">>;
}

/** Place one of `item` where its action says, if there is a spot still: the oldest gives way past `maxOwned`, if any. */
function place(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: DeployAction): void {
  const at = deploySpot(ctx, s, action);
  if (!at || deployRefusal(ctx, s, action, at) !== null) return;
  const kind = kindFor(action);
  if (action.maxOwned !== undefined) {
    const out = ctx.world.all(kind).filter((e) => e.owner === s.id);
    for (let i = 0; i <= out.length - Math.max(1, action.maxOwned); i++) ctx.world.remove(out[i]!, "replaced");
  }
  const e = kind.deploy(ctx, s, action.def, at);
  ctx.emit("deploy", { soldierId: s.id, item: def.id, entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, angle: e.angle });
  useUp(ctx, s, item, def.drawTime);
  // It seats its owner at once (the drone: its pilot kneels over the controller where it stands, sim/drone/).
  if (action.pilot && crewOf(e)) takeSeat(ctx, s, e as CrewedEntity, 0);
}

/** Where `s` would place what `action` deploys now (null: nowhere it may go — `deployBlocked` says why). */
export function deploySpot(ctx: SimRead, s: Readonly<KnownSoldier>, action: DeployAction): DeploySpot | null {
  const at = spotAhead(ctx, s, action);
  return at && !roofed(ctx, action, at) ? at : null;
}

/**
 * Why `s` cannot place what `action` deploys now, or null: it can (at `deploySpot`). "no-wall": no wall in reach (a
 * tripwire); "no-room": no clear floor for it (a wall, a prop, the map's edge in the way); "roof": what flies off it
 * (the drone) is under a roof; else its kind's own refusal of the spot ("too-close": a mine within another's spacing).
 */
export function deployBlocked(ctx: SimRead, s: Readonly<KnownSoldier>, action: DeployAction): string | null {
  const at = spotAhead(ctx, s, action);
  if (!at) return action.place === "wall" ? "no-wall" : "no-room";
  if (roofed(ctx, action, at)) return "roof";
  return deployRefusal(ctx, s, action, at);
}

/** The spot its place gives, the open sky aside (null: none — no wall in reach, no clear floor). */
function spotAhead(ctx: SimRead, s: Readonly<KnownSoldier>, action: DeployAction): DeploySpot | null {
  const map = ctx.map;
  const dx = smath.cos(s.aim);
  const dy = smath.sin(s.aim);
  if (action.place === "wall") {
    const hit = traceLine(map, s.x, s.y, WALL_Z, dx, dy, 0, action.reach, TILES_ONLY);
    if (!hit || hit.nz !== 0) return null;
    return { x: hit.x + hit.nx * OFF_WALL, y: hit.y + hit.ny * OFF_WALL, z: WALL_Z, angle: smath.atan2(hit.ny, hit.nx) };
  }
  if (action.place === "ahead") return floorAt(ctx, s, dx, dy, action.reach);
  // At its feet, `reach` ahead along its facing; pulled back toward it while that spot is blocked.
  for (let d = action.reach; d > -1e-9; d -= PULL_STEP) {
    const at = floorAt(ctx, s, dx, dy, Math.max(0, d));
    if (at) return at;
  }
  return null;
}

/** What flies off it (the drone: `sky`) would be under a roof there. */
const roofed = (ctx: SimRead, action: DeployAction, at: DeploySpot): boolean => action.sky === true && ctx.map.isCovered(Math.floor(at.x), Math.floor(at.y));

/** How far a blocked floor spot is pulled back toward the soldier at a time (m). */
const PULL_STEP = 0.05;

/** The floor `d` m from `s` along (dx, dy), if something may go there: open floor, a clear line along it, no prop on it. */
function floorAt(ctx: SimRead, s: Readonly<KnownSoldier>, dx: number, dy: number, d: number): DeploySpot | null {
  const map = ctx.map;
  const x = s.x + dx * d;
  const y = s.y + dy * d;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!map.inBounds(tx, ty) || map.isSolid(tx, ty) || !tilesClear(map, s.x, s.y, x, y)) return null;
  for (const o of map.obstacles) if (smath.hypot(x - o.x, y - o.y) < o.r) return null;
  return { x, y, z: 0, angle: s.aim };
}

/** Why the kind `action` places refuses spot `at` for `s` (its `refuse`: "too-close" for a mine by another), or null. */
export function deployRefusal(ctx: SimRead, s: Readonly<KnownSoldier>, action: DeployAction, at: DeploySpot): string | null {
  return kindFor(action).refuse?.(ctx, s, action.def, at) ?? null;
}
