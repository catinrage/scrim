/**
 * Grenades in the world (PLAN §4 "Grenades"), once they have left the hand
 * (sim/items/throw.ts: pin, hold, throw). `stepGrenades`, once per tick
 * after the soldiers: flash blindness fades, every grenade flies its physics
 * (`bounce` for each audible contact, `rest` when it stops) — off the walls,
 * the props, and the soldiers and standing dummies where they now stand —
 * fuses burn (FUSE, by kind), and HE, flashbangs and smoke go off
 * (sim/blast.ts); smoke clouds age and end. `throwArc` is the path a held
 * grenade would fly: what the client draws.
 */
import type { SimContext } from "./context";
import { decayBlind, explodeHe, popFlash, popSmoke, stepSmokes } from "./blast";
import { GRENADE, isAudible, predictArc, stepGrenadeBody, type ArcPrediction, type Contact, type PhysicsMap } from "./grenade-physics";
import { bodyPost, type Post } from "./grenade-posts";
import { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
import type { Grenade, SimState } from "./state";
import { TICK_DT, type GrenadeKind } from "./types";

// The arc the client draws while a grenade is held (ARCHITECTURE: grenades.ts exports predictArc and throwArc).
export { predictArc, type ArcPrediction } from "./grenade-physics";
export { fuseTicks, throwLaunch, type Thrower } from "./grenade-throw";
// The throw's timings are the grenades' throw actions (content/items-legacy.ts); the rig (client/rig/actions.ts) and the tests read them here.
export { PIN_TIME, REDRAW_TIME, THROW_TIME } from "./content/items-legacy";

/** Seconds from the throw until it goes off (smoke: until it starts at the latest). */
export const FUSE: Readonly<Record<GrenadeKind, number>> = { he: 1.6, flash: 1.4, smoke: 1.5 };
const TAU = Math.PI * 2;

/**
 * The path the grenade of `kind` would fly, thrown now by `t` at its aim point
 * (throw, bounces, and where it rests or goes off): exactly the throw, props
 * included (soldiers, who move, are not). What the client draws while one is held.
 */
export function throwArc(map: PhysicsMap, t: Thrower, kind: GrenadeKind): ArcPrediction {
  return predictArc(map, throwLaunch(map, t, FUSE[kind]), fuseTicks(FUSE[kind]) * TICK_DT);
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
