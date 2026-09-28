/**
 * Grenades in hand and in the world (PLAN §4 "Grenades").
 *
 * In hand (`stepGrenadeHand`, called by stepWeapons with slot 4 up): Fire
 * pulls the pin (`pin`, PIN_TIME to arm); keep holding to aim — the client
 * draws `throwArc()` meanwhile — and let go to throw (`throw`) at the aim
 * point: one throw, whose strength is how far away the aim point is
 * (sim/grenade-throw.ts). Alt does nothing with a grenade in hand. A tap
 * throws as soon as the pin is out. Switching away (or dying) puts the pin
 * back. The fuse starts at the throw.
 * The next grenade is in hand REDRAW_TIME later; after the last of a kind the
 * next kind comes up, after the last grenade the previous weapon. Infinite
 * ammo (the sandbox default) never uses one up.
 *
 * In the world (`stepGrenades`, once per tick after the soldiers): flash
 * blindness fades, every grenade flies its physics (`bounce` for each
 * audible contact, `rest` when it stops) — off the walls, the props, and the
 * soldiers and standing dummies where they now stand — fuses burn, and HE,
 * flashbangs and smoke go off (sim/blast.ts); smoke clouds age and end.
 */
import { BUTTON, hasButton, type Command } from "./command";
import type { SimContext } from "./context";
import { decayBlind, explodeHe, popFlash, popSmoke, stepSmokes } from "./blast";
import { GRENADE, isAudible, predictArc, stepGrenadeBody, type ArcPrediction, type Contact, type PhysicsMap } from "./grenade-physics";
import { bodyPost, type Post } from "./grenade-posts";
import { fuseTicks, THROW, throwLaunch, type Thrower } from "./grenade-throw";
import { bestSlot, ownsSlot } from "./loadout";
import type { Grenade, SimRules, SimState, Soldier } from "./state";
import { equip, nextGrenade } from "./switching";
import { TICK_DT, type GrenadeKind, type Slot } from "./types";

// The arc the client draws while a grenade is held (ARCHITECTURE: grenades.ts exports predictArc and throwArc).
export { predictArc, type ArcPrediction } from "./grenade-physics";
export { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";

/** Seconds from the throw until it goes off (smoke: until it starts at the latest). */
export const FUSE: Readonly<Record<GrenadeKind, number>> = { he: 1.6, flash: 1.4, smoke: 1.5 };
/** Seconds to pull the pin before a grenade can leave the hand. */
export const PIN_TIME = 0.2;
/** Seconds of the throwing swing (`actionTimer`, for the rig). */
export const THROW_TIME = 0.35;
/** Seconds until the next grenade of the same kind is in hand. */
export const REDRAW_TIME = 0.6;
/** Tumble rate in the air (rad/s) of the strongest throw; a gentle one tumbles slower. */
const THROW_SPIN = 16;
const TAU = Math.PI * 2;

const carries = (s: Soldier, kind: GrenadeKind, rules: SimRules): boolean => rules.infiniteAmmo || s.grenades[kind] > 0;

/**
 * The path the grenade of `kind` would fly, thrown now by `t` at its aim point
 * (throw, bounces, and where it rests or goes off): exactly the throw, props
 * included (soldiers, who move, are not). What the client draws while one is held.
 */
export function throwArc(map: PhysicsMap, t: Thrower, kind: GrenadeKind): ArcPrediction {
  return predictArc(map, throwLaunch(map, t, FUSE[kind]), fuseTicks(FUSE[kind]) * TICK_DT);
}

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

/** One tick of everything thrown: blindness fades, grenades fly and go off, clouds age. */
export function stepGrenades(ctx: SimContext): void {
  const st = ctx.state;
  for (const s of st.soldiers) decayBlind(s);
  const contacts: Contact[] = [];
  const bodies = st.grenades.some((g) => !g.resting) ? bodiesInTheWay(st) : [];
  for (let i = 0; i < st.grenades.length; ) {
    const g = st.grenades[i]!;
    g.fuse = Math.max(0, g.fuse - TICK_DT);
    if (!g.resting) fly(ctx, g, contacts, bodies);
    if (!goesOff(g)) {
      i++;
      continue;
    }
    st.grenades.splice(i, 1);
    if (g.kind === "he") explodeHe(ctx, g);
    else if (g.kind === "flash") popFlash(ctx, g);
    else popSmoke(ctx, g);
  }
  stepSmokes(ctx);
}

/** Living soldiers and standing dummies, where they stand after this tick's moves: grenades bounce off them. */
function bodiesInTheWay(st: SimState): Post[] {
  const out: Post[] = [];
  for (const s of st.soldiers) if (s.alive) out.push(bodyPost(s.x, s.y, s.radius, "flesh"));
  for (const d of st.dummies) if (d.resetTimer <= 0) out.push(bodyPost(d.x, d.y, d.radius, "cloth"));
  return out;
}

/** HE and flashbangs on their fuse; smoke once it rests, or when its fuse runs out. */
const goesOff = (g: Grenade): boolean => g.fuse <= 0 || (g.kind === "smoke" && g.resting);

function fly(ctx: SimContext, g: Grenade, contacts: Contact[], bodies: readonly Post[]): void {
  contacts.length = 0;
  stepGrenadeBody(ctx.map, g, TICK_DT, contacts, bodies);
  for (const c of contacts) {
    if (!isAudible(c)) continue;
    g.bounces++;
    ctx.emit("bounce", { grenadeId: g.id, kind: g.kind, x: c.x, y: c.y, z: c.z, nx: c.nx, ny: c.ny, nz: c.nz, surface: c.surface, speed: c.speed });
  }
  // Tumbling in the air; rolling on the ground spins it by its speed.
  if (g.resting) g.spinRate = 0;
  else if (g.vz === 0) g.spinRate = Math.hypot(g.vx, g.vy) / GRENADE.radius;
  g.spin = (g.spin + g.spinRate * TICK_DT) % TAU;
  if (g.resting) ctx.emit("rest", { grenadeId: g.id, kind: g.kind, x: g.x, y: g.y, z: g.z });
}
