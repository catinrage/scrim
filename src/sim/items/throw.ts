/**
 * A grenade in hand (PLAN §4 "Grenades"): a throw action. Fire pulls the pin
 * (`pin`, the action's `pin` seconds to arm); keep holding to aim — the
 * client draws `throwArc()` (sim/projectiles/projectile.ts) meanwhile — and let go to
 * throw (`throw`) at the aim point: one throw, whose strength is how far
 * away the aim point is (sim/projectiles/throw.ts). Alt does nothing with a
 * grenade in hand. A tap throws as soon as the pin is out. Switching away
 * (or dying) puts the pin back. The fuse starts at the throw. The next
 * grenade is in hand `redraw` seconds later; after the last of a kind the
 * next kind comes up, after the last grenade the previous weapon. Infinite
 * ammo (the sandbox default) never uses one up. What a grenade does once it
 * has left the hand is sim/projectiles/projectile.ts.
 *
 * The grenade in hand is a stack on the soldier's belt (the item instance
 * `use` is given: sim/items/inventory.ts); a throw uses one up, and the
 * inventory raises what comes next (`useUp`, sim/items/switching.ts) — for
 * the soldier using its own hands (`Wielder.soldier`; a mount throws
 * nothing).
 */
import * as smath from "../../core/smath";
import { PROJECTILES } from "../content";
import type { SimContext } from "../context";
import { PROJECTILE, spawnProjectile, type ProjectileEntity } from "../projectiles/projectile";
import { THROW, throwLaunch } from "../projectiles/throw";
import { throwHeight } from "../stance";
import type { Soldier } from "../state";
import type { ActionBehaviour } from "./behaviours";
import { carried, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { ThrowAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/**
 * Grenades: the pin on the button, aim while it is held, the throw when it is
 * let go. A throw is no shot (it returns false): the hands' spread and
 * recoil go on recovering meanwhile. Bots tap it (they never hold grenades).
 */
export const throwBehaviour: ActionBehaviour<ThrowAction> = {
  kind: "throw",
  onPress: false,
  use(ctx, w, item, _def, action, button) {
    stepGrenadeHand(ctx, w, item, button.held, action);
    return false;
  },
  botPress: () => "tap",
};

/** One tick of a grenade in hand (`item`, its stack): Fire (`held`) pulls the pin, hold to aim, let go to throw. */
export function stepGrenadeHand(ctx: SimContext, w: Wielder, item: ItemInstance | null, held: boolean, action: ThrowAction): void {
  const s = w.soldier;
  if (!s || !item) return;
  const h = w.hands;
  if (h.grenadeHold === 0) {
    if (h.drawTimer > 0 || h.actionTimer > 0 || !held || !carried(item, ctx.state.rules)) return;
    h.grenadeHold = 1;
    h.actionTimer = action.pin;
    ctx.emit("pin", { soldierId: w.id, kind: item.def, ...mountOf(w) });
    return;
  }
  if (held || h.actionTimer > 0) return;
  throwGrenade(ctx, w, s, item, action);
}

/**
 * The grenade in hand (one of `item`) leaves it, from the wielder's centre,
 * toward its aim point (sim/projectiles/throw.ts): the projectile its action
 * names, tumbling at up to its definition's `tumble` (a gentle throw slower).
 */
export function throwGrenade(ctx: SimContext, w: Wielder, s: Soldier, item: ItemInstance, action: ThrowAction): ProjectileEntity {
  // The grenade on the belt that is in hand, and what flies.
  const kind = item.def;
  const flies = PROJECTILES.get(action.projectile);
  // From the hand: lower crouched (sim/stance.ts), THROW.height standing.
  const b = throwLaunch(ctx.map, { x: w.x, y: w.y, aim: w.aim, aimDist: w.aimDist, z: throwHeight(s, THROW.height) }, flies);
  const spinRate = flies.tumble * (0.35 + (0.65 * smath.hypot3(b.vx, b.vy, b.vz)) / THROW.maxSpeed);
  const g = spawnProjectile(ctx, { def: flies.id, item: kind, owner: w.id, team: w.team, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spinRate });
  ctx.emit("throw", { soldierId: w.id, grenadeId: g.id, kind, lob: false, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz, ...mountOf(w) });
  // At most `maxOwned` of what it throws out at once (satchels waiting for a detonator): the oldest gives way.
  if (action.maxOwned !== undefined) replaceOldest(ctx, w.id, flies.id, action.maxOwned);
  w.hands.grenadeHold = 0;
  // One fewer on the belt (not with infinite ammo): the next of it is raised after `redraw`, or the belt moves on.
  useUp(ctx, s, item, action.redraw);
  w.hands.actionTimer = action.swing;
  return g;
}

/** More than `max` of projectile `def` thrown by `owner` out at once: the oldest are gone ("replaced"). */
function replaceOldest(ctx: SimContext, owner: number, def: string, max: number): void {
  const out = ctx.world.all(PROJECTILE).filter((p) => p.owner === owner && p.def === def);
  for (let i = 0; i < out.length - Math.max(1, max); i++) ctx.world.remove(out[i]!, "replaced");
}
