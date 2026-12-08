/**
 * A player's screen (docs/plan principle 6; M7 "a player's view"): how much of the world its view shows, as a rule of
 * the match — never the zoom of whoever's camera. A server sends a player nothing outside it, and the client's fog of
 * war hides what is outside it (client/visibility.ts), so a wider monitor or a camera pulled up shows no more enemies.
 *
 * It is the rules' view rectangle (`rules.botViewHalfWidth` × `botViewHalfHeight`: every soldier's screen,
 * sim/perception/view.ts) as a player's camera can hold it:
 *
 * - **on foot**: round the soldier, wider by the farthest the camera leans toward the cursor (VIEW.lookAheadMax) on
 *   every side — a bot's screen leans the way it aims, a player's covers every way its mouse can take it at once, so
 *   nothing a flick of the wrist would show waits for a server to hear of the flick — and by a small margin for the
 *   camera's shake;
 * - **through a scope**: pushed along the aim, by its level (SCREEN.scope);
 * - **on a lookout** (`MapDef.lookouts`: a firing range's platform) or **on a platform's deck** (a watchtower:
 *   sim/build/work-platform.ts): leaned far toward the aim point, up to the lookout's reach — up there its eyes are
 *   that much higher too (its `lift`: the line rule's, sim/stance.ts);
 * - **in a seat** whose definition says so (`CrewDef.screen`): taller (an MG nest's, a vehicle's), leading the way the
 *   vehicle goes, and for a remote seat round what is flown — a drone's feed, wider the higher it climbs;
 * - **dead**: round where it fell.
 *
 * The client's cameras hold the same numbers in their looks (the scope's push, a seat's view, the feed's): a test
 * keeps each pair equal (tests/perception-screen.test.ts). A mortar's targeting view shows far more than this, and its
 * crew still sees only this (the client darkens the rest).
 *
 * Pure: the state and the map; nothing written but `out`.
 */
import * as smath from "../../core/smath";
import type { BuildingDef } from "../build/types";
import { perchOf } from "../build/work-platform";
import { BUILDINGS } from "../content";
import type { SimRead } from "../context";
import type { Lookout } from "../map-types";
import type { CrewDef, CrewedEntity } from "../seats/types";
import { kindOf } from "../world/kind-registry";
import { VIEW, type BotView } from "./view";
import type { KnownSoldier } from "../known";

export const SCREEN = {
  /** How tall a soldier's view on foot is (m) under the default rules: what a seat's `screen.height` is measured against. */
  base: 15,
  /** How far a scope pushes the view along the aim (m), by its level (client/systems/effects-post.ts SCOPE_PUSH). */
  scope: [0, 7, 12],
  /** On a lookout the view leans this share of the way to the aim point (client/systems/lookout.ts LOOKOUT.lean). */
  lookout: 0.8,
  /** A little more on every side (m): the camera's shake and its kick, the play of a scope's axis round the aim. */
  margin: 1,
} as const;

/** The lookout a point stands on, if any. */
export function lookoutAt(lookouts: readonly Lookout[] | undefined, x: number, y: number): Lookout | null {
  if (lookouts) for (const l of lookouts) if (x >= l.x0 && x < l.x1 && y >= l.y0 && y < l.y1) return l;
  return null;
}

const buildingDef = (id: string): BuildingDef => BUILDINGS.get(id);

/** How far a scope at `level` pushes the view (m). */
export const scopePush = (level: number): number => SCREEN.scope[Math.max(0, Math.min(SCREEN.scope.length - 1, Math.floor(level)))] ?? 0;

/** What soldier `s` sits in, and its crew's definition (null: nothing, or it is gone). */
function seatOf(ctx: SimRead, s: Readonly<KnownSoldier>): { e: CrewedEntity; crew: CrewDef } | null {
  if (s.seat < 0) return null;
  const e = ctx.world.get(s.seat);
  const crew = e ? kindOf(e).crew?.(e) : undefined;
  return e && crew ? { e: e as CrewedEntity, crew } : null;
}

/**
 * The thing soldier `s` looks through from afar (a remote seat's entity: the drone it flies), or null: it looks with
 * its own eyes.
 */
export function flownBy(ctx: SimRead, s: Readonly<KnownSoldier>): CrewedEntity | null {
  if (!s.alive) return null;
  const seat = seatOf(ctx, s);
  return seat?.crew.seats[s.seatIndex]?.remote === true ? seat.e : null;
}

/** The screen of the player who is soldier `s` (see the file's comment), into `out`. */
export function playerScreen(ctx: SimRead, s: Readonly<KnownSoldier>, out: BotView = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }): BotView {
  const rules = ctx.state.rules;
  let x = s.x;
  let y = s.y;
  let scale = 1;
  let lean: number = VIEW.lookAheadMax;
  const seat = s.alive ? seatOf(ctx, s) : null;
  if (seat) {
    const e = seat.e;
    // A remote seat's screen is round what it flies.
    if (seat.crew.seats[s.seatIndex]?.remote === true) {
      x = e.x;
      y = e.y;
    }
    const def = seat.crew.screen;
    if (def) {
      scale = ((def.height ?? SCREEN.base) + (def.widen ?? 0) * Math.max(0, e.z - (def.from ?? 0))) / SCREEN.base;
      lean = def.lean ?? lean;
      if (def.lead !== undefined && def.lead > 0) {
        let lx = e.vx * def.lead;
        let ly = e.vy * def.lead;
        const len = smath.hypot(lx, ly);
        const max = def.leadMax ?? len;
        if (len > max && len > 0) {
          lx *= max / len;
          ly *= max / len;
        }
        x += lx;
        y += ly;
      }
    }
  } else if (s.alive) {
    // A scope pushes the view along the aim; a lookout — or a platform's deck — leans it far toward the aim point.
    const reach = perchOf(ctx, s, buildingDef)?.work.reach ?? lookoutAt(ctx.map.data.def.lookouts, s.x, s.y)?.reach ?? 0;
    const push = scopePush(s.scope) + (reach > 0 ? Math.min(SCREEN.lookout * Math.max(0, s.aimDist), reach) : 0);
    if (push > 0) {
      x += smath.cos(s.aim) * push;
      y += smath.sin(s.aim) * push;
    }
  }
  out.x = x;
  out.y = y;
  out.halfWidth = rules.botViewHalfWidth * scale + lean + SCREEN.margin;
  out.halfHeight = rules.botViewHalfHeight * scale + lean + SCREEN.margin;
  return out;
}
