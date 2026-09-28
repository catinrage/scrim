/**
 * A grenade in hand (PLAN §4 "Grenades"): `stepGrenadeHand`, called by
 * stepWeapons with slot 4 up. Fire pulls the pin (`pin`, PIN_TIME to arm);
 * keep holding to aim — the client draws `throwArc()` (sim/grenades.ts)
 * meanwhile — and let go to throw (`throw`) at the aim point: one throw,
 * whose strength is how far away the aim point is (sim/grenade-throw.ts).
 * Alt does nothing with a grenade in hand. A tap throws as soon as the pin is
 * out. Switching away (or dying) puts the pin back. The fuse starts at the
 * throw. The next grenade is in hand REDRAW_TIME later; after the last of a
 * kind the next kind comes up, after the last grenade the previous weapon.
 * Infinite ammo (the sandbox default) never uses one up. What a grenade does
 * once it has left the hand is sim/grenades.ts.
 */
import { BUTTON, hasButton, type Command } from "../command";
import type { SimContext } from "../context";
import { THROW, throwLaunch } from "../grenade-throw";
import { FUSE } from "../grenades";
import { bestSlot, ownsSlot } from "../loadout";
import type { Grenade, SimRules, Soldier } from "../state";
import { equip, nextGrenade } from "../switching";
import type { GrenadeKind, Slot } from "../types";

/** Seconds to pull the pin before a grenade can leave the hand. */
export const PIN_TIME = 0.2;
/** Seconds of the throwing swing (`actionTimer`, for the rig). */
export const THROW_TIME = 0.35;
/** Seconds until the next grenade of the same kind is in hand. */
export const REDRAW_TIME = 0.6;
/** Tumble rate in the air (rad/s) of the strongest throw; a gentle one tumbles slower. */
const THROW_SPIN = 16;

const carries = (s: Soldier, kind: GrenadeKind, rules: SimRules): boolean => rules.infiniteAmmo || s.grenades[kind] > 0;

/** One tick of a grenade in hand: Fire pulls the pin, hold to aim, let go to throw. Alt does nothing here. */
export function stepGrenadeHand(ctx: SimContext, s: Soldier, cmd: Command): void {
  const fire = hasButton(cmd.buttons, BUTTON.Fire);
  if (s.grenadeHold === 0) {
    if (s.drawTimer > 0 || s.actionTimer > 0 || !fire || !carries(s, s.grenadeKind, ctx.state.rules)) return;
    s.grenadeHold = 1;
    s.actionTimer = PIN_TIME;
    ctx.emit("pin", { soldierId: s.id, kind: s.grenadeKind });
    return;
  }
  if (fire || s.actionTimer > 0) return;
  throwGrenade(ctx, s);
}

/** The grenade in hand leaves it, from the soldier's centre, toward its aim point (sim/grenade-throw.ts). */
export function throwGrenade(ctx: SimContext, s: Soldier): Grenade {
  const st = ctx.state;
  const rules = st.rules;
  const kind = s.grenadeKind;
  const b = throwLaunch(ctx.map, s, FUSE[kind]);
  const g: Grenade = {
    id: st.nextId++,
    kind,
    ownerId: s.id,
    team: s.team,
    x: b.x,
    y: b.y,
    z: b.z,
    vx: b.vx,
    vy: b.vy,
    vz: b.vz,
    fuse: FUSE[kind],
    spin: 0,
    spinRate: THROW_SPIN * (0.35 + (0.65 * Math.hypot(b.vx, b.vy, b.vz)) / THROW.maxSpeed),
    resting: false,
    bounces: 0,
  };
  st.grenades.push(g);
  ctx.emit("throw", { soldierId: s.id, grenadeId: g.id, kind, lob: false, x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz });
  s.grenadeHold = 0;
  if (!rules.infiniteAmmo) s.grenades[kind] = Math.max(0, s.grenades[kind] - 1);
  if (carries(s, kind, rules)) {
    s.drawTimer = REDRAW_TIME;
  } else {
    const next = nextGrenade(s, rules);
    if (next) {
      s.grenadeKind = next;
      equip(ctx, s, 3, kind);
    } else {
      equip(ctx, s, fallbackSlot(s, rules), kind);
    }
  }
  s.actionTimer = THROW_TIME;
  return g;
}

/** What to hold once the grenades run out: the weapon held before, else the best one carried. */
function fallbackSlot(s: Soldier, rules: SimRules): Slot {
  return s.lastSlot !== 3 && ownsSlot(s, s.lastSlot, rules) ? s.lastSlot : bestSlot(s);
}
