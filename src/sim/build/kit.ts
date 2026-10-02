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
 *
 * The kit is never used up; a bot never raises one (no hints).
 */
import * as smath from "../../core/smath";
import { BUILDINGS } from "../content";
import type { SimContext, SimRead } from "../context";
import type { ActionBehaviour } from "../items/behaviours";
import type { ItemInstance } from "../items/inventory";
import type { BuildAction } from "../items/types";
import type { Soldier } from "../state";
import { LAYER } from "../world/entity";
import { obb, obbDistance, rayObb, type Span } from "../world/obb";
import { BUILDING, ofSide } from "./building";
import { boxOf } from "./geometry";
import { fitting, startWork, wornOf } from "./labour";
import { placeSite, planRefusal, planSpot } from "./place";
import { SITE, WORK, type BuildingEntity, type WorkName } from "./types";

/** The aim point is on a building when it is within this of its box (m). */
const AIM_ON = 0.45;

const box = obb();
const span: Span = { enter: 0, exit: 0 };
const ids: number[] = [];

/**
 * What a wrench's Fire would do to building `e` now: build its site, mend it, fit what one of its works takes next
 * (a sentry's module: whole and unhurt first) — or nothing (it stands whole, with nothing more to fit).
 */
export function fireWork(e: Readonly<BuildingEntity>): WorkName | null {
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
export function workUnderAim(ctx: SimRead, s: Readonly<Soldier>, facing: boolean): { e: BuildingEntity; what: WorkName } | null {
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
    if (!s || !item || !button.pressed || w.hands.drawTimer > 0) return false;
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
  const spot = planSpot(s, plan, s.plan.turn, action.hold);
  const why = planRefusal(ctx, s, plan, spot);
  if (why !== null) {
    ctx.emit("buildRefused", { soldierId: s.id, def: plan.id, reason: why, x: spot.x, y: spot.y });
    return;
  }
  startWork(ctx, s, placeSite(ctx, s, plan, spot), WORK.build, item, button);
}
