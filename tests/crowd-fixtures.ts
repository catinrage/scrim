/**
 * The crowd check (solid soldiers; tools/crowd.ts, tests/sim-crowd.test.ts):
 * N v N bots on a map for some minutes of sim time, measuring how long
 * anyone is stuck — a living bot finding its way (patrolling, or going to
 * look where it saw or heard someone, not yet there) that has not got
 * STUCK.progress further than where it was STUCK.window seconds ago.
 * Fighting and blinded bots are left out (they stand still on purpose).
 */
import { mapById } from "../src/maps";
import { leadOf } from "../src/sim/bot-memory";
import { NAV } from "../src/sim/bot-nav";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { SimRules } from "../src/sim/state";
import { spacing } from "../src/sim/teams/actors";
import { TICK_DT, TICK_RATE } from "../src/sim/types";

export const STUCK = {
  /** Seconds looked back over. */
  window: 1,
  /** Metres it must have got from where it was then. */
  progress: 0.3,
} as const;

export interface CrowdOptions {
  minutes: number;
  seed: number;
  solid: boolean;
  perTeam?: number;
  rules?: Partial<SimRules>;
}

export interface CrowdResult {
  /** Bot-seconds stuck, and bot-seconds spent finding a way. */
  totalStuck: number;
  navigating: number;
  /** The longest time one bot stayed stuck (s), and which. */
  longest: number;
  longestBot: number;
  deaths: number;
  /** Where the stuck time was spent (tile, bot-seconds), most first. */
  spots: { x: number; y: number; seconds: number }[];
  /** Least distance between two living soldiers' centres seen (m). */
  closest: number;
  /** Bot-seconds stuck with another living soldier touching it (a body in the way), and stuck episodes. */
  bodyStuck: number;
  episodes: number;
  /** Bot-seconds a bot finding its way spent touching another living soldier (bumping). */
  contact: number;
  /** Every stuck stretch: who, where, when it began (s), how long, and the nearest living soldier then (m). */
  stretches: Stretch[];
}

export interface Stretch {
  bot: number;
  x: number;
  y: number;
  at: number;
  seconds: number;
  nearest: number;
}

/** A stretch with another soldier this close as it began (m, centre to centre) counts as held up by a body. */
export const BODY_NEAR = 1;

export function crowdRun(mapId: string, o: CrowdOptions): CrowdResult {
  const sim = new Sim(parseMap(mapById(mapId)), { seed: o.seed, rules: { solidSoldiers: o.solid, ...o.rules } });
  const perTeam = o.perTeam ?? 5;
  for (let i = 0; i < perTeam; i++) {
    sim.addSoldier({ name: `a${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `b${i}`, team: 1, isBot: true });
  }
  let deaths = 0;
  sim.events.on("death", (e) => {
    if (e.victimKind === "soldier") deaths++;
  });
  const window = Math.round(STUCK.window * TICK_RATE);
  const trail = new Map<number, { x: number; y: number; nav: boolean }[]>(sim.state.soldiers.map((s) => [s.id, []]));
  const run = new Map<number, number>();
  const spots = new Map<string, number>();
  let totalStuck = 0;
  let navigating = 0;
  let longest = 0;
  let longestBot = -1;
  let closest = Infinity;
  let bodyStuck = 0;
  let episodes = 0;
  let contact = 0;
  const stretches: Stretch[] = [];
  const open = new Map<number, Stretch>();
  const none = new Map();
  const ticks = Math.round((o.minutes * 60) / TICK_DT);
  for (let t = 1; t <= ticks; t++) {
    sim.step(none);
    // Bodies on foot (a vehicle's crew sits closer together than two soldiers could stand: sim/vehicles/).
    const living = sim.state.soldiers.filter((s) => s.alive && s.seat < 0);
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) closest = Math.min(closest, Math.hypot(living[i]!.x - living[j]!.x, living[i]!.y - living[j]!.y));
    }
    for (const s of sim.state.soldiers) {
      const b = s.bot!;
      const list = trail.get(s.id)!;
      const lead = leadOf(b.memory);
      const looking = b.mode === "search" && lead !== null && Math.hypot(lead.x - s.x, lead.y - s.y) <= NAV.arrive + 0.3;
      // Manning a gun (sim/seats/) is no walk: it stands where its seat is.
      const nav = s.alive && s.seat < 0 && (b.mode === "patrol" || (b.mode === "search" && !looking));
      list.push({ x: s.x, y: s.y, nav });
      if (list.length > window + 1) list.shift();
      if (!nav) {
        run.set(s.id, 0);
        open.delete(s.id);
        continue;
      }
      navigating += TICK_DT;
      if (living.some((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < spacing(s, o) + 0.02)) contact += TICK_DT;
      const then = list[0]!;
      const stuck = list.length > window && list.every((p) => p.nav) && Math.hypot(s.x - then.x, s.y - then.y) < STUCK.progress;
      if (!stuck) {
        run.set(s.id, 0);
        open.delete(s.id);
        continue;
      }
      // The window's second counts from its start: the first stuck tick adds the whole window.
      const r = (run.get(s.id) ?? 0) === 0 ? STUCK.window : (run.get(s.id) ?? 0) + TICK_DT;
      const add = r === STUCK.window ? STUCK.window : TICK_DT;
      run.set(s.id, r);
      totalStuck += add;
      if (r === STUCK.window) {
        episodes++;
        const nearest = Math.min(Infinity, ...living.filter((o) => o !== s).map((o) => Math.hypot(o.x - s.x, o.y - s.y)));
        const e = { bot: s.id, x: s.x, y: s.y, at: t * TICK_DT - STUCK.window, seconds: r, nearest };
        open.set(s.id, e);
        stretches.push(e);
      } else {
        const e = open.get(s.id);
        if (e) e.seconds = r;
      }
      if (living.some((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < spacing(s, o) + 0.15)) bodyStuck += add;
      const key = `${Math.floor(s.x)},${Math.floor(s.y)}`;
      spots.set(key, (spots.get(key) ?? 0) + add);
      if (r > longest) {
        longest = r;
        longestBot = s.id;
      }
    }
  }
  const list = [...spots].map(([k, seconds]) => {
    const [x, y] = k.split(",").map(Number) as [number, number];
    return { x, y, seconds };
  });
  list.sort((a, b) => b.seconds - a.seconds);
  return { totalStuck, navigating, longest, longestBot, deaths, spots: list, closest, bodyStuck, episodes, contact, stretches };
}
