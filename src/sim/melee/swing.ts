/**
 * One swing of a blade (PLAN §4; ROADMAP Phase 4): the knife's slash and
 * stab, the machete's sweep and chop, a chainsaw's cut, a shield's bash.
 *
 * A swing strikes the nearest body within reach (`reach` from the centre,
 * plus the body's radius) inside a frontal arc, unless a wall is in the way
 * — or, a blade that cleaves (`MeleeAction.cleave`: a machete, a chainsaw's
 * bar, a shield's shove), every such body. With no body struck it strikes a
 * wall in front, if one is that close (sparks off stone and steel). The blade
 * swings at the action's `height` under the one line rule (sim/hitscan.ts
 * `traceLine`): it passes over crates, sandbags and low walls. Crouched, it
 * is held lower, and it reaches for a crouched body lower down (the crouch
 * round, sim/stance.ts): blade height to blade height, as rounds go chest to
 * chest — so a low wall between covers the crouched, and a crouched knifer
 * cannot reach over one.
 *
 * A blow a riot shield takes where its plate stands lands on it
 * (sim/melee/shield.ts, through `applyDamage`). A soldier struck is dazed by
 * a blow that dazes (a chop, a bash) unless his shield took it, and shoved
 * along it by one that pushes (a bash: a shield is shoved all the same). A
 * blade that drinks (`MeleeAction.leech`) gives its wielder back a share of
 * the health its blow took (sim/melee/leech.ts).
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import { mayWrite, type SimContext } from "../context";
import { applyDamage } from "../damage/damage";
import { applyStatus } from "../damage/status";
import { tase } from "../damage/stun";
import { traceLine, type Target } from "../hitscan";
import { heldDrop, heldDropAt } from "../stance";
import type { ItemDef, MeleeAction } from "../items/types";
import { meleeTargets } from "../items/targets";
import { mountOf, type Wielder } from "../items/wielder";
import { lineBlockers } from "../world/blockers";
import { LAYER } from "../world/entity";
import { drink, healthOf } from "./leech";
import { shieldCovers } from "./shield-plate";
import { pushShare } from "../armour/worn";
import {obb,obbNearest} from "../world/obb";

/** How a swing goes (the `melee` event's `pulse`: a continuous blade's cut, one of many). */
export interface SwingOpts {
  readonly pulse?: boolean;
}

/** The bodies in reach of a swing (the world's hash), and those it strikes (reused: never re-entered). */
const near: number[] = [];
const struck: Target[] = [];
const dists: number[] = [];
const box=obb(),point={x:0,y:0};

/** One swing of `action` by `w` with item `def` (its id names the blow's source and the `melee` event's item). */
export function swing(ctx: SimContext, w: Wielder, def: ItemDef, action: MeleeAction, opts: SwingOpts = NO_OPTS): void {
  const aim = w.aim;
  // Where the blade is (lower crouched): the action's height standing, exactly.
  const blade = action.height - (w.soldier ? heldDrop(w.soldier) : 0);
  ctx.emit("melee", { soldierId: w.id, heavy: action.heavy, angle: aim, ...mountOf(w), item: def.id, ...(opts.pulse ? PULSE : NO_OPTS) });
  inReach(ctx, w, action, blade);
  if (struck.length > 0) {
    for (let i = 0; i < struck.length; i++) strike(ctx, w, def, action, struck[i]!, dists[i]!);
    return;
  }
  const wall = traceLine(ctx.map, w.x, w.y, blade, smath.cos(aim), smath.sin(aim), 0, action.reach, undefined, lineBlockers(ctx.world, { skip: w.soldier?.seat ?? w.mountId }));
  if (!wall) return;
  ctx.emit("impact", {
    soldierId: w.id,
    weapon: def.id,
    x: wall.x,
    y: wall.y,
    z: blade,
    nx: wall.nx,
    ny: wall.ny,
    nz: 0,
    surface: wall.post?.surface ?? ctx.map.wallSurface(wall.tx, wall.ty),
    ricochet: false,
    ...mountOf(w),
  });
}

const NO_OPTS = {} as const;
const PULSE = { pulse: true } as const;

/**
 * Fill `struck` (and `dists`: centre to centre) with what the swing reaches: the nearest body in reach and arc with no
 * wall between, or — a blade that cleaves — every one, in the order `targetsFor` gives them (soldiers, then dummies).
 */
function inReach(ctx: SimContext, w: Wielder, action: MeleeAction, blade: number): void {
  struck.length = 0;
  dists.length = 0;
  let bestD = Infinity;
  for (let t of meleeTargets(ctx, w, ctx.world.near(w.x, w.y, action.reach, LAYER.Body, near))) {
    if(t.band&&(blade<t.band.z0||blade>t.band.z1))continue;
    if(t.box){
      box.x=t.x;box.y=t.y;box.angle=t.box.angle;box.hl=t.r;box.hw=t.box.hw;
      obbNearest(box,w.x,w.y,point);t={...t,x:point.x,y:point.y,r:0};
    }
    const dx = t.x - w.x;
    const dy = t.y - w.y;
    const d = smath.hypot(dx, dy);
    if (d > action.reach + t.r || (!action.cleave && d >= bestD)) continue;
    if (d > 1e-6) {
      if (Math.abs(angleDiff(w.aim, smath.atan2(dy, dx))) > action.arc) continue;
      // To the height it would strike this body at (level between two standing soldiers).
      const reach = Math.max(0, d - t.r);
      const rise = reach > 1e-9 ? (strikeZ(action.height, t) - blade) / reach : 0;
      if (traceLine(ctx.map, w.x, w.y, blade, dx / d, dy / d, rise, reach, undefined, lineBlockers(ctx.world, { skip: w.soldier?.seat ?? w.mountId, skip2: t.id }))) continue;
    }
    if (!action.cleave) {
      struck.length = 0;
      dists.length = 0;
      bestD = d;
    }
    struck.push(t);
    dists.push(d);
  }
}

/** The blow on body `t`, `d` m off (centre to centre), and what it does besides its damage (a daze, a shove). */
function strike(ctx: SimContext, w: Wielder, def: ItemDef, action: MeleeAction, t: Target, d: number): void {
  const angle = d > 1e-6 ? smath.atan2(t.y - w.y, t.x - w.x) : w.aim;
  const z = strikeZ(action.height, t);
  // A taser's contacts driven in (a drive stun): the current through the body, and its stun (sim/damage/stun.ts).
  if (action.stun !== undefined) {
    const at = { x: t.x - smath.cos(angle) * t.r, y: t.y - smath.sin(angle) * t.r, z, angle };
    tase(ctx, { targetId: t.id, by: w.id, item: def.id, ...at, damage: action.damage, damageType: action.damageType, hold: action.stun, byId: w.mountId, probes: false });
    return;
  }
  const edgeX = t.x - smath.cos(angle) * t.r;
  const edgeY = t.y - smath.sin(angle) * t.r;
  // (A body judged where the one who swings saw it is struck where it stands now: sim/rewind.ts.)
  const x = t.dx === undefined ? edgeX : edgeX + t.dx;
  const y = t.dy === undefined ? edgeY : edgeY + t.dy;
  // (A blade that drinks is given back a share of what its blow takes: no more than the body has now.)
  const had = action.leech !== undefined ? healthOf(ctx, t) : 0;
  const dealt = applyDamage(ctx, t.id, {
    attackerId: w.id,
    source: def.id,
    damage: action.damage,
    angle,
    x,
    y,
    z,
    distance: Math.max(0, d - t.r),
    type: action.damageType,
    penetration: 0,
    byId: w.mountId,
    fromAbove: false,
  });
  if (action.leech !== undefined) drink(ctx, w, def, action.leech, t, Math.min(dealt, had), x, y, z);
  if (t.kind !== "soldier" || (action.daze === undefined && action.push === undefined && action.status === undefined)) return;
  const s = ctx.world.soldier(t.id);
  if (!s || !s.alive) return;
  // A shove moves a shield and its bearer all the same; a daze does not get through the plate.
  if (action.push !== undefined && mayWrite(ctx, s.id)) {
    // (Less of it on one whose armour takes some: the bomb suit's — sim/armour/worn.ts.)
    const push = action.push * pushShare(s);
    s.vx += smath.cos(angle) * push;
    s.vy += smath.sin(angle) * push;
  }
  if (action.daze !== undefined && !shieldCovers(s, angle, z)) applyStatus(ctx, s, "dazed", action.daze, { source: def.id, by: w.id });
  if (action.status !== undefined && !shieldCovers(s, angle, z)) {
    applyStatus(ctx, s, action.status.id, 1, { source: def.id, by: w.id, hold: action.status.hold });
  }
}

/** Where a blade held at `height` standing strikes this body (m): as high as it would be held at the body's stance. */
const strikeZ = (height: number, t: Target): number => height - heldDropAt(t.crouch ?? 0);
