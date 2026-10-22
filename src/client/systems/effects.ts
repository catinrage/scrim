/**
 * The effects system (effects track; PLAN §3 "Effects catalogue", as Sonic
 * Sense's game/effects.ts): sim events → particles, flash lights, screen
 * warps, shake and kick, decals and post layers. Handlers live in
 * effects-guns (shots, tracers, casings, near misses, reloads),
 * effects-impacts (walls, floors, bodies, deaths, footsteps), effects-grenades
 * (the predicted arc, trails, bounces: the grenades themselves are the
 * projectile renderer's, client/renderers/), effects-blasts (HE,
 * flashbang, smoke clouds), effects-barrels (smoke off hot barrels, an
 * overheat's steam) and effects-post (damage, low HP, scope, whiteout). Enemies' effects the local eye cannot see are not drawn (the
 * fog of war); explosion light always is.
 */
import { CATEGORIES, ITEMS } from "../../sim/content";
import { THROW, throwArc } from "../../sim/projectiles/throw";
import { groundGrip } from "../../sim/areas/ground";
import { heldDef, pickOf } from "../../sim/items/inventory";
import type { ThrowAction } from "../../sim/items/types";
import { throwHeight } from "../../sim/stance";
import { registerDebug } from "../debug-ext";
import { ShownVitals } from "../shown-vitals";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { onBlind, onExplode, onFlash, onSmoke } from "./effects-blasts";
import { fireSeen } from "./area-fire";
import { drawSmokes, smokeWisps } from "./effects-clouds";
import { onSmokeCarve } from "./effects-carve";
import { FxEnv } from "./effects-core";
import { drawArc, grenadeTrails, onBounce } from "./effects-grenades";
import { barrelSmoke, onOverheat, resetBarrelSmoke } from "./effects-barrels";
import { onBullet, onReload, onShot, onWhizz } from "./effects-guns";
import { onClip } from "./effects-clip";
import { landDroplets, onDeath, onHit, onImpact, onStep } from "./effects-impacts";
import { onBackblast, onLaunch } from "./effects-launchers";
import { onScriptEffect } from "./effects-script";
import { Pools } from "./effects-pools";
import { PostFx } from "./effects-post";
import type { OwnSoldier } from "../../sim/known";
import { ownSoldier } from "../../sim/view";

export function effectsSystem(): ClientSystem {
  let fx: FxEnv | null = null;
  /** The local player's health as shown (the low-HP drain waits for the tracer). */
  let vitals: ShownVitals | null = null;
  const post = new PostFx();
  const pools = new Pools();
  const offs: (() => void)[] = [];
  const drawn = { arcDots: 0, smokePuffs: 0, pools: 0 };
  /** What a restart, or a new round, takes: lights, shocks, fireballs, the marks waiting to be drawn or seen, smoke off barrels, the post layers, blood still spreading. */
  const clear = (): void => {
    fx?.reset();
    resetBarrelSmoke();
    post.reset();
    pools.reset();
  };
  return {
    name: "effects",
    attach(ctx) {
      const env = new FxEnv(ctx);
      fx = env;
      const shown = new ShownVitals();
      vitals = shown;
      ctx.lit.setWorld(ctx.sim.map);
      ctx.glow.setWorld(ctx.sim.map);
      const ev = ctx.sim.events;
      offs.push(
        shown.follow(ev),
        ev.on("shot", (e, at) => onShot(env, e, at)),
        ev.on("sound", (e) => env.heard.onSound(e)),
        ev.on("bullet", (e) => onBullet(env, e)),
        ev.on("whizz", (e) => onWhizz(env, e)),
        ev.on("reload", (e) => onReload(env, e)),
        ev.on("clip", (e) => onClip(env, e)),
        ev.on("overheat", (e) => onOverheat(env, e)),
        ev.on("impact", (e) => onImpact(env, e)),
        ev.on("hit", (e) => {
          onHit(env, e);
          post.onHit(env, e);
        }),
        ev.on("death", (e) => {
          onDeath(env, e);
          pools.onDeath(env, e);
        }),
        ev.on("step", (e) => onStep(env, e)),
        ev.on("bounce", (e) => onBounce(env, e)),
        ev.on("explode", (e) => onExplode(env, e)),
        ev.on("launch", (e) => onLaunch(env, e)),
        ev.on("backblast", (e) => onBackblast(env, e)),
        ev.on("flash", (e) => onFlash(env, e)),
        ev.on("blind", (e) => onBlind(env, e)),
        ev.on("smoke", () => onSmoke(env)),
        ev.on("smokeCarve", (e) => onSmokeCarve(env, e)),
        ev.on("scriptMedia", (e) => onScriptEffect(env, e)),
        ev.on("leave", (e) => {
          env.muzzles.delete(e.soldierId);
          env.nearMiss.delete(e.soldierId);
        }),
        ev.on("reset", clear),
      );
      registerDebug("effects", {
        stats: () => ({ ...debugStats(env, ctx), ...drawn, bleeding: pools.counts }),
        /** Where the local player's grenade would end up thrown at (x, y) (one throw, aimed there): end point, bounces, rested. */
        arc: (x: number, y: number) => {
          const s = ownSoldier(ctx.sim, ctx.localId);
          if (!s) return null;
          // The grenade in hand's, else the belt's selected one (the first throw there is, carrying none).
          const fire = readyThrow(s);
          if (!fire) return null;
          const a = throwArc(ctx.sim.map, { x: s.x, y: s.y, aim: Math.atan2(y - s.y, x - s.x), aimDist: Math.hypot(x - s.x, y - s.y), z: throwHeight(s, THROW.height) }, fire.projectile, null, groundGrip(ctx.sim));
          return { end: a.end, bounces: a.bounces.length, rested: a.rested };
        },
      });
    },
    update(ctx, frame) {
      if (!fx) return;
      fx.update(frame.dt);
      pools.update(fx, frame.dt);
      vitals?.update(frame.dt, ctx.sim.state.soldiers);
      fx.dark = darkness(ctx.settings.timeOfDay);
      fx.decals.update(frame.dt, ctx.visibility);
      landDroplets(fx, ctx.lit.takeLanded());
      if (frame.dt > 0) {
        grenadeTrails(fx);
        smokeWisps(fx, frame.dt);
        barrelSmoke(fx, frame.dt);
      }
      post.update(fx, frame.dt);
    },
    draw(ctx, frame, out) {
      if (!fx) return;
      fx.lights.draw(out.lights);
      fx.shocks.draw(out.shocks);
      if (fx.fireballs.count > 0) fx.fireballs.draw(out.entities, ctx.camera.view(), fx.time, fireSeen(fx.dark));
      drawn.pools = pools.draw(out);
      fx.decals.flush(out.decals);
      drawn.smokePuffs = drawSmokes(fx);
      drawn.arcDots = drawArc(fx, frame, out);
      post.draw(fx, frame, out.post, vitals ?? undefined);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      fx = null;
      vitals = null;
    },
  };
}

/** The throw a soldier would make: the one in hand, else a belt's selected throw, else the first throw item there is. */
function readyThrow(s: OwnSoldier): ThrowAction | null {
  const inHand = heldDef(s).fire;
  if (inHand?.kind === "throw") return inHand;
  for (const c of CATEGORIES.all) {
    const fire = c.cycles ? ITEMS.find(pickOf(s, c.index, { infiniteAmmo: true })?.def ?? "")?.fire : undefined;
    if (fire?.kind === "throw") return fire;
  }
  for (const d of ITEMS.all) if (d.fire?.kind === "throw") return d.fire;
  return null;
}

/** `__scrim.ext.effects.stats()`: what the effects hold and have done. */
function debugStats(fx: FxEnv, ctx: ClientContext) {
  return {
    time: fx.time,
    glow: ctx.glow.count,
    lit: ctx.lit.count,
    lights: fx.lights.count,
    shocks: fx.shocks.count,
    decals: fx.decals.counts,
    /** Per-soldier entries held (each is dropped when its soldier goes; the grenades' are the renderers', __scrim.ext.entities). */
    held: { muzzles: fx.muzzles.size, nearMiss: fx.nearMiss.size },
    ...fx.stats,
  };
}
