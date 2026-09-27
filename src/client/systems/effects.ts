/**
 * The effects system (effects track; PLAN §3 "Effects catalogue", as Sonic
 * Sense's game/effects.ts): sim events → particles, flash lights, screen
 * warps, shake and kick, decals and post layers. Handlers live in
 * effects-guns (shots, tracers, casings, near misses, reloads),
 * effects-impacts (walls, floors, bodies, deaths, footsteps), effects-grenades
 * (grenades in flight, the predicted arc, bounces), effects-blasts (HE,
 * flashbang, smoke clouds) and effects-post (damage, low HP, scope,
 * whiteout). Enemies' effects the local eye cannot see are not drawn (the
 * fog of war); explosion light always is.
 */
import { registerDebug } from "../debug-ext";
import type { ClientContext, ClientSystem } from "../system";
import { FxEnv } from "./effects-core";
import { onBullet, onReload, onShot, onWhizz } from "./effects-guns";
import { landDroplets, onDeath, onHit, onImpact, onStep } from "./effects-impacts";

export function effectsSystem(): ClientSystem {
  let fx: FxEnv | null = null;
  const offs: (() => void)[] = [];
  return {
    name: "effects",
    attach(ctx) {
      const env = new FxEnv(ctx);
      fx = env;
      ctx.lit.setWorld(ctx.sim.map);
      ctx.glow.setWorld(ctx.sim.map);
      const ev = ctx.sim.events;
      offs.push(
        ev.on("shot", (e) => onShot(env, e)),
        ev.on("bullet", (e) => onBullet(env, e)),
        ev.on("whizz", (e) => onWhizz(env, e)),
        ev.on("reload", (e) => onReload(env, e)),
        ev.on("impact", (e) => onImpact(env, e)),
        ev.on("hit", (e) => onHit(env, e)),
        ev.on("death", (e) => onDeath(env, e)),
        ev.on("step", (e) => onStep(env, e)),
        ev.on("reset", () => env.reset()),
      );
      registerDebug("effects", { stats: () => debugStats(env, ctx) });
    },
    update(ctx, frame) {
      if (!fx) return;
      fx.update(frame.dt);
      fx.decals.update(frame.dt, ctx.visibility);
      landDroplets(fx, ctx.lit.takeLanded());
    },
    draw(_ctx, _frame, out) {
      if (!fx) return;
      fx.lights.draw(out.lights);
      fx.shocks.draw(out.shocks);
      fx.decals.flush(out.decals);
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      fx = null;
    },
  };
}

/** `__echo.ext.effects.stats()`: what the effects hold and have done. */
function debugStats(fx: FxEnv, ctx: ClientContext) {
  return {
    time: fx.time,
    glow: ctx.glow.count,
    lit: ctx.lit.count,
    lights: fx.lights.count,
    shocks: fx.shocks.count,
    decals: fx.decals.counts,
    ...fx.stats,
  };
}
