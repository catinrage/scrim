/**
 * A grenade in hand (PLAN §4 "Grenades"): a throw action. Fire pulls the pin
 * (`pin`, the action's `pin` seconds to arm); keep holding to aim — the
 * client draws `throwArc()` (sim/grenades.ts) meanwhile — and let go to
 * throw (`throw`) at the aim point: one throw, whose strength is how far
 * away the aim point is (sim/grenade-throw.ts). Alt does nothing with a
 * grenade in hand. A tap throws as soon as the pin is out. Switching away
 * (or dying) puts the pin back. The fuse starts at the throw. The next
 * grenade is in hand `redraw` seconds later; after the last of a kind the
 * next kind comes up, after the last grenade the previous weapon. Infinite
 * ammo (the sandbox default) never uses one up. What a grenade does once it
 * has left the hand is sim/grenades.ts.
 *
 * A throw draws on a soldier's belt (`Wielder.soldier`): the grenades
 * carried, and the switch when they run out (P3b: the inventory's).
 */
import type { SimContext } from "../context";
import { THROW, throwLaunch } from "../grenade-throw";
import { throwHeight } from "../stance";
import { FUSE, spawnGrenade, type ProjectileEntity } from "../grenades";
import { bestSlot, ownsSlot } from "../loadout";
import type { SimRules, Soldier } from "../state";
import { equip, nextGrenade } from "../switching";
import type { GrenadeKind, Slot } from "../types";
import type { ActionBehaviour } from "./behaviours";
import { grenadeKind } from "./legacy";
import type { ThrowAction } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** Tumble rate in the air (rad/s) of the strongest throw; a gentle one tumbles slower. */
const THROW_SPIN = 16;

/**
 * Grenades: the pin on the button, aim while it is held, the throw when it is
 * let go. A throw is no shot (it returns false): the hands' spread and
 * recoil go on recovering meanwhile. Bots tap it (they never hold grenades).
 */
export const throwBehaviour: ActionBehaviour<ThrowAction> = {
  kind: "throw",
  onPress: false,
  use(ctx, w, _item, _def, action, button) {
    stepGrenadeHand(ctx, w, button.held, action);
    return false;
  },
  botPress: () => "tap",
};

const carries = (s: Soldier, kind: GrenadeKind, rules: SimRules): boolean => rules.infiniteAmmo || s.grenades[kind] > 0;

/** One tick of a grenade in hand: Fire (`held`) pulls the pin, hold to aim, let go to throw. */
export function stepGrenadeHand(ctx: SimContext, w: Wielder, held: boolean, action: ThrowAction): void {
  const s = w.soldier;
  if (!s) return;
  const h = w.hands;
  if (h.grenadeHold === 0) {
    if (h.drawTimer > 0 || h.actionTimer > 0 || !held || !carries(s, s.grenadeKind, ctx.state.rules)) return;
    h.grenadeHold = 1;
    h.actionTimer = action.pin;
    ctx.emit("pin", { soldierId: w.id, kind: s.grenadeKind, ...mountOf(w) });
    return;
  }
  if (held || h.actionTimer > 0) return;
  throwGrenade(ctx, w, s, action);
}

/** The grenade in hand leaves it, from the wielder's centre, toward its aim point (sim/grenade-throw.ts). */
export function throwGrenade(ctx: SimContext, w: Wielder, s: Soldier, action: ThrowAction): ProjectileEntity {
  // The grenade on the belt that is in hand, and what flies.
  const kind = s.grenadeKind;
  const flies = grenadeKind(action.projectile);
  // From the hand: lower crouched (sim/stance.ts), THROW.height standing.
  const b = throwLaunch(ctx.map, { x: w.x, y: w.y, aim: w.aim, aimDist: w.aimDist, z: throwHeight(s, THROW.height) }, FUSE[flies]);
  const spinRate = THROW_SPIN * (0.35 + (0.65 * Math.hypot(b.vx, b.vy, b.vz)) / THROW.maxSpeed);
  const g = spawnGrenade(ctx, { kind: flies, owner: w.id, team: w.team, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, fuse: FUSE[flies], spinRate });
  ctx.emit("throw", { soldierId: w.id, grenadeId: g.id, kind, lob: false, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz, ...mountOf(w) });
  w.hands.grenadeHold = 0;
  spend(ctx, s, kind, action.redraw);
  w.hands.actionTimer = action.swing;
  return g;
}

/**
 * One grenade of `kind` is gone from the belt (not with infinite ammo): the
 * next of the kind is raised `redraw` seconds later, or — the last thrown —
 * the next kind comes up, or the weapon held before.
 */
function spend(ctx: SimContext, s: Soldier, kind: GrenadeKind, redraw: number): void {
  const rules = ctx.state.rules;
  if (!rules.infiniteAmmo) s.grenades[kind] = Math.max(0, s.grenades[kind] - 1);
  if (carries(s, kind, rules)) {
    s.drawTimer = redraw;
    return;
  }
  const next = nextGrenade(s, rules);
  if (next) {
    s.grenadeKind = next;
    equip(ctx, s, 3, kind);
  } else {
    equip(ctx, s, fallbackSlot(s, rules), kind);
  }
}

/** What to hold once the grenades run out: the weapon held before, else the best one carried. */
function fallbackSlot(s: Soldier, rules: SimRules): Slot {
  return s.lastSlot !== 3 && ownsSlot(s, s.lastSlot, rules) ? s.lastSlot : bestSlot(s);
}
