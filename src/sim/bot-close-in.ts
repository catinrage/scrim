/**
 * A bot with a blade in hand and its foe across something it cannot walk through (a low wall it sees him over, a
 * car, a crate): its swing reaches nobody from there, so it does not square up to the cover as a gunner would — it
 * takes the way round, the A* path to him (sim/bot-nav.ts), as far as he stays in sight. Random-free.
 */
import type { Vec2 } from "../core/math";
import type { SimContext } from "./context";
import { buildingsClear } from "./bot-buildings";
import { navigate, walkClear } from "./bot-nav";
import type { BotBrain, Soldier } from "./state";

/** Could a body walk straight from `s` to `t`: no solid tile, prop or building across the line? */
export const straightWay = (ctx: SimContext, s: Soldier, t: Soldier): boolean => walkClear(ctx.map, s.x, s.y, t.x, t.y) && buildingsClear(ctx, s.x, s.y, t.x, t.y);

/**
 * Where a bot fighting `t` hand to hand steps this tick when the straight line to him is not one a body can walk
 * (`straightWay` false): a unit direction along its path round; null when there is none (it closes in as before).
 */
export function wayRound(ctx: SimContext, s: Soldier, b: BotBrain, t: Soldier): Vec2 | null {
  const nav = navigate(ctx, s, b, t.x, t.y);
  return nav.failed || nav.arrived ? null : { x: nav.mx, y: nav.my };
}
