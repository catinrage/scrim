import { ammoChange } from "../hooks/control-values";
/**
 * A grenade in hand (PLAN §4 "Grenades"): a throw action. Fire pulls the pin
 * (`pin`, the action's `pin` seconds to arm); keep holding to aim — the
 * client draws `throwArc()` (sim/projectiles/projectile.ts) meanwhile — and let go to
 * throw (`throw`) at the aim point: one throw, whose strength is how far
 * away the aim point is (sim/projectiles/throw.ts). Alt does nothing with a
 * grenade in hand. A tap throws as soon as the pin is out. Switching away
 * puts the pin back; dying with it out lets the grenade go live where the
 * body falls (`letGoOnDeath`). The fuse starts at the throw. The next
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
 *
 * A **bound** throw (`ThrowAction.bound`: a rift dagger) throws the item
 * itself: nothing is used up, and it is out of the hand (`boundOut`) until
 * what it threw is gone from the world. While that waits for a detonator, a
 * press of the throw's button sets it off (`setOffBound`: what the Gadget
 * does too, sim/items/gadget.ts) instead of pulling another pin.
 */
import * as smath from "../../core/smath";
import { ITEMS, PROJECTILES } from "../content";
import { isPrediction, type SimContext, type SimRead } from "../context";
import { PROJECTILE, trySpawnProjectile as spawnProjectile, type ProjectileEntity } from "../projectiles/projectile";
import { findStickContact } from "../projectiles/sticky";
import { THROW, throwLaunch } from "../projectiles/throw";
import { throwHeight } from "../stance";
import type { Soldier } from "../state";
import type { ActionBehaviour } from "./behaviour-registry";
import { held, stocked, type ItemInstance } from "./inventory";
import { useUp } from "./switching";
import type { ItemDef, ThrowAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/**
 * Grenades: the pin on the button, aim while it is held, the throw when it is
 * let go. A throw is no shot (it returns false): the hands' spread and
 * recoil go on recovering meanwhile. Bots tap it (they never hold grenades).
 */
export const throwBehaviour: ActionBehaviour<ThrowAction> = {
  kind: "throw",
  onPress: false,
  use(ctx, w, item, def, action, button) {
    // Bound to what it threw, which is still out there: a press sets that off; no other pin meanwhile.
    if (action.bound && boundOut(ctx, w.id, action)) {
      if (button.pressed) setOffBound(ctx, w.id, def, action);
      return false;
    }
    stepGrenadeHand(ctx, w, item, button.held, action, button.pressed);
    return false;
  },
  botPress: () => "tap",
};

/** The item's bound throw (Fire's or Alt's), if it has one. */
export const boundThrow = (def: ItemDef): ThrowAction | null =>
  def.fire?.kind === "throw" && def.fire.bound ? def.fire : def.alt?.kind === "throw" && def.alt.bound ? def.alt : null;

/** Is what `owner`'s bound throw `action` threw still out there (in flight, or lying where it came down)? */
export function boundOut(ctx: Pick<SimRead, "world">, owner: number, action: ThrowAction): boolean {
  for (const p of ctx.world.all(PROJECTILE)) if (p.owner === owner && p.def === action.projectile) return true;
  return false;
}

/**
 * Set off what `owner`'s bound throw `action` (item `def`'s) threw, oldest first — each as its detonator would
 * (`detonate` says how many were asked; one that cannot go off where it lies stays). False: none waits for it.
 */
export function setOffBound(ctx: SimContext, owner: number, def: ItemDef, action: ThrowAction): boolean {
  const out = ctx.world.all(PROJECTILE).filter((p) => p.owner === owner && p.def === action.projectile && PROJECTILE.detonable?.(p) !== false);
  if (out.length === 0) return false;
  ctx.emit("detonate", { soldierId: owner, item: def.id, kind: PROJECTILE.id, count: out.length });
  for (const p of out) if (!p.dead) PROJECTILE.detonate?.(ctx, p, owner);
  return true;
}

/** One tick of a grenade in hand (`item`, its stack): Fire (`held`) pulls the pin, hold to aim, let go to throw; or sticks directly when really close to a wall/car/object. */
export function stepGrenadeHand(ctx: SimContext, w: Wielder, item: ItemInstance | null, held: boolean, action: ThrowAction, pressed = false): void {
  const s = w.soldier;
  if (!s || !item) return;
  const h = w.hands;
  if (h.grenadeHold === 0) {
    if (h.drawTimer > 0 || h.actionTimer > 0 || !held || !stocked(item, ctx.state.rules)) return;
    if (action.stick !== undefined && PROJECTILE.stick) {
      if (pressed) {
        const placed = PROJECTILE.stick(ctx, s, action.projectile, item.def, action.stick);
        if (placed) {
          ctx.emit("deploy", { soldierId: w.id, item: item.def, entityId: placed.entityId, kind: PROJECTILE.id, x: placed.x, y: placed.y, z: placed.z, angle: placed.angle });
          if (!isPrediction(ctx)) {
            if (action.maxOwned !== undefined) replaceOldest(ctx, w.id, action.projectile, action.maxOwned);
            if (!action.bound) useUp(ctx, s, item, action.redraw);
          }
          h.actionTimer = action.swing;
          return;
        }
      } else if (findStickContact(ctx, s, action.stick)) {
        // Still holding Fire right against a surface after sticking: wait for a fresh click instead of throwing into the wall.
        return;
      }
    }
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
export function throwGrenade(ctx: SimContext, w: Wielder, s: Soldier, item: ItemInstance, action: ThrowAction): ProjectileEntity | null {
  // The grenade on the belt that is in hand, and what flies.
  const kind = item.def;
  const flies = PROJECTILES.get(action.projectile);
  // From the hand: lower crouched (sim/stance.ts), THROW.height standing.
  const b = throwLaunch(ctx.map, { x: w.x, y: w.y, aim: w.aim, aimDist: w.aimDist, z: throwHeight(s, THROW.height) }, flies);
  const spinRate = flies.tumble * (0.35 + (0.65 * smath.hypot3(b.vx, b.vy, b.vz)) / THROW.maxSpeed);
  const g = spawnProjectile(ctx, { def: flies.id, item: kind, owner: w.id, team: w.team, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, spinRate });
  if (!g) { w.hands.grenadeHold = 0; return null; }
  ctx.emit("throw", { soldierId: w.id, grenadeId: g.id, kind, lob: false, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz, ...mountOf(w) });
  // At most `maxOwned` of what it throws out at once (satchels waiting for a detonator): the oldest gives way.
  if (action.maxOwned !== undefined) replaceOldest(ctx, w.id, flies.id, action.maxOwned);
  w.hands.grenadeHold = 0;
  // One fewer on the belt (not with infinite ammo): the next of it is raised after `redraw`, or the belt moves on.
  // (A bound throw uses nothing up: the item itself is out there, and back once that is gone.)
  if (!action.bound) useUp(ctx, s, item, action.redraw);
  w.hands.actionTimer = action.swing;
  return g;
}

/** The throw of item `def` (Fire's or Alt's), if it has one. */
const throwOf = (def: ItemDef): ThrowAction | null => (def.fire?.kind === "throw" ? def.fire : def.alt?.kind === "throw" ? def.alt : null);

/**
 * Soldier `s` dies (sim/death.ts) — winding a throw, the pin out (`grenadeHold`): what was in his hand goes live
 * where he falls, as if thrown that moment with no force behind it (the owner, 2026-10-06: "like in real life"). It
 * drops from his hand, its fuse running from now (a fuse starts at the throw: nothing is cooked), and does what its
 * own definition says — a frag bursts, a flash flashes, a bottle breaks on the floor. It is his, as a thrown one is:
 * what it kills is his kill, by it. One fewer on the belt (a bound throw uses nothing up, as its throw does not);
 * nobody threw it (no `throw`). Merely held, nothing is let go: null.
 */
export function letGoOnDeath(ctx: SimContext, s: Soldier): ProjectileEntity | null {
  if (s.grenadeHold === 0) return null;
  const item = held(s);
  const action = item ? throwOf(ITEMS.get(item.def)) : null;
  if (!item || !action || !stocked(item, ctx.state.rules)) return null;
  const flies = PROJECTILES.get(action.projectile);
  const g = spawnProjectile(ctx, { def: flies.id, item: item.def, owner: s.id, team: s.team, x: s.x, y: s.y, z: throwHeight(s, THROW.height), vx: 0, vy: 0, vz: 0 });
  if (!g) return null;
  if (action.maxOwned !== undefined) replaceOldest(ctx, s.id, flies.id, action.maxOwned);
  if (!action.bound && !ctx.state.rules.infiniteAmmo) ammoChange(ctx, s.id, item, { count: Math.max(0, item.count - 1) }, "use");
  return g;
}

/** More than `max` of projectile `def` thrown by `owner` out at once: the oldest are gone ("replaced"). */
function replaceOldest(ctx: SimContext, owner: number, def: string, max: number): void {
  const out = ctx.world.all(PROJECTILE).filter((p) => p.owner === owner && p.def === def);
  for (let i = 0; i < out.length - Math.max(1, max); i++) ctx.world.remove(out[i]!, "replaced");
}
