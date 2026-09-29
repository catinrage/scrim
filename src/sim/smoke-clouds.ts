/**
 * Smoke clouds (PLAN §4 "Grenades"): a smoke grenade's cloud of
 * SMOKE_RADIUS blocks sight until 15 s after it starts (its size and density
 * over time are `smokeExtent()`, sim/smoke.ts), then ends. Bullets and HE
 * blasts carve holes through it for a moment (sim/smoke-carve.ts). It drifts
 * downwind on the one wind (sim/weather.ts `windAt`, gusts and all:
 * `smokeDrift`), its holes with it, from the canister (`originX`,
 * `originY`), never off the ground the canister lies on: everything that
 * reads the cloud — sight, the eye's row, the veil, the puffs — follows its
 * centre in the state. (Split from sim/projectiles/blast.ts as the grenades moved into
 * sim/projectiles/; the areas framework, foundation F5, takes it over.)
 */
import type { SimContext } from "./context";
import type { PayloadSource } from "./projectiles/payloads";
import { SMOKE_BLOCKS_SIGHT, SMOKE_FADE } from "./smoke";
import { pruneCarves } from "./smoke-carve";
import type { SimRules, SmokeCloud } from "./state";
import { TICK_DT } from "./types";
import { windAt, type WindNow } from "./weather";

/** Full radius of a smoke cloud (m). */
export const SMOKE_RADIUS = 3.5;
/** Seconds a cloud lasts: dense enough to block sight for 15 s, then thinning away. */
export const SMOKE_DURATION = 15 + SMOKE_FADE * SMOKE_BLOCKS_SIGHT;
/** Clouds at once; the oldest ends first. */
export const MAX_SMOKES = 16;
/**
 * A cloud's centre drifts at this share of the wind (sim/weather.ts windAt):
 * the canister keeps feeding it where it lies, so the cloud leans downwind
 * rather than sailing off — about 1.5 m over its life in the default breeze
 * (2 m/s) — and never faster than SMOKE_DRIFT_MAX (m/s) in a gale.
 */
export const SMOKE_WIND_SHARE = 0.05;
export const SMOKE_DRIFT_MAX = 0.3;

const gusting: WindNow = { x: 0, y: 0, speed: 0, gust: 0 };

/** How fast a cloud's centre drifts at sim time `time` (m/s), on the rules' wind; written into `out`. */
export function smokeDrift(rules: Readonly<SimRules>, time: number, out: { x: number; y: number } = { x: 0, y: 0 }): { x: number; y: number } {
  const w = windAt(rules, time, gusting);
  const k = Math.min(SMOKE_WIND_SHARE, SMOKE_DRIFT_MAX / Math.max(w.speed, 1e-9));
  out.x = w.x * k;
  out.y = w.y * k;
  return out;
}

/**
 * A smoke grenade starts its cloud where it lies (`item`: what was thrown,
 * when known): the `smoke` area of the `area` payload (sim/projectiles/payloads.ts).
 */
export function popSmoke(ctx: SimContext, g: Readonly<Pick<PayloadSource, "id" | "x" | "y"> & Partial<Pick<PayloadSource, "item">>>): void {
  const st = ctx.state;
  const cloud: SmokeCloud = { id: st.nextId++, x: g.x, y: g.y, originX: g.x, originY: g.y, age: 0, duration: SMOKE_DURATION, radius: SMOKE_RADIUS, carves: [] };
  st.smokes.push(cloud);
  ctx.emit("smoke", { grenadeId: g.id, smokeId: cloud.id, x: cloud.x, y: cloud.y, radius: cloud.radius, duration: cloud.duration, ...(g.item !== undefined ? { item: g.item } : {}) });
  while (st.smokes.length > MAX_SMOKES) ctx.emit("smokeEnd", { smokeId: st.smokes.shift()!.id });
}

/** Clouds age and drift; spent ones end. */
export function stepSmokes(ctx: SimContext): void {
  const st = ctx.state;
  for (let i = 0; i < st.smokes.length; ) {
    const c = st.smokes[i]!;
    c.age += TICK_DT;
    if (c.age < c.duration) {
      pruneCarves(c);
      driftSmoke(ctx, c);
      i++;
      continue;
    }
    st.smokes.splice(i, 1);
    ctx.emit("smokeEnd", { smokeId: c.id });
  }
}

const drift = { x: 0, y: 0 };

/**
 * One tick of wind: the centre moves smokeDrift × TICK_DT, its holes with
 * it, as long as it stays over ground as high as the canister's (not into a
 * wall, not off a crate top); blocked on one axis, it slides along the other.
 */
function driftSmoke(ctx: SimContext, c: SmokeCloud): void {
  c.originX ??= c.x;
  c.originY ??= c.y;
  const ground = ctx.map.groundAt(c.originX, c.originY);
  const over = (x: number, y: number) => ctx.map.inBounds(Math.floor(x), Math.floor(y)) && ctx.map.groundAt(x, y) === ground;
  smokeDrift(ctx.state.rules, ctx.state.time, drift);
  let dx = drift.x * TICK_DT;
  let dy = drift.y * TICK_DT;
  if (!over(c.x + dx, c.y + dy)) {
    if (over(c.x + dx, c.y)) dy = 0;
    else if (over(c.x, c.y + dy)) dx = 0;
    else return;
  }
  c.x += dx;
  c.y += dy;
  for (const k of c.carves) {
    k.ax += dx;
    k.ay += dy;
    k.bx += dx;
    k.by += dy;
  }
}
