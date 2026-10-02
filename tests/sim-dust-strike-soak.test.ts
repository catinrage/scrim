/**
 * Bot matches on Dust Strike (src/maps/dust-strike). Four simulated minutes of Team Deathmatch, five a side: nobody
 * stands idle for eight seconds (no body stuck in a corner, at a prop or in a doorway), nothing becomes NaN, people
 * die, both sides are seen on both sites, and a living bot is seen on every ground of the plan — the lanes are all
 * walked, the tunnels and the catwalk too. And eight minutes of Strike itself: rounds are played to their end, one
 * after another, and both sites are walked.
 */
import { describe, expect, test } from "bun:test";
import { AREAS, DUST_STRIKE, SITES, type AreaName, type SiteName } from "../src/maps/dust-strike";
import type { ItemId } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";

const MAP = parseMap(DUST_STRIKE);
/** What the bots carry: the rifles and an SMG a Strike side would buy. */
const PRIMARIES: readonly ItemId[] = ["ak47", "m4a4", "famas", "galil", "mp9"];
/** Sample every half second; a bot alive this long (s) must have moved a metre or fired. */
const SAMPLE = 32;
const WINDOW = 8;
const MINUTES = 4;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
const within = (p: { x: number; y: number }, r: Box): boolean => p.x >= r.x0 && p.x < r.x1 && p.y >= r.y0 && p.y < r.y1;

function finite(v: unknown, path: string, bad: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) bad.push(path);
  } else if (Array.isArray(v)) v.forEach((x, i) => finite(x, `${path}[${i}]`, bad));
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) finite(x, `${path}.${k}`, bad);
}

describe("a bot match on Dust Strike", () => {
  test(
    "four minutes of 5v5 Team Deathmatch: nobody stuck, no NaNs, deaths happen, both sites and every ground visited",
    () => {
      // No score or time limit: the match runs the whole four minutes.
      const sim = new Sim(MAP, { seed: 0x57a1c3, mode: "tdm", modeOptions: { scoreLimit: 0, timeLimit: 0 } });
      for (let i = 0; i < 5; i++) {
        sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true, primary: PRIMARIES[i]! });
        sim.addSoldier({ name: `task${i}`, team: 1, isBot: true, primary: PRIMARIES[(i + 2) % 5]! });
      }
      let deaths = 0;
      sim.events.on("death", (e) => {
        if (e.victimKind === "soldier") deaths++;
      });
      const since = new Map<number, { x: number; y: number; tick: number; shots: number }>();
      const stuck: string[] = [];
      const grounds = new Set<string>();
      const onSite: Record<SiteName, Set<number>> = { A: new Set(), B: new Set() };
      const none = new Map();
      const ticks = Math.round((MINUTES * 60) / TICK_DT);
      for (let t = 1; t <= ticks; t++) {
        sim.step(none);
        if (t % SAMPLE !== 0) continue;
        for (const s of sim.state.soldiers) {
          if (s.alive) {
            for (const name of Object.keys(AREAS) as AreaName[]) if (within(s, AREAS[name])) grounds.add(name);
            for (const name of Object.keys(SITES) as SiteName[]) if (within(s, SITES[name])) onSite[name].add(s.team);
          }
          const l = since.get(s.id);
          if (!s.alive || !l || Math.hypot(s.x - l.x, s.y - l.y) > 1 || s.shotCount !== l.shots || s.seat >= 0) {
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          } else if ((t - l.tick) * TICK_DT > WINDOW) {
            stuck.push(`${s.name} at ${s.x.toFixed(1)},${s.y.toFixed(1)} (${s.bot!.mode})`);
            since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount });
          }
        }
      }
      expect(stuck).toEqual([]);
      expect(deaths).toBeGreaterThan(40);
      const bad: string[] = [];
      finite(sim.state, "state", bad);
      expect(bad).toEqual([]);
      for (const s of sim.state.soldiers) expect(sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
      expect([[...onSite.A].sort(), [...onSite.B].sort()]).toEqual([[0, 1], [0, 1]]);
      expect(Object.keys(AREAS).filter((name) => !grounds.has(name))).toEqual([]);
    },
    60_000,
  );

  test(
    "eight minutes of Strike, five a side: rounds are played to their end one after another, both sites are walked, no NaNs, no debts",
    () => {
      // (A short freeze: the bots stand through it. Whether a bot may stand still in a round is its tactics' to say —
      // a defender holds a site — so nobody is held to moving here: the deathmatch above is the test of stuck bodies.)
      const sim = new Sim(MAP, { seed: 31, mode: STRIKE_MODE, modeOptions: { freezeTime: 3 } });
      for (let i = 0; i < 5; i++) {
        sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
        sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
      }
      const onSite: Record<SiteName, Set<number>> = { A: new Set(), B: new Set() };
      const phases = new Set<string>();
      let poorest = Infinity;
      const none = new Map();
      const ticks = Math.round((8 * 60) / TICK_DT);
      for (let t = 1; t <= ticks; t++) {
        sim.step(none);
        if (t % SAMPLE !== 0) continue;
        phases.add(strikeOf(sim.state)!.phase);
        for (const s of sim.state.soldiers) {
          poorest = Math.min(poorest, s.money);
          if (s.alive) for (const name of Object.keys(SITES) as SiteName[]) if (within(s, SITES[name])) onSite[name].add(s.team);
        }
      }
      expect(poorest).toBeGreaterThanOrEqual(0);
      const st = strikeOf(sim.state)!;
      // Rounds came and went: each a freeze, its play, its end — won by one side or the other, for a reason.
      for (const phase of [STRIKE_PHASE.Freeze, STRIKE_PHASE.Live, STRIKE_PHASE.Over]) expect({ phase, seen: phases.has(phase) }).toEqual({ phase, seen: true });
      expect(st.history.length).toBeGreaterThanOrEqual(5);
      expect(st.history.every((r) => r.reason !== "" && (r.team === 0 || r.team === 1))).toBe(true);
      expect(sim.state.teams[0]!.score + sim.state.teams[1]!.score).toBe(st.history.length);
      expect([[...onSite.A].sort(), [...onSite.B].sort()]).toEqual([[0, 1], [0, 1]]);
      const bad: string[] = [];
      finite(sim.state, "state", bad);
      expect(bad).toEqual([]);
      for (const s of sim.state.soldiers) expect(sim.map.isSolid(Math.floor(s.x), Math.floor(s.y))).toBe(false);
    },
    60_000,
  );
});
