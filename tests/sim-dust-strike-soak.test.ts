/**
 * Bot matches on Dust Strike (src/maps/dust-strike). Four simulated minutes of Team Deathmatch, five a side: nobody
 * stands idle for eight seconds (no body stuck in a corner, at a prop or in a doorway), nothing becomes NaN, people
 * die, both sides are seen on both sites, and a living bot is seen on every ground of the plan — the lanes are all
 * walked, the tunnels and the catwalk too. And eight minutes of Strike itself: rounds are played to their end, one
 * after another, and both sites are walked. And whole matches of Strike: the bots play the bomb (sim/strike/bot-*.ts)
 * — it is planted in most rounds the attackers live through, defused now and then and gone off now and then —, nobody
 * is stuck or idles on the bomb, and the match's invariants hold every tick.
 */
import { describe, expect, test } from "bun:test";
import { AREAS, DUST_STRIKE, SITES, type AreaName, type SiteName } from "../src/maps/dust-strike";
import type { ItemId } from "../src/sim/items/types";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { BOMB } from "../src/sim/strike/bomb";
import { BOMB_STATE, DEFUSE_BOMB } from "../src/sim/strike/bomb-types";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_SIDE } from "../src/sim/strike/map";
import { sideOf, strikeOf } from "../src/sim/strike/state";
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
      const { sim, onSite, phases, poorest } = strikeMatch(31, 8, "normal");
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

  test(
    "whole bot matches of Strike play the bomb: planted in most rounds the attackers live through, defused and gone off, nobody stuck, nobody idle on the bomb, every tick sound",
    () => {
      // Two matches, at two difficulties: what they did between them.
      const matches = [strikeMatch(31, 8, "normal"), strikeMatch(0x5d1e, 8, "hard")];
      const rounds = matches.flatMap((m) => m.rounds);
      const lived = rounds.filter((r) => r.planted || r.attackersLeft > 0);
      const planted = lived.filter((r) => r.planted);
      const ends = (reason: string): number => rounds.filter((r) => r.reason === reason).length;
      expect(rounds.length).toBeGreaterThanOrEqual(14);
      expect(planted.length / lived.length).toBeGreaterThanOrEqual(0.7);
      expect(ends("defused")).toBeGreaterThanOrEqual(1);
      expect(ends("exploded")).toBeGreaterThanOrEqual(1);
      expect(matches.flatMap((m) => m.problems)).toEqual([]);
      expect(matches.flatMap((m) => m.stuck)).toEqual([]);
      expect(matches.flatMap((m) => m.idle)).toEqual([]);
    },
    90_000,
  );
});

/** One round of a Strike match, as it went. */
interface Round {
  readonly planted: boolean;
  readonly reason: string;
  readonly attackersLeft: number;
}

/**
 * A match of Strike on Dust Strike, ten bots at `difficulty`, for `minutes`, every tick held to the match's invariants
 * (sim/strike/invariants.ts). Sampled every half second, while a round is live:
 *
 * - **stuck**: a bot that has not moved a metre nor fired for WINDOW s, though its mind sends it more than STUCK_AWAY
 *   m off and has not changed where (a bot holding a spot, or standing out of a blast where it is, stands by choice);
 * - **idle on the bomb**: a bot standing within ON_BOMB m of a planted bomb for IDLE s, not defusing, not fighting.
 */
function strikeMatch(seed: number, minutes: number, difficulty: string) {
  // (A short freeze: the bots stand through it.)
  const sim = new Sim(MAP, { seed, mode: STRIKE_MODE, modeOptions: { freezeTime: 3, overTime: 2 }, rules: { botDifficulty: difficulty } });
  for (let i = 0; i < 5; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
  }
  const onSite: Record<SiteName, Set<number>> = { A: new Set(), B: new Set() };
  const phases = new Set<string>();
  let poorest = Infinity;
  const rounds: Round[] = [];
  const problems: string[] = [];
  const stuck: string[] = [];
  const idle: string[] = [];
  let planted = false;
  sim.events.on("bomb", (e) => {
    if (e.what === "planted") planted = true;
  });
  sim.events.on("strike", (e) => {
    if (e.what !== "won") return;
    const attackersLeft = sim.state.soldiers.filter((s) => s.alive && sideOf(sim.state, s.team) === STRIKE_SIDE.Attackers).length;
    rounds.push({ planted, reason: e.note, attackersLeft });
    planted = false;
  });
  const since = new Map<number, { x: number; y: number; tick: number; shots: number; mx: number; my: number }>();
  const near = new Map<number, number>();
  const none = new Map();
  const ticks = Math.round((minutes * 60) / TICK_DT);
  for (let t = 1; t <= ticks; t++) {
    sim.step(none);
    const wrong = strikeProblems(sim.state);
    if (wrong.length > 0 && problems.length < 5) problems.push(`tick ${sim.state.tick}: ${wrong.join("; ")}`);
    if (t % SAMPLE !== 0) continue;
    const st = strikeOf(sim.state)!;
    phases.add(st.phase);
    const live = st.phase === STRIKE_PHASE.Live;
    const bomb = sim.world.all(BOMB).find((e) => e.state === BOMB_STATE.Planted);
    for (const s of sim.state.soldiers) {
      poorest = Math.min(poorest, s.money);
      if (s.alive) for (const name of Object.keys(SITES) as SiteName[]) if (within(s, SITES[name])) onSite[name].add(s.team);
      const m = s.bot?.strike;
      const l = since.get(s.id);
      const moved = !l || Math.hypot(s.x - l.x, s.y - l.y) > 1 || s.shotCount !== l.shots || l.mx !== m?.x || l.my !== m?.y;
      if (!live || !s.alive || !m || s.busy || moved) since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount, mx: m?.x ?? -1, my: m?.y ?? -1 });
      else if ((t - l.tick) * TICK_DT > WINDOW && Math.hypot(s.x - m.x, s.y - m.y) > STUCK_AWAY) {
        stuck.push(`seed ${seed}: ${s.name} at ${s.x.toFixed(1)},${s.y.toFixed(1)} bound for ${m.x.toFixed(1)},${m.y.toFixed(1)} (${s.bot!.mode}, ${m.role})`);
        since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount, mx: m.x, my: m.y });
      }
      const idling = live && bomb && s.alive && s.busy?.what !== DEFUSE_BOMB && s.bot?.mode !== "engage" && Math.hypot(s.x - bomb.x, s.y - bomb.y) < ON_BOMB;
      const n = idling ? (near.get(s.id) ?? 0) + SAMPLE * TICK_DT : 0;
      near.set(s.id, n);
      if (n > IDLE && n - SAMPLE * TICK_DT <= IDLE) idle.push(`seed ${seed}: ${s.name} by the bomb at ${s.x.toFixed(1)},${s.y.toFixed(1)} (${s.bot?.mode})`);
    }
  }
  return { sim, onSite, phases, poorest, rounds, problems, stuck, idle };
}

/** A bot bound this far off (m) must get there; one this near a planted bomb (m) this long (s), doing nothing about it, idles on it. */
const STUCK_AWAY = 2;
const ON_BOMB = 1.5;
const IDLE = 4;
