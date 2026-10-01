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
import { AREA, endArea, spawnArea, startArea, type AreaEntity, type AreaFields } from "../../sim/areas/area";
import { AREAS, PROJECTILES } from "../../sim/content";
import { blast } from "../../sim/projectiles/blast";
import { registerDebug } from "../debug-ext";
import { areaLookOf } from "../looks/area-looks";
import { darkness } from "../sky";
import type { ClientContext, ClientSystem } from "../system";
import { AreaEnv } from "./area-env";
import { drawFire, scorchFire, stepFire } from "./area-fire";
import { drawFlare, stepFlare } from "./area-flare";
import { drawGas } from "./area-gas";
import { FrostField } from "./area-frost";
import { drawMark } from "./area-mark";

/** What `__scrim.ext.areas.add` takes: where, which definition (default: a smoke cloud), whose, and any of the record's fields. */
export interface AreaSpec extends AreaFields {
  readonly x: number;
  readonly y: number;
  readonly def?: string;
  readonly owner?: number;
  readonly team?: number;
  readonly item?: string;
}

export function areasSystem(): ClientSystem {
  let env: AreaEnv | null = null;
  const offs: (() => void)[] = [];
  const drawn = { particles: 0, areas: 0 };
  // The frosts' ground outlives their areas (melting, drying): area-frost.ts.
  const frosts = new FrostField();
  let time = 0;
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
        sim.events.on("reset", () => {
          e.clear();
          frosts.clear();
        }),
      );
      registerDebug("areas", {
        add: (o: AreaSpec): number => {
          // A cloud unless it says: the first area that hides what is behind it.
          const def = o.def !== undefined ? AREAS.get(o.def) : AREAS.all.find((d) => d.sight !== undefined)!;
          return spawnArea(sim, def, { x: o.x, y: o.y, owner: o.owner ?? -1, team: o.team ?? -1, item: o.item ?? def.id, source: -1 }, o).id;
        },
        start: (def: string, x: number, y: number, owner = -1): number => {
          const s = sim.soldier(owner);
          return startArea(sim, def, { x, y, owner, team: s?.team ?? -1, item: def, source: -1 }).id;
        },
        clear: (def?: string): number => {
          const ending = sim.world.all(AREA).filter((a) => def === undefined || a.def === def);
          for (const a of ending) endArea(sim, a, "removed");
          return ending.length;
        },
        list: (): AreaEntity[] => sim.world.all(AREA).map((a) => JSON.parse(JSON.stringify(a)) as AreaEntity),
        get: (id: number): AreaEntity | null => {
          const x = sim.world.get(id);
          return x?.kind === AREA.id ? (x as AreaEntity) : null;
        },
        blast: (x: number, y: number, item?: string, z = 0): boolean => {
          // The first projectile whose payload is a blast unless one is named (content, not an id in code).
          const def = item !== undefined ? PROJECTILES.find(item) : PROJECTILES.all.find((p) => p.payload.kind === "blast");
          if (def?.payload.kind !== "blast") return false;
          blast(sim, { id: -1, owner: -1, team: -1, item: def.id, x, y, z }, def.payload);
          return true;
        },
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
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      env = null;
      frosts.clear();
    },
  };
}
