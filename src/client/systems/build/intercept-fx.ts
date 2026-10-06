/**
 * What is shot out of the air, as it is seen (sim/projectiles/intercept.ts; Buildings: the Interceptor):
 *
 * - **A round spent in the air** (a `bullet` of a gun whose action has `flak`, ending up there having struck
 *   nothing): where its tracer ends, a small grey puff and a wink of light — the sky round a firing interceptor
 *   fills with them.
 * - **A thing struck** (`intercepted`): a burst of white-hot sparks where it flew, and a flash's light. One that
 *   goes off there is the blast effects' from then on (its `explode`, up in the air); one that is only knocked down
 *   leaves a dark puff, and its pieces fall out of it, tumbling.
 *
 * An enemy's, where the local eye cannot see that air, shows nothing. Cosmetic: its own dice, nothing of the sim's.
 */
import { Rng } from "../../../core/rng";
import { ITEMS } from "../../../sim/content";
import type { SimEventMap } from "../../../sim/events";
import { ALOFT } from "../../../sim/projectiles/intercept";
import type { DrawLists } from "../../frame-builder";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { darkness } from "../../sky";
import type { ClientContext, ClientSystem, FrameInfo } from "../../system";
import { budgeted, PRIORITY, TIER, TimedLights } from "../effects-core";
import { GUN_SMOKE, scale, SPARK } from "../effects-palette";

/** A spent round's puff: how wide it swells (m), how long it hangs (s), how opaque. */
const PUFF = { size: [0.1, 0.16], grown: [0.42, 0.7], life: [0.7, 1.3], alpha: [0.28, 0.42] } as const;
/** A strike: its sparks, its flash's reach (m) and life (s); what a thing knocked down drops. */
const STRIKE = { sparks: 12, reach: 5, life: 0.12, pieces: 6, puffs: 4 } as const;
/** The colour of a flak round's wink and of a strike's flash (HDR). */
const WINK = [2.6, 2.1, 1.3] as const;
const TAU = Math.PI * 2;

export function interceptFxSystem(): ClientSystem {
  const rng = new Rng(0xf1a4_c2);
  const lights = new TimedLights();
  const offs: (() => void)[] = [];
  let dark = 0;

  const seen = (ctx: ClientContext, x: number, y: number, z: number): boolean => !ctx.visibility.enabled || ctx.visibility.canSee(x, y, z);

  /** A flak round ran out up in the air: its puff, and a wink. */
  function spent(ctx: ClientContext, e: SimEventMap["bullet"]): void {
    const fire = ITEMS.find(e.weapon)?.fire;
    if (fire?.kind !== "hitscan" || !fire.flak || e.end !== "floor") return;
    const z = e.z1 ?? e.z;
    if (z - ctx.sim.map.groundAt(e.x1, e.y1) < ALOFT || !seen(ctx, e.x1, e.y1, z)) return;
    if (budgeted(ctx.lit, 1, TIER.Cosmetic) > 0) {
      const life = rng.range(PUFF.life[0], PUFF.life[1]);
      ctx.lit.spawn({ x: e.x1, y: e.y1, z, vx: rng.range(-0.3, 0.3), vy: rng.range(-0.3, 0.3), vz: rng.range(0.1, 0.5), life, size: rng.range(PUFF.size[0], PUFF.size[1]), sizeEnd: rng.range(PUFF.grown[0], PUFF.grown[1]), color: scale(GUN_SMOKE, rng.range(0.5, 0.75)), alpha: rng.range(PUFF.alpha[0], PUFF.alpha[1]), drag: 2.2, kind: LIT_KIND.Smoke, fadeIn: 0.02, fadeOut: life * 0.7 });
    }
    if (budgeted(ctx.glow, 1, TIER.Cosmetic) > 0) ctx.glow.spawn({ x: e.x1, y: e.y1, z, life: 0.07, size: 0.16, sizeEnd: 0.3, color: scale(WINK, 0.35 + 0.65 * dark), kind: GLOW_KIND.Star, angle: rng.range(0, TAU), fadeIn: 1e-4, fadeOut: 0.05 });
  }

  /** Something that flew was struck. */
  function struck(ctx: ClientContext, e: SimEventMap["intercepted"]): void {
    lights.add({ x: e.x, y: e.y, z: e.z, color: [WINK[0], WINK[1], WINK[2]], radius: STRIKE.reach, shadows: false, priority: PRIORITY.muzzle, life: STRIKE.life, hold: 0.3 });
    if (!seen(ctx, e.x, e.y, e.z)) return;
    const sparks = budgeted(ctx.glow, STRIKE.sparks, TIER.Normal);
    for (let i = 0; i < sparks; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(2.5, 9);
      ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-3, 4), life: rng.range(0.12, 0.4), size: rng.range(0.014, 0.028), color: scale(SPARK, rng.range(0.9, 1.6)), kind: GLOW_KIND.Spark, stretch: 0.04, gravity: 9.8, drag: 1.4 });
    }
    ctx.glow.spawn({ x: e.x, y: e.y, z: e.z, life: 0.09, size: 0.3, sizeEnd: 0.7, color: scale(WINK, 0.5 + 0.5 * dark), kind: GLOW_KIND.Star, angle: rng.range(0, TAU), fadeIn: 1e-4, fadeOut: 0.06 });
    if (e.how !== "destroy") return;
    // Knocked down: a dark puff where it was, and its pieces tumbling out of it to the ground.
    const puffs = budgeted(ctx.lit, STRIKE.puffs, TIER.Normal);
    for (let i = 0; i < puffs; i++) {
      const life = rng.range(0.9, 1.6);
      ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, vx: rng.range(-0.8, 0.8), vy: rng.range(-0.8, 0.8), vz: rng.range(-0.2, 0.8), life, size: rng.range(0.14, 0.22), sizeEnd: rng.range(0.5, 0.85), color: scale(GUN_SMOKE, rng.range(0.3, 0.5)), alpha: rng.range(0.4, 0.6), drag: 2, kind: LIT_KIND.Smoke, fadeIn: 0.02, fadeOut: life * 0.7 });
    }
    const pieces = budgeted(ctx.lit, STRIKE.pieces, TIER.Cosmetic);
    for (let i = 0; i < pieces; i++) {
      const a = rng.range(0, TAU);
      const v = rng.range(0.8, 3.5);
      ctx.lit.spawn({ x: e.x, y: e.y, z: e.z, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rng.range(-1, 2.5), life: rng.range(3, 5), size: rng.range(0.02, 0.04), color: [0.09, 0.1, 0.09], gravity: 9.8, drag: 0.3, kind: rng.chance(0.5) ? LIT_KIND.Slab : LIT_KIND.Brick, stretch: rng.range(0, 0.5), walls: true, restitution: 0.25, friction: 0.5, slide: 7, angle: a, spin: rng.range(-16, 16), fadeIn: 1e-4, fadeOut: 0.8 });
    }
  }

  /** What a restart, or a new round, takes (client/round-clean.ts): the lights. */
  const clear = (): void => {
    lights.clear();
  };
  return {
    name: "intercept-fx",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("bullet", (e) => spent(ctx, e)),
        ev.on("intercepted", (e) => struck(ctx, e)),
        ev.on("reset", clear),
      );
    },
    update(ctx: ClientContext, frame: FrameInfo) {
      dark = darkness(ctx.settings.timeOfDay);
      lights.update(frame.dt);
    },
    draw(_ctx: ClientContext, _frame: FrameInfo, out: DrawLists) {
      lights.draw(out.lights);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      lights.clear();
    },
  };
}
