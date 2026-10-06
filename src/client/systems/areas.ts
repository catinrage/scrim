/**
 * The `areas` client system (foundation P5, F5): what the world's areas show,
 * by their looks (client/looks/area-looks.ts): a burning pool's flames,
 * embers, smoke, haze, light and scorch (area-fire.ts), a toxic cloud's volume
 * (area-gas.ts: FrameView.gases), a flare's core, sparks, smoke and light (area-flare.ts), a freeze
 * grenade's vapour and the frost it lays on the ground, melting back after it (area-frost.ts); a
 * smoke grenade's cloud is the effects' (effects-clouds.ts), a zone nothing; a mode's marked area
 * (Heist's way out) its mark on the ground and its glow (area-mark.ts).
 * Every frame it steps what they emit over time (pool particles) and draws
 * what they are now (per-frame particles, lights, haze); an area is never
 * hidden by the fog of war (as smoke never is; its light never is).
 *
 * Debug (`__scrim.ext.areas`, for scenarios and the console): `add(o)` puts an
 * area straight into the world as it would be `o.age` s after it started (a
 * sandbox action, as a debug teleport is: no events but the world's), `start`
 * starts one as play does (its events), `clear(def?)` ends them (all, or one
 * definition's), `list()` and `get(id)` read them; `blast(x, y, item?)` sets
 * an item's blast off there (an HE by default: the walls scenario); `stats()`
 * what it drew last frame and keeps.
 */
import { AREA, type AreaEntity } from "../../sim/areas/area";
import type { AreaSpec } from "../../sim/debug-ops";
import { debugOp, registerDebug, type Answered } from "../debug-ext";
import { areaLookOf } from "../looks/area-looks";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { AreaEnv } from "./area-env";
import { drawFire, scorchFire, stepFire } from "./area-fire";
import { drawFlare, stepFlare } from "./area-flare";
import { drawGas } from "./area-gas";
import { FrostField } from "./area-frost";
import { drawMark } from "./area-mark";
import type { Known } from "../../sim/known";

export type { AreaSpec };

export function areasSystem(): ClientSystem {
  let env: AreaEnv | null = null;
  const offs: (() => void)[] = [];
  const drawn = { particles: 0, areas: 0 };
  // The frosts' ground outlives their areas (melting, drying): area-frost.ts.
  const frosts = new FrostField();
  let time = 0;
  /** What a restart, or a new round, takes (client/round-clean.ts): each area's look, the frost on the ground. */
  const clear = (): void => {
    env?.clear();
    frosts.clear();
  };
  return {
    name: "areas",
    attach(ctx: ClientContext) {
      const e = new AreaEnv(ctx);
      env = e;
      const sim = ctx.sim;
      offs.push(
        sim.events.on("areaEnd", (ev) => {
          e.forget(ev.areaId);
          frosts.end(ev.areaId, time);
        }),
        sim.events.on("reset", clear),
      );
      registerDebug("areas", {
        // What changes the sim is a debug operation of the sim's (sim/debug-ops.ts), dispatched like any action.
        // (What each answers is the operation's, when it is known: at once here, a promise from a server elsewhere.)
        add: (o: AreaSpec): Answered<number> => debugOp(ctx, "areas.add", o),
        start: (def: string, x: number, y: number, owner = -1): Answered<number> => debugOp(ctx, "areas.start", def, x, y, owner),
        clear: (def?: string): Answered<number> => debugOp(ctx, "areas.clear", def ?? null),
        list: (): Known<AreaEntity>[] => sim.world.all(AREA).map((a) => JSON.parse(JSON.stringify(a)) as Known<AreaEntity>),
        get: (id: number): Known<AreaEntity> | null => {
          const x = sim.world.get(id);
          return x?.kind === AREA.id ? (x as Known<AreaEntity>) : null;
        },
        // The first projectile whose payload is a blast unless one is named (content, not an id in code).
        blast: (x: number, y: number, item?: string, z = 0): Answered<boolean> => debugOp(ctx, "areas.blast", x, y, item ?? null, z),
        stats: () => ({ ...drawn, held: e.held + frosts.held }),
      });
    },
    update(ctx, frame) {
      if (!env || frame.dt <= 0) return;
      // The interpolated sim time, as the shaders' (the frame's): what is placed from the clock moves smoothly.
      env.time = frame.time;
      env.dark = darkness(ctx.settings.timeOfDay);
      time = frame.time;
      for (const a of ctx.sim.world.all(AREA)) {
        const look = areaLookOf(a.def);
        if (look.fire) stepFire(env, a, look.fire, frame.dt);
        else if (look.flare) stepFlare(env, a, look.flare, frame.dt);
        else if (look.frost) frosts.stepArea(env, a, look.frost, frame.dt);
      }
    },
    draw(ctx, frame, out) {
      if (!env) return;
      env.time = frame.time;
      env.dark = darkness(ctx.settings.timeOfDay);
      env.cam = ctx.camera.view();
      env.fires.begin();
      drawn.particles = 0;
      drawn.areas = 0;
      for (const a of ctx.sim.world.all(AREA)) {
        const look = areaLookOf(a.def);
        let n = 0;
        if (look.fire) {
          n = drawFire(env, a, look.fire, out);
          scorchFire(env, a, look.fire, out);
        } else if (look.gas) n = drawGas(env, a, look.gas, out);
        else if (look.flare) n = drawFlare(env, a, look.flare, out);
        else if (look.frost) n = frosts.drawArea(env, a, look.frost, out);
        else if (look.mark) n = drawMark(env, a, look.mark, out);
        if (n > 0) drawn.areas++;
        drawn.particles += n;
      }
      time = frame.time;
      frosts.drawGround(frame.time, out);
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      env = null;
      frosts.clear();
    },
  };
}
