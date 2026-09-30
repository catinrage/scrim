/**
 * Rounds through portals (the portal gun): a hitscan round (sim/items/
 * hitscan.ts) whose line ends on a wall's face inside a linked portal's
 * opening flies on out of the other end — from the same place on it (`−u`
 * along its face), its heading turned (sim/portals/transit.ts), at the same
 * height and slope, for what is left of its range — to whatever it meets
 * there, which may be another portal: MAX_HOPS portals in all, then it
 * strikes the face like any wall.
 *
 * Each stretch is a `bullet` of its own: the one that went in names the
 * portal (`portal`), the next the portal it came out of (`from`) and the
 * metres flown before it (`after`: its tracer follows on then); each has its
 * whizzes and its tunnel through smoke. What it strikes at last is struck as
 * ever — a body (the whole path its distance: falloff), or the world.
 * No portals, nothing changes: a round whose line ends elsewhere never
 * comes here.
 */
import type { SimContext } from "../context";
import { nearMisses } from "../hitscan";
import { emitImpact, roundHits, WHIZZ_RADIUS } from "../items/hitscan";
import { shotTargets } from "../items/targets";
import type { ItemInstance } from "../items/inventory";
import type { HitscanAction, ItemDef } from "../items/types";
import { mountOf, type Wielder } from "../items/wielder";
import { traceAlong, type ShotLine } from "../shot-line";
import { carveBullet } from "../smoke-carve";
import { listeners } from "../items/targets";
import { portalAt, throughPoint, turnOf, type Link } from "./transit";

/** Portals one round goes through at most; at the next it strikes the face. */
export const MAX_HOPS = 3;
/** How far out of the other end's face (m) a round starts again, clear of its wall. */
const OFF_FACE = 1e-4;

/** The linked portal a round's line `r` went into (it ended on a wall's face, inside its opening), or null. */
export function roundInto(ctx: SimContext, r: ShotLine): Link | null {
  const hit = r.wall;
  if (r.end !== "wall" || !hit || hit.nz !== 0 || hit.post) return null;
  return portalAt(ctx.world, r.x, r.y, r.z, hit.nx, hit.ny);
}

const at = { x: 0, y: 0 };

/**
 * Round `first` (fired by `w` along `angle`) went into `link`: fly it on,
 * portal after portal, to what it strikes. `tracer`, `mode` as its shot's;
 * `heard`: who heard it whizz by already.
 */
export function roundOnward(
  ctx: SimContext,
  w: Wielder,
  def: ItemDef,
  action: HitscanAction,
  item: ItemInstance,
  link: Link,
  first: ShotLine,
  angle: number,
  tracer: boolean,
  mode: { readonly mode?: number },
  heard: Set<number>,
): void {
  let l = link;
  let r = first;
  let heading = angle;
  let flown = first.t;
  for (let hop = 1; hop <= MAX_HOPS; hop++) {
    const left = action.range - flown;
    if (left <= 1e-6) return;
    // The same place on the other end's face, a hair out of it, the heading turned.
    throughPoint(l, r.x, r.y, at);
    const x = at.x + l.to.nx * OFF_FACE;
    const y = at.y + l.to.ny * OFF_FACE;
    const z = r.z;
    heading += turnOf(l);
    const from = l.to.id;
    const targets = shotTargets(ctx, { id: w.id, team: w.team, x, y }, heading, 0, left);
    r = traceAlong(ctx.map, targets, x, y, z, heading, r.rise, left);
    const next = hop < MAX_HOPS ? roundInto(ctx, r) : null;
    const into = next ? { portal: next.from.id } : {};
    // The leg first, then who it whizzes past: what the client times by the round's way (its legs) follows the leg.
    ctx.emit("bullet", { soldierId: w.id, weapon: def.id, x0: x, y0: y, x1: r.x, y1: r.y, z, tracer, end: r.end, ...mountOf(w), z1: r.z, ...mode, from, after: flown, ...into });
    for (const m of nearMisses(listeners(ctx, w), x, y, heading, r.t, WHIZZ_RADIUS)) {
      if (heard.has(m.id) || (r.target?.kind === "soldier" && r.target.id === m.id)) continue;
      heard.add(m.id);
      ctx.emit("whizz", { soldierId: m.id, shooterId: w.id, x: m.x, y: m.y, distance: m.distance });
    }
    carveBullet(ctx, x, y, r.x, r.y);
    flown += r.t;
    if (next) {
      l = next;
      continue;
    }
    if (r.target) roundHits(ctx, w, def, action, item, r.target, r, heading, x, y, flown);
    else emitImpact(ctx, w, def.id, r, heading);
    return;
  }
}
