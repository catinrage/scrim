/**
 * A guard's eyes (docs/plan M14: "a detection meter from perception (partial visibility over time)"). Seeing is not
 * instant: while a thief is in a guard's view its meter (`Soldier.notice`) fills, and drains when none is.
 *
 * - **In its view** is the perception service's rule for everyone (sim/perception/: on its screen, within the
 *   weather's visibility, made out in the dark — past the dark-sight range only while lit —, the line between their
 *   eyes clear of walls and dense smoke), within its field of view (its difficulty's `fov`; whichever way it faces
 *   when the thief is `near`). A guard never notices what it could not see.
 * - **How fast** (`noticeRate`): its difficulty's speed (`time`), times how exposed the thief is (`Soldier.exposure`:
 *   all of it in a lamp's pool or a beam, `dark` of it in full dark), how near (all within `close`, `far` of it from
 *   `reach` on), how near the middle of its view (all within `centre`, `edge` of it at the view's edge) and how low
 *   the thief keeps (`crouched`).
 * - With several thieves in view the meter follows the one it notices fastest (`GuardMind.thief`).
 *
 * What a full meter means — a clear sight — and its marks are the brain's (sim/guards/brain.ts).
 */
import { angleDiff } from "../../core/math";
import * as smath from "../../core/smath";
import type { SimContext } from "../context";
import { statusAmount } from "../damage/status";
import { visible } from "../hooks/control-visibility";
import type { StatusId } from "../items/types";
import { eyeOf, type Eye } from "../perception/look";
import { eyeToEye, makesOut } from "../perception/sight";
import type { Soldier } from "../state";
import { hostile } from "../teams/teams";
import { TICK_DT } from "../types";
import type { GuardDef, GuardMind } from "./types";
import type { KnownSoldier } from "../known";
import { LAYER } from "../world/entity";

const SPATIAL_MIN = 12;
const guardNear: number[] = [];

/** `x` is within `fov` of where `s` faces, or within `near` m of it (how far off its aim: `off`, how far: `d`). */
const inField = (def: GuardDef, d: number, off: number, scale: number): boolean => off <= def.fov || d <= def.near * scale;

/** The point (x, y) is in guard `s`'s field of view (its difficulty's `fov`, or `near`): the way it looks, not what is in the way. */
export function facing(s: Readonly<KnownSoldier>, def: GuardDef, x: number, y: number): boolean {
  const dx = x - s.x;
  const dy = y - s.y;
  const d = smath.hypot(dx, dy);
  return d < 1e-6 || inField(def, d, Math.abs(angleDiff(s.aim, smath.atan2(dy, dx))), 1);
}

/**
 * How fast guard `s` (its eyes this look: `eye`) notices `o` now (1/s; 0: `o` is not in its view): see the file's
 * comment. The line between their eyes is asked last, and once a pair a look.
 */
export function noticeRate(ctx: SimContext, s: Readonly<KnownSoldier>, eye: Eye, o: Readonly<KnownSoldier>, def: GuardDef): number {
  if (eye.scale <= 0) return 0;
  const hookOn = ctx.hooks.visibilityCheck.size > 0;
  const baseMakesOut = makesOut(ctx.state.rules, eye, s, o);
  if (!baseMakesOut && !hookOn) return 0;
  const dx = o.x - s.x;
  const dy = o.y - s.y;
  const d = smath.hypot(dx, dy);
  const off = d < 1e-6 ? 0 : Math.abs(angleDiff(s.aim, smath.atan2(dy, dx)));
  if (!inField(def, d, off, eye.scale)) return 0;
  const base = baseMakesOut && eyeToEye(ctx, eye, s, o);
  if (hookOn ? !visible(ctx, s.id, o.id, base) : !base) return 0;
  const light = def.dark + (1 - def.dark) * Math.min(1, Math.max(0, o.exposure));
  const near = d <= def.close ? 1 : d >= def.reach ? def.far : 1 - ((1 - def.far) * (d - def.close)) / (def.reach - def.close);
  const middle = off <= def.centre ? 1 : off >= def.fov ? def.edge : 1 - ((1 - def.edge) * (off - def.centre)) / (def.fov - def.centre);
  const low = 1 - (1 - def.crouched) * o.crouch;
  return (light * near * middle * low) / def.time;
}

/**
 * One tick of guard `s`'s eyes: the thief it notices fastest among those in its view fills its meter (`speed` times
 * as fast: an alarm, caution), nobody in its view drains it. Returns the thief in its view (null: none). `held`: the
 * status its cuffs give — a thief wearing it is caught, and no longer looked for.
 */
export function watch(ctx: SimContext, s: Soldier, g: GuardMind, def: GuardDef, speed: number, held: StatusId | null): Soldier | null {
  const st = ctx.state;
  const eye = eyeOf(ctx, s);
  let best: Soldier | null = null;
  let bestRate = 0;
  if (eye.scale > 0) {
    if (st.soldiers.length <= SPATIAL_MIN || ctx.hooks.visibilityCheck.size > 0) {
      for (let i = 0; i < st.soldiers.length; i++) {
        const o = st.soldiers[i]!;
        if (!o.alive || o.hidden || !hostile(st, s, o) || (held !== null && statusAmount(o, held) > 0)) continue;
        const rate = noticeRate(ctx, s, eye, o, def);
        if (rate > bestRate) {
          best = o;
          bestRate = rate;
        }
      }
    } else {
      const ids = ctx.world.near(eye.x, eye.y, smath.hypot(eye.reachX, eye.reachY), LAYER.Body, guardNear);
      for (let i = 0; i < ids.length; i++) {
        const o = ctx.world.soldier(ids[i]!);
        if (!o || !o.alive || o.hidden || !hostile(st, s, o) || (held !== null && statusAmount(o, held) > 0)) continue;
        const rate = noticeRate(ctx, s, eye, o, def);
        if (rate > bestRate) {
          best = o;
          bestRate = rate;
        }
      }
    }
  }
  if (best) {
    s.notice = Math.min(1, s.notice + bestRate * speed * TICK_DT);
    g.thief = best.id;
    return best;
  }
  s.notice = Math.max(0, s.notice - def.drain * TICK_DT);
  if (s.notice <= 0) g.thief = -1;
  return null;
}
