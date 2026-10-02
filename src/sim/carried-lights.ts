/**
 * Lights that are carried (light and shadow: a spirit's orb): a projectile's while it flies (`ProjectileDef.light`)
 * and a status's over its bearer (`StatusDef.light`) — what the dark rule asks beside the lamps, the beams and the
 * areas' light (sim/dark-sight.ts). A soldier within a carried light's reach that a line from it reaches is lit
 * (`carriedLit`); past its reach the light fades out to EDGE of it, and shows that much of a soldier there
 * (`carriedEdge`: its exposure). The line is the light's own rule (`lightLine`: walls, tall blocks, and the darkness
 * that swallows light — a searing one burns its own way through that).
 *
 * A status's light hangs over its bearer's head; the bearer itself is lit by its status's `glows`, not by this.
 * Nothing is asked while no definition carries a light (most matches): `carriedReach` is 0 then.
 */
import { lightLine } from "./areas/swallow";
import { PROJECTILES, STATUSES } from "./content";
import type { SimContext } from "./context";
import { PROJECTILE } from "./projectiles/projectile";
import { bodyTop, eyeHeight } from "./stance";
import type { KnownSoldier } from "./known";

/** A carried light fades out from its reach to this share of it. */
const EDGE = 1.3;
/** How far over its bearer's head a status's light hangs (m). */
const OVER = 0.4;

/** The farthest any carried light reaches (m; 0: nothing carries one). */
export function carriedReach(): number {
  let r = 0;
  for (const d of PROJECTILES.all) r = Math.max(r, d.light ?? 0);
  for (const d of STATUSES.all) r = Math.max(r, d.light ?? 0);
  return r;
}

/** The light soldier `o` carries by its statuses (m; 0: none). */
function statusLight(o: Readonly<KnownSoldier>): number {
  let r = 0;
  for (const inst of o.status) if (inst.amount > 0) r = Math.max(r, STATUSES.get(inst.id).light ?? 0);
  return r;
}

/** How much the light of reach `r` at (x, y, z) shows of `s`: 1 within its reach, fading to 0 at EDGE of it; 0 where no line reaches. */
function shown(ctx: SimContext, s: Readonly<KnownSoldier>, x: number, y: number, z: number, r: number, least: number): number {
  const dx = s.x - x;
  const dy = s.y - y;
  const d2 = dx * dx + dy * dy;
  const outer = r * EDGE;
  if (d2 >= outer * outer) return least;
  const e = d2 <= r * r ? 1 : Math.min(1, (outer - Math.sqrt(d2)) / (outer - r));
  return e > least && lightLine(ctx, x, y, z, s.x, s.y, eyeHeight(s)) ? e : least;
}

/** The most any carried light shows of `s` (over `least`): 1 where it is lit by one. `reach`: carriedReach(). */
export function carriedEdge(ctx: SimContext, s: Readonly<KnownSoldier>, reach: number, least: number): number {
  if (reach <= 0) return least;
  let best = least;
  for (const p of ctx.world.all(PROJECTILE)) {
    const r = PROJECTILES.get(p.def).light ?? 0;
    if (r > 0 && p.dudAt < 0 && best < 1) best = shown(ctx, s, p.x, p.y, p.z, r, best);
  }
  for (const o of ctx.state.soldiers) {
    if (o === s || !o.alive || o.status.length === 0 || best >= 1) continue;
    const r = statusLight(o);
    if (r > 0) best = shown(ctx, s, o.x, o.y, ctx.map.groundAt(o.x, o.y) + o.lift + bodyTop(o) + OVER, r, best);
  }
  return best;
}

/** `s` stands in a carried light: within its reach, a line from it reaching its eyes. */
export const carriedLit = (ctx: SimContext, s: Readonly<KnownSoldier>, reach: number): boolean => reach > 0 && carriedEdge(ctx, s, reach, 0) >= 1;
