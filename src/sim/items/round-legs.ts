/**
 * A round's way past its first leg (sim/items/hitscan.ts flies that one). A hitscan round's line is sent on from
 * where it ended by one of two things, as often as its range and their limits allow:
 *
 * - **a linked portal** it went into (sim/portals/rounds.ts): out of the other end, from the same place on it, its
 *   heading turned — MAX_HOPS portals a round at most;
 * - **a plate that reflects** it met on its face (sim/melee/reflect.ts: a mirror ward): from the plate, mirrored —
 *   as many times as the plates' own `bounces` allow.
 *
 * Every further leg is traced as the first was — walls and the 2.5D rule, the floor, bodies, plates (any plate
 * stops it, a reflecting one may throw it back again), portals — at the same height and slope, for what is left of
 * its range; its damage falls off over the whole way it flew. The round stays its shooter's: the blow and the kill
 * are his. Once it has been reflected its shooter is in its way like anyone else (it has come back at him); the
 * bearer whose plate has just thrown it back is not, for that leg.
 *
 * Each leg is a `bullet` of its own: the one before names what sent it on (`portal`, or `mirror`: the bearer), this
 * one where it came from (`from`: the portal's other end; `off`: the bearer) and the metres flown before it
 * (`after`: its tracer follows on then); each has its whizzes and its tunnel through smoke. What it strikes at last
 * is struck as ever — a body, a plate that stops it (`block`), or the world.
 */
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { falloffDamage } from "../damage/damage";
import { nearMisses, type Target } from "../hitscan";
import { blockRound } from "../melee/shield";
import { plateAlong, plateHit, type PlateHit } from "../melee/shield-plate";
import { OFF_PLATE, reflectOff, throwBack, type Mirrored } from "../melee/reflect";
import { MAX_HOPS, roundInto, roundOut } from "../portals/rounds";
import { turnOf, type Link } from "../portals/transit";
import { traceAlong, type ShotLine } from "../shot-line";
import { carveBullet } from "../smoke-carve";
import { emitImpact, roundHits, stopOnPlate, WHIZZ_RADIUS } from "./hitscan";
import type { ItemInstance } from "./inventory";
import { listeners, shotTargets } from "./targets";
import type { HitscanAction, ItemDef } from "./types";
import { mountOf, type Wielder } from "./wielder";

/** Legs a round flies in all, at most (whatever the portals and the plates would allow). */
export const MAX_LEGS = 12;

const at = { x: 0, y: 0 };
const PLATE = plateHit();
const MIRRORED: Mirrored = { nx: 0, ny: 0, dx: 0, dy: 0 };

/** The shooter as a body in the way of his own round, once it has been thrown back. */
function shooterAsTarget(ctx: SimContext, w: Wielder, out: Target[]): void {
  const s = ctx.world.soldier(w.id);
  if (!s || !s.alive || s.hidden) return;
  if (s.lift > 0) out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius, crouch: s.crouch, lift: s.lift });
  else out.push({ kind: "soldier", id: s.id, x: s.x, y: s.y, r: s.radius, crouch: s.crouch });
}

/**
 * Round `first` (fired by `w` along `angle`) is sent on — into `link`, or off the plate `plate` along `mirrored` —:
 * fly it on, leg after leg, to what it strikes. `tracer`, `mode` as its shot's; `heard`: who heard it whizz by
 * already. (The caller has said so in the first leg's `bullet`, and — for a plate — has not yet worn it: that is done
 * here.)
 */
export function roundOn(
  ctx: SimContext,
  w: Wielder,
  def: ItemDef,
  action: HitscanAction,
  item: ItemInstance,
  first: ShotLine,
  angle: number,
  link: Link | null,
  plate: Readonly<PlateHit> | null,
  mirrored: Readonly<Mirrored> | null,
  tracer: boolean,
  mode: { readonly mode?: number },
  heard: Set<number>,
): void {
  let r = first;
  let heading = angle;
  let flown = first.t;
  let hops = 0;
  let bounces = 0;
  let via = link;
  let off = plate;
  let m = mirrored;
  for (let leg = 1; leg < MAX_LEGS; leg++) {
    const left = action.range - flown;
    let x: number;
    let y: number;
    const z = r.z;
    let from = -1;
    let bearer = -1;
    if (via) {
      if (left <= 1e-6) return;
      // The same place on the other end's face, a hair out of it, the heading turned.
      roundOut(via, r.x, r.y, at);
      x = at.x;
      y = at.y;
      heading += turnOf(via);
      from = via.to.id;
      hops++;
    } else if (off && m) {
      // Off the plate, mirrored; the plate wears, and says so.
      bounces++;
      throwBack(ctx, off, m, { attackerId: w.id, source: def.id, what: "round", angle: heading, damage: falloffDamage(action, flown) }, bounces);
      if (left <= 1e-6) return;
      x = off.x + off.nx * OFF_PLATE;
      y = off.y + off.ny * OFF_PLATE;
      heading = smath.atan2(m.dy, m.dx);
      bearer = off.soldier.id;
    } else return;
    let targets = shotTargets(ctx, { id: w.id, team: w.team, x, y }, heading, 0, left);
    // Thrown back, it may strike its own shooter; never, on this leg, the bearer whose plate it has just left.
    if (bounces > 0) shooterAsTarget(ctx, w, targets);
    if (bearer >= 0) targets = targets.filter((t) => t.id !== bearer);
    r = traceAlong(ctx.map, targets, x, y, z, heading, r.rise, left);
    // A plate in its line first stops it (the shooter's own too, once it has been thrown back) — or throws it back again.
    const dx = smath.cos(heading);
    const dy = smath.sin(heading);
    const hit = plateAlong(ctx, bearer >= 0 ? bearer : bounces > 0 ? -1 : w.id, x, y, z, dx, dy, r.rise, r.t, PLATE);
    if (hit) stopOnPlate(r, hit);
    const again = hit ? reflectOff(hit, dx, dy, bounces, MIRRORED) : null;
    const next = !hit && hops < MAX_HOPS ? roundInto(ctx, r) : null;
    const came = from >= 0 ? { from } : { off: bearer };
    const goes = next ? { portal: next.from.id } : again ? { mirror: hit!.soldier.id } : NOWHERE;
    // The leg first, then who it whizzes past: what the client times by the round's way (its legs) follows the leg.
    ctx.emit("bullet", { soldierId: w.id, weapon: def.id, x0: x, y0: y, x1: r.x, y1: r.y, z, tracer, end: r.end, ...mountOf(w), z1: r.z, ...mode, ...came, after: flown, ...goes });
    for (const near of nearMisses(listeners(ctx, w), x, y, heading, r.t, WHIZZ_RADIUS)) {
      if (heard.has(near.id) || (r.target?.kind === "soldier" && r.target.id === near.id) || hit?.soldier.id === near.id) continue;
      heard.add(near.id);
      ctx.emit("whizz", { soldierId: near.id, shooterId: w.id, x: near.x, y: near.y, distance: near.distance });
    }
    carveBullet(ctx, x, y, r.x, r.y);
    flown += r.t;
    if (next) {
      via = next;
      off = null;
      m = null;
      continue;
    }
    if (again) {
      via = null;
      off = hit;
      m = again;
      continue;
    }
    if (r.target) roundHits(ctx, w, def, action, item, r.target, r, heading, x, y, flown);
    else if (hit) blockRound(ctx, w, def, action.damageType, falloffDamage(action, flown), hit, heading);
    else emitImpact(ctx, w, def.id, r, heading);
    return;
  }
}

/** A leg that ends for good names nothing it goes on to. */
const NOWHERE: { readonly portal?: number; readonly mirror?: number } = {};
