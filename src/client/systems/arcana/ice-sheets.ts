/**
 * Ice sheets (surfaces: an area whose look has an `ice` sheet — client/looks/area-looks.ts `IceLook`): every frame,
 * each such area's frost stamps (client/frost-stamps.ts: a stamp a flooded tile, as whole as the area is) into
 * `DrawLists.melt.frost`, which the melt map draws into its frost channel and the scene's snow reads — so the sheet
 * lies on the ground under any sky, swells out with its area and thins away FROST_FADE s after the last stamp. The
 * frost clock runs with the game's time; while any frost may still lie the frame says so (`frostAny`: the renderer
 * then draws the weather's programs, whose snow layer it is). A restart wipes the map with the decals.
 *
 * And who slides on one shows it: a soldier moving over ground that grips little (sim/areas/ground.ts `gripAt`:
 * whatever gives it) scrapes a spray of ice dust up behind its boots, a glint in it now and then — the faster, the
 * more —, where the local eye sees it.
 *
 * It names no area: what has a sheet is its look's to say.
 */
import { FROST_FADE, stepFrostClock } from "../../../render/melt-layout";
import type { MeltStamp } from "../../../render/frame";
import { AREA } from "../../../sim/areas/area";
import { iceStamps } from "../../frost-stamps";
import { areaLookOf } from "../../looks/area-looks";
import { Rng } from "../../../core/rng";
import { gripAt } from "../../../sim/areas/ground";
import { GLOW_KIND, LIT_KIND } from "../../particles";
import { seenByEye } from "../../renderers/fog";
import type { ClientContext, ClientSystem } from "../../system";
import { budgeted, TIER } from "../effects-core";

/** How long after the last stamp frost may still lie (s): its fade, and a frame or two. */
const LINGER = FROST_FADE + 0.25;
/** A slide's spray: on ground gripping less than this, moving faster than this (m/s), so many puffs a second per m/s. */
const SLIDE = { grip: 0.6, speed: 1.2, rate: 14 } as const;
/** The ice dust's colour (lit: whiter than the sheet's glaze, so it reads over it), and its glint (HDR). */
const ICE_DUST: readonly [number, number, number] = [1, 1, 1];
const ICE_GLINT: readonly [number, number, number] = [1.6, 2.1, 2.6];

export function iceSheetsSystem(): ClientSystem {
  let clock = 0;
  /** Game seconds since a stamp was last laid (Infinity: never, or wiped). */
  let since = Infinity;
  const stamps: MeltStamp[] = [];
  const offs: (() => void)[] = [];
  const rng = new Rng(0x1ce_5ea7);
  /** Spray owed per sliding soldier (fractions carry). */
  const owed = new Map<number, number>();

  /** `dt` s of the spray off every soldier sliding over ground that grips little. */
  const spray = (ctx: ClientContext, dt: number): void => {
    for (const s of ctx.sim.state.soldiers) {
      const speed = Math.hypot(s.vx, s.vy);
      if (!s.alive || s.hidden || s.lift > 0 || speed < SLIDE.speed) continue;
      const grip = gripAt(ctx.sim, s.x, s.y);
      if (grip >= SLIDE.grip || !seenByEye(ctx, s.id, s.team, s.x, s.y, 0.3)) continue;
      const due = (owed.get(s.id) ?? 0) + SLIDE.rate * speed * (1 - grip) * dt;
      const n = budgeted(ctx.lit, Math.floor(due), TIER.Cosmetic);
      owed.set(s.id, due - Math.floor(due));
      const ux = s.vx / speed;
      const uy = s.vy / speed;
      for (let i = 0; i < n; i++) {
        // Off the heels, thrown back and out a little, low.
        const side = rng.range(-0.16, 0.16);
        const x = s.x - ux * 0.12 - uy * side;
        const y = s.y - uy * 0.12 + ux * side;
        const back = speed * rng.range(0.1, 0.4);
        const life = rng.range(0.55, 1.0);
        ctx.lit.spawn({ x, y, z: 0.05, vx: -ux * back + rng.range(-0.5, 0.5), vy: -uy * back + rng.range(-0.5, 0.5), vz: rng.range(0.3, 1.1), life, size: rng.range(0.09, 0.14), sizeEnd: rng.range(0.4, 0.62), color: ICE_DUST, alpha: rng.range(0.6, 0.85), drag: 3, gravity: 1.2, kind: LIT_KIND.Smoke, angle: rng.range(0, 6.28), spin: rng.range(-1.5, 1.5), fadeIn: 0.04, fadeOut: life * 0.7 });
        if (rng.chance(0.5)) ctx.glow.spawn({ x, y, z: 0.06, vx: -ux * back * 1.6 + rng.range(-0.8, 0.8), vy: -uy * back * 1.6 + rng.range(-0.8, 0.8), vz: rng.range(0.8, 2), life: rng.range(0.25, 0.5), size: rng.range(0.014, 0.024), color: ICE_GLINT, kind: GLOW_KIND.Spark, stretch: 0.014, gravity: 6, drag: 2, fadeIn: 1e-3 });
      }
    }
  };
  return {
    name: "ice-sheets",
    attach(ctx) {
      offs.push(
        ctx.sim.events.on("reset", () => {
          since = Infinity;
          owed.clear();
        }),
        ctx.sim.events.on("leave", (e) => owed.delete(e.soldierId)),
      );
    },
    update(ctx, frame) {
      clock = stepFrostClock(clock, frame.dt);
      since += frame.dt;
      if (frame.dt > 0) spray(ctx, frame.dt);
    },
    draw(ctx, _frame, out) {
      stamps.length = 0;
      for (const a of ctx.sim.world.all(AREA)) {
        const ice = areaLookOf(a.def).ice;
        if (ice) iceStamps(a, ice.reach, stamps);
      }
      if (stamps.length > 0) since = 0;
      const m = out.melt;
      m.frostClock = clock;
      m.frost = stamps;
      m.frostAny = since <= LINGER;
    },
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
      owed.clear();
    },
  };
}
