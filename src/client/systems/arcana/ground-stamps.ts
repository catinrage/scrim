/**
 * What areas leave on the ground, kept up (surfaces: an area whose look has an `ice` sheet or a pool of `water` —
 * client/looks/area-looks.ts): every frame, each such area's stamps (client/frost-stamps.ts: a stamp a flooded tile,
 * as whole as the area is) into `DrawLists.melt.frost` and `.water`, which the melt map draws into its second channel
 * and the scene reads — so the sheet or the pool lies on the ground under any sky, swells out with its area and thins
 * away after the last stamp (ice FROST_FADE s; a pool draining to wet ground, then drying). The frost clock runs with
 * the game's time; while anything may still lie the frame says so (`frostAny`: the renderer then draws the weather's
 * programs, whose layers these are). Once nothing has lain for a while the clock starts again from 0 and the channel
 * is wiped (`frostWipe`: the clock is never rebased) — and past FROST_CLOCK_MAX with something always lying, the
 * same. A restart wipes the map with the decals.
 *
 * And what a wet body leaves (a status whose look is `wet`: client/looks/status-looks.ts `WetBody`): a damp patch
 * under it where it stands and a trail of it where it walks, drying in seconds — the same water, a stamp a body.
 *
 * It names no area and no status: what has a sheet, a pool or a print is its look's to say.
 */
import { FROST_CLOCK_MAX, FROST_FADE, stepFrostClock, WATER_DEEP } from "../../../render/melt-layout";
import type { MeltStamp } from "../../../render/frame";
import { AREA } from "../../../sim/areas/area";
import { iceStamps, waterStamps } from "../../frost-stamps";
import { areaLookOf } from "../../looks/area-looks";
import type { ClientSystem } from "../../system";
import { wetOn } from "./wet-bodies";

/** How long after the last stamp something may still lie (s): the deepest water's draining and drying, and a frame or two. */
const LINGER = FROST_FADE * WATER_DEEP + 0.25;

export function groundStampsSystem(): ClientSystem {
  let clock = 0;
  /** Game seconds since a stamp was last laid (Infinity: never, or wiped). */
  let since = Infinity;
  /** The channel is to be wiped with the next frame drawn (the clock has started again). */
  let wipe = false;
  const frost: MeltStamp[] = [];
  const water: MeltStamp[] = [];
  const offs: (() => void)[] = [];
  /** The clock starts again from 0: what the channel holds was stored against the old one, so it is wiped. */
  const restart = (): void => {
    clock = 0;
    since = Infinity;
    wipe = true;
  };
  return {
    name: "ground-stamps",
    attach(ctx) {
      offs.push(ctx.sim.events.on("reset", restart));
    },
    update(_ctx, frame) {
      clock = stepFrostClock(clock, frame.dt);
      since += frame.dt;
      // Nothing left lying (and the clock not at its start), or the clock too far on for the map's half floats.
      if ((since > LINGER && since !== Infinity) || clock > FROST_CLOCK_MAX) restart();
    },
    draw(ctx, _frame, out) {
      frost.length = 0;
      water.length = 0;
      for (const a of ctx.sim.world.all(AREA)) {
        const look = areaLookOf(a.def);
        if (look.ice) iceStamps(a, look.ice.reach, frost);
        if (look.water) waterStamps(a, look.water.reach, water);
      }
      // What drips off the wet: a damp patch under each soaked body on the ground, as deep as it is wet.
      for (const s of ctx.sim.state.soldiers) {
        if (s.status.length === 0 || s.hidden || s.lift > 0) continue;
        const wet = wetOn(s);
        if (wet && wet.look.print > 0) water.push({ x: s.x, y: s.y, x2: s.x, y2: s.y, r: wet.look.reach, melt: wet.look.print * wet.amount });
      }
      if (frost.length > 0 || water.length > 0) since = 0;
      const m = out.melt;
      m.frostClock = clock;
      m.frost = frost;
      m.water = water;
      m.frostAny = since <= LINGER;
      m.frostWipe = wipe;
      wipe = false;
    },
    // A new round takes the same (client/round-clean.ts).
    clearRound: restart,
    dispose() {
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
