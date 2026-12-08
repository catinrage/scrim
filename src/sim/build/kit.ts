import { control } from "../hooks/control";
/**
 * The builder's kit (the `build` behaviour; docs/plan/milestones/buildings.md "Placement", "Construction"): Fire
 * pressed with one in hand, in a match that allows building (`rules.building`):
 *
 * - **on a site or a damaged building of its side** — one within reach (SITE.reach from its box) that the aim point
 *   is on, or, with no plan held up, that the builder faces — it sets to work on it: builds the site, or mends the
 *   building (sim/build/labour.ts: a channel with Fire held, the builder on a knee); on one that stands whole and
 *   takes something more (a sentry's next module), it fits that;
 * - **else, with a plan held up** (`Command.build` → `Soldier.plan`): where the plan stands (sim/build/place.ts
 *   `planSpot`) its site is laid, and the builder sets to work on it with the same press. Where it may not stand,
 *   nothing is laid and `buildRefused` says why.
 * - **a plan of what is laid in lines** (`BuildingDef.line`: sandbags, a wall, wire): the press starts a line where
 *   the plan stands (`Soldier.planFrom`), dragging the aim draws it out along the row or the column, and letting
 *   Fire go stakes it out — plans not begun, which raise nothing until a builder sets to work on one (the first
 *   bullet above), and goes on to the next as each is finished.
 *
 * The kit is never used up; a bot never raises one (no hints).
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import { isPrediction, type SimContext, type SimRead } from "../context";
import type { ActionBehaviour } from "../items/behaviour-registry";
import type { ItemInstance } from "../items/inventory";
import type { BuildAction } from "../items/types";
import type { Soldier } from "../state";
import { LAYER } from "../world/entity";
import { obb, obbDistance, rayObb, type Span } from "../world/obb";
import { BUILDING, ofSide } from "./building";
import { boxOf } from "./geometry";
import { fitting, startWork, wornOf } from "./labour";
import { placeSite, planLine, planRefusal, planSpot } from "./place";
import { SITE, WORK, type BuildingEntity, type LinePiece, type WorkName } from "./types";
import type { Known, KnownSoldier } from "../known";

/** The aim point is on a building when it is within this of its box (m). */
const AIM_ON = 0.45;

const box = obb();
const span: Span = { enter: 0, exit: 0 };
const ids: number[] = [];

/**
 * What a wrench's Fire would do to building `e` now: build its site, mend it, fit what one of its works takes next
 * (a sentry's module: whole and unhurt first) — or nothing (it stands whole, with nothing more to fit).
 */
export function fireWork(e: Readonly<Known<BuildingEntity>>): WorkName | null {
  if (e.progress < 1) return WORK.build;
  const def = BUILDINGS.get(e.def);
  if (wornOf(e, def) > 0) return WORK.repair;
  return fitting(e, def) ? WORK.fit : null;
}

/**
 * The building a wrench's Fire would work on for soldier `s` now, and how: one of its side within reach that wants
 * work, which its aim point is on — or which it faces, when `facing` is asked for (no plan held up). The nearest to
 * the aim point; null: none.
 */
export function workUnderAim(ctx: SimRead, s: Readonly<KnownSoldier>, facing: boolean): { e: BuildingEntity; what: WorkName } | null {
  const dx = smath.cos(s.aim);
  const dy = smath.sin(s.aim);
  const ax = s.x + dx * s.aimDist;
  const ay = s.y + dy * s.aimDist;
  let best: BuildingEntity | null = null;
  let bestWhat: WorkName | null = null;
  let bestD = Infinity;
  for (const id of ctx.world.near(s.x, s.y, SITE.reach, LAYER.Interact, ids)) {
    const e = ctx.world.get(id);
    if (!e || e.kind !== BUILDING.id) continue;
    const b = e as BuildingEntity;
    const what = fireWork(b);
    if (!what || !ofSide(ctx, b, s)) continue;
    boxOf(BUILDINGS.get(b.def), b, box);
    if (obbDistance(box, s.x, s.y) > SITE.reach) continue;
    const d = obbDistance(box, ax, ay);
    if (d > AIM_ON && !(facing && rayObb(box, s.x, s.y, dx, dy, span))) continue;
    if (d < bestD) {
      best = b;
      bestWhat = what;
      bestD = d;
    }
  }
  return best && bestWhat ? { e: best, what: bestWhat } : null;
}

export const buildBehaviour: ActionBehaviour<BuildAction> = {
  kind: "build",
  onPress: false,
  use(ctx, w, item, _def, action, button) {
    const s = w.soldier;
    if (!s || !item) return false;
    // A line being staked out (`BuildingDef.line`): it is laid as Fire is let go, and forgotten with its plan.
    if (s.planFrom) drag(ctx, s, button.held);
    if (!button.pressed || w.hands.drawTimer > 0) return false;
    press(ctx, s, action, item, button.bit);
    return false;
  },
  botPress: () => "tap",
};

/** Fire pressed with the kit up: see the file's comment. */
function press(ctx: SimContext, s: Soldier, action: BuildAction, item: ItemInstance, button: number): void {
  const plan = s.plan ? BUILDINGS.all[s.plan.def] : undefined;
  if (!ctx.state.rules.building) {
    if (plan) ctx.emit("buildRefused", { soldierId: s.id, def: plan.id, reason: "off", x: s.x, y: s.y });
    return;
  }
  const work = workUnderAim(ctx, s, plan === undefined);
  if (work) {
    startWork(ctx, s, work.e, work.what, item, button);
    return;
  }
  if (!plan || !s.plan) return;
  // (What only an order puts up — a spawner, an HQ — no kit lays: sim/build/palette.ts `kitBuilding`.)
  if (plan.orders) {
    ctx.emit("buildRefused", { soldierId: s.id, def: plan.id, reason: "off", x: s.x, y: s.y });
    return;
  }
  const spot = planSpot(s, plan, s.plan.turn, action.hold);
  // What is laid in lines is staked out by dragging: the line starts here and is laid as Fire is let go (`drag`).
  if (plan.line) {
    s.planFrom = { x: spot.x, y: spot.y, tick: ctx.state.tick };
    return;
  }
  if (ctx.hooks.buildAttempt.size && !control(ctx, "buildAttempt", { soldierId: s.id, def: plan.id, ...spot })) return;
  const why = planRefusal(ctx, s, plan, spot);
  if (why !== null) {
    ctx.emit("buildRefused", { soldierId: s.id, def: plan.id, reason: why, x: spot.x, y: spot.y });
    return;
  }
  // (A prediction lays nothing: the site comes with the server's state.)
  if (isPrediction(ctx)) return;
  startWork(ctx, s, placeSite(ctx, s, plan, spot), WORK.build, item, button);
}

const pieces: LinePiece[] = [];

/**
 * The line soldier `s` is staking out, as far as its aim point has been dragged from where Fire went down (into
 * `out`; empty: it is staking none): what its ghost shows, piece by piece, and what letting Fire go lays.
 */
export function draggedLine(ctx: SimRead, s: Readonly<KnownSoldier>, out: LinePiece[] = []): LinePiece[] {
  out.length = 0;
  const plan = s.plan ? BUILDINGS.all[s.plan.def] : undefined;
  if (!s.planFrom || !plan?.line || !s.plan) return out;
  return planLine(ctx, s, plan, s.plan.turn, s.planFrom, s.x + smath.cos(s.aim) * s.aimDist, s.y + smath.sin(s.aim) * s.aimDist, out);
}

/**
 * One tick of a line being staked out: while Fire stays down it follows the aim; let go, every piece of it that may
 * stand is staked — a plan not begun, for a builder to work on — and one that may not says why (`buildRefused`, when
 * none could be laid). Put away with its plan, or left from another tick (the kit was out of the hand), it is dropped.
 */
function drag(ctx: SimContext, s: Soldier, held: boolean): void {
  const from = s.planFrom!;
  const plan = s.plan ? BUILDINGS.all[s.plan.def] : undefined;
  const fresh = from.tick === ctx.state.tick - 1;
  if (!plan?.line || !fresh || !ctx.state.rules.building) {
    s.planFrom = null;
    return;
  }
  if (held) {
    from.tick = ctx.state.tick;
    return;
  }
  draggedLine(ctx, s, pieces);
  s.planFrom = null;
  if (isPrediction(ctx)) return;
  let laid = 0;
  for (const p of pieces) {
    // (Asked again piece by piece: the ones laid before it are in the world now.)
    if (ctx.hooks.buildAttempt.size && !control(ctx, "buildAttempt", { soldierId: s.id, def: plan.id, ...p.spot })) continue;
    if (p.why !== null || planRefusal(ctx, s, plan, p.spot) !== null) continue;
    placeSite(ctx, s, plan, p.spot, true);
    laid++;
  }
  const first = pieces[0];
  if (laid === 0 && first?.why) ctx.emit("buildRefused", { soldierId: s.id, def: plan.id, reason: first.why, x: first.spot.x, y: first.spot.y });
}
