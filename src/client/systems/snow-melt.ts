/**
 * Heat melts the snow (the fix round; client/snow-melt.ts says what is hot):
 * every frame while snow lies, the heat in the world — fires, flares, burning
 * soldiers and hulls — and the blasts and beams the sim told of since, as
 * stamps into `DrawLists.melt` (FrameView.melt, drawn into the melt map by
 * render/melt.ts); the regrowth clock runs with the snowfall. A blast's melt
 * grows over a moment; a beam's is stamped for every tick it was on. With no
 * snow on the ground nothing is sent, and once the snow is all gone the map
 * is wiped (a new fall does not show old patches).
 */
import type { MeltStamp } from "../../render/frame";
import { beamMelt, blastMelt, HEAT, heatNow, stepClock } from "../snow-melt";
import type { ClientSystem } from "../system";

/** A blast whose melt is still growing. */
interface Blast {
  x: number;
  y: number;
  z: number;
  radius: number;
  age: number;
}

/** Beams stamped a frame at most (the ticks of a frame, a few stretches each). */
const MAX_BEAMS = 64;

export function snowMeltSystem(): ClientSystem {
  let clock = 0;
  let any = false;
  const blasts: Blast[] = [];
  const beams: MeltStamp[] = [];
  const offs: (() => void)[] = [];
  /** What a restart, or a new round, takes (client/round-clean.ts): what melts the snow: blasts, beams. */
  const clear = (): void => {
    blasts.length = 0;
    beams.length = 0;
    any = false;
  };
  return {
    name: "snow-melt",
    attach(ctx) {
      const ev = ctx.sim.events;
      offs.push(
        ev.on("explode", (e) => {
          blasts.push({ x: e.x, y: e.y, z: e.z, radius: e.radius, age: 0 });
        }),
        ev.on("beam", (e) => {
          if (beams.length < MAX_BEAMS) beamMelt(e, beams);
        }),
        ev.on("reset", clear),
      );
    },
    update(ctx, frame) {
      clock = stepClock(clock, ctx.weather.mix.snow, frame.dt);
      for (const b of blasts) b.age += frame.dt;
    },
    draw(ctx, _frame, out) {
      const m = out.melt;
      m.clock = clock;
      m.clear = false;
      const cover = ctx.weather.ground.snowCover;
      if (cover < HEAT.minCover) {
        // No snow to melt: nothing sent; the snow all gone, the map is wiped once.
        m.clear = any;
        any = false;
        blasts.length = 0;
        beams.length = 0;
        m.any = false;
        return;
      }
      const stamps = m.stamps;
      heatNow(ctx.sim, stamps);
      for (let i = blasts.length - 1; i >= 0; i--) {
        const b = blasts[i]!;
        const grown = b.age / HEAT.blast.grow;
        const s = blastMelt(b, 1 - (1 - Math.min(1, grown)) ** 2);
        if (s) stamps.push(s);
        if (grown >= 1) blasts.splice(i, 1);
      }
      for (const s of beams) stamps.push(s);
      beams.length = 0;
      if (stamps.length > 0) any = true;
      m.any = any;
    },
    clearRound: clear,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
