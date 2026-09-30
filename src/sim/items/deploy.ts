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
 * The spot (`place`): "floor" — on open floor where the cursor is, no farther
 * than `reach` (the item aims at the floor), with a clear line along the floor
 * to it and no prop on it; "ahead" — `reach` straight ahead, the same way;
 * "wall" — on the face of the wall in front, within `reach`, at WALL_Z. No
 * spot, nothing starts (or, the soldier having turned meanwhile, nothing is
 * placed and nothing used). A soldier keeps at most `maxOwned` of a kind out:
 * another takes the oldest's place (`entityEnd` "replaced").
 */
import type { SimContext } from "../context";
import { TILES_ONLY, traceLine } from "../hitscan";
import { tilesClear } from "../los";
import type { Soldier } from "../state";
import type { DeploySpot, EntityKindDef } from "../world/entity";
import { entityKinds } from "../world/kinds";
import type { ActionBehaviour } from "./behaviours";
import { startChannel } from "./channel";
import { stocked, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { DeployAction, ItemDef } from "./types";
import { crewOf, takeSeat } from "../seats/seats";
import type { CrewedEntity } from "../seats/types";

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
    if (!deploySpot(ctx, s, action)) return false;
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

/** Place one of `item` where its action says, if there is a spot still: the oldest gives way past `maxOwned`. */
function place(ctx: SimContext, s: Soldier, item: ItemInstance, def: ItemDef, action: DeployAction): void {
  const at = deploySpot(ctx, s, action);
  if (!at) return;
  const kind = kindFor(action);
  const out = ctx.world.all(kind).filter((e) => e.owner === s.id);
  for (let i = 0; i <= out.length - Math.max(1, action.maxOwned); i++) ctx.world.remove(out[i]!, "replaced");
  const e = kind.deploy(ctx, s, action.def, at);
  ctx.emit("deploy", { soldierId: s.id, item: def.id, entityId: e.id, kind: e.kind, x: e.x, y: e.y, z: e.z, angle: e.angle });
  useUp(ctx, s, item, def.drawTime);
  // It seats its owner at once (the drone: its pilot kneels over the controller where it stands, sim/drone/).
  if (action.pilot && crewOf(e)) takeSeat(ctx, s, e as CrewedEntity, 0);
}

/** Where `s` would place what `action` deploys now (null: nowhere it may go). */
export function deploySpot(ctx: SimContext, s: Soldier, action: DeployAction): DeploySpot | null {
  const map = ctx.map;
  const dx = Math.cos(s.aim);
  const dy = Math.sin(s.aim);
  if (action.place === "wall") {
    const hit = traceLine(map, s.x, s.y, WALL_Z, dx, dy, 0, action.reach, TILES_ONLY);
    if (!hit || hit.nz !== 0) return null;
    return { x: hit.x + hit.nx * OFF_WALL, y: hit.y + hit.ny * OFF_WALL, z: WALL_Z, angle: Math.atan2(hit.ny, hit.nx) };
  }
  const d = action.place === "ahead" ? action.reach : Math.min(action.reach, Math.max(0, s.aimDist));
  const x = s.x + dx * d;
  const y = s.y + dy * d;
  const tx = Math.floor(x);
  const ty = Math.floor(y);
  if (!map.inBounds(tx, ty) || map.isSolid(tx, ty) || !tilesClear(map, s.x, s.y, x, y)) return null;
  // What flies off it needs the open sky over it (the drone).
  if (action.sky && map.isCovered(tx, ty)) return null;
  for (const o of map.obstacles) if (Math.hypot(x - o.x, y - o.y) < o.r) return null;
  return { x, y, z: 0, angle: s.aim };
}
