/**
 * Beacon through whole bot matches (five a side, the beacon brain) on each of its maps, at Normal and at Hard: every
 * tick held to the match's invariants (sim/beacon/invariants.ts) and to one more — no score ever falls inside a match —;
 * and the match plays as it should: it ends, both teams score, the ring is contested, the light moves on, and no bot is
 * stuck (alive, out of a fight, far from where it means to be and not moving) or circles the light (out of a fight
 * near a lit ring, walking and walking, never at its spot).
 */
import { describe, expect, test } from "bun:test";
import { DUST_STRIKE } from "../src/maps/dust-strike";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { beaconProblems } from "../src/sim/beacon/invariants";
import { beaconOf } from "../src/sim/beacon/state";
import { BEACON_MODE } from "../src/sim/beacon/types";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { MATCH } from "../src/sim/teams/match";
import { TICK_DT } from "../src/sim/types";

/** How a bot is watched: a sample every half second, judged over 20 s. */
const WATCH = { every: 0.5, window: 20, stillMove: 1.5, farFromSpot: 4, circleNear: 12, circleWalk: 25, circleSpot: 1.5 } as const;

interface Sample {
  x: number;
  y: number;
  calm: boolean;
  /** Its mind's spot and hold point, and the light's spot then. */
  spot: number;
  light: number;
  hx: number;
  hy: number;
}

interface Tally {
  ended: boolean;
  by: string;
  scores: number[];
  contests: number;
  lights: number;
  deaths: number;
  stuck: string[];
  circling: string[];
  seconds: number;
}

/** A bot is calm when it is out of a fight, alive and on its feet (not seated). */
const calm = (s: Soldier): boolean => s.alive && s.seat < 0 && s.bot?.mode === "patrol";

function judge(name: string, samples: readonly Sample[], ringAt: (spot: number) => { x: number; y: number } | null, out: Tally): void {
  const n = Math.round(WATCH.window / WATCH.every);
  if (samples.length < n) return;
  const w = samples.slice(-n);
  if (!w.every((p) => p.calm && p.spot >= 0 && p.spot === w[0]!.spot)) return;
  let walked = 0;
  for (let i = 1; i < w.length; i++) walked += Math.hypot(w[i]!.x - w[i - 1]!.x, w[i]!.y - w[i - 1]!.y);
  const first = w[0]!;
  const last = w[w.length - 1]!;
  const moved = Math.hypot(last.x - first.x, last.y - first.y);
  const away = Math.min(...w.map((p) => Math.hypot(p.hx - p.x, p.hy - p.y)));
  if (moved < WATCH.stillMove && walked < WATCH.stillMove * 2 && away > WATCH.farFromSpot) out.stuck.push(`${name} at (${last.x.toFixed(1)}, ${last.y.toFixed(1)}), ${away.toFixed(1)} m from its spot`);
  const ring = w.every((p) => p.light === first.spot) ? ringAt(first.spot) : null;
  if (ring && w.every((p) => Math.hypot(p.x - ring.x, p.y - ring.y) <= WATCH.circleNear) && walked > WATCH.circleWalk && away > WATCH.circleSpot) out.circling.push(`${name} near the light, ${walked.toFixed(0)} m walked`);
}

/** One whole match of `def`, ten bots at `difficulty`, seed `seed` (at most 13 sim minutes). */
function soak(def: MapDef, difficulty: string, seed: number): Tally {
  const sim = new Sim(parseMap(def), { seed, mode: BEACON_MODE, rules: { botDifficulty: difficulty } });
  for (let i = 0; i < 5; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
  }
  const tally: Tally = { ended: false, by: "", scores: [], contests: 0, lights: 0, deaths: 0, stuck: [], circling: [], seconds: 0 };
  sim.events.on("death", () => tally.deaths++);
  const samples = new Map<number, Sample[]>();
  const every = Math.round(WATCH.every / TICK_DT);
  const ringAt = (spot: number): { x: number; y: number } | null => {
    const e = sim.state.entities.find((x) => x.kind === "beacon" && (x as unknown as { spot: number }).spot === spot);
    return e ? { x: e.x, y: e.y } : null;
  };
  let was = sim.state.teams.map((t) => t.score);
  for (let t = 1; t <= Math.round((13 * 60) / TICK_DT); t++) {
    sim.step(new Map());
    const problems = beaconProblems(sim.state, sim.map.data);
    if (problems.length > 0) throw new Error(`seed ${seed}, tick ${sim.state.tick}: ${problems.join("; ")}`);
    const st = beaconOf(sim.state)!;
    const scores = sim.state.teams.map((x) => x.score);
    if (scores.some((v, i) => v < was[i]!)) throw new Error(`seed ${seed}, tick ${sim.state.tick}: a score fell (${was.join("-")} → ${scores.join("-")})`);
    was = scores;
    if (st.phase === MATCH.Over) {
      Object.assign(tally, { ended: true, by: st.endedBy, scores, contests: st.contests, lights: st.lights, seconds: st.endedAt - st.startedAt });
      break;
    }
    if (t % every !== 0) continue;
    for (const s of sim.state.soldiers) {
      const m = s.bot?.beacon;
      const list = samples.get(s.id) ?? [];
      list.push({ x: s.x, y: s.y, calm: calm(s), spot: m?.spot ?? -1, light: st.spot, hx: m?.x ?? s.x, hy: m?.y ?? s.y });
      if (list.length > 80) list.shift();
      samples.set(s.id, list);
      judge(s.name, list, ringAt, tally);
    }
  }
  return tally;
}

const CASES: readonly (readonly [MapDef, string, number])[] = [
  [DUST_YARD, "normal", 11],
  [DUST_YARD, "hard", 12],
  [DUST_STRIKE, "normal", 21],
  [DUST_STRIKE, "hard", 22],
  [DUST_VALLEY, "normal", 31],
  [DUST_VALLEY, "hard", 32],
];

describe("Beacon in whole bot matches", () => {
  for (const [def, difficulty, seed] of CASES) {
    test(
      `${def.name}, ${difficulty}: the match ends, both teams score, the ring is contested, the light moves — every tick sound, no bot stuck or circling`,
      () => {
        const t = soak(def, difficulty, seed);
        expect(t.ended).toBe(true);
        expect(t.scores.every((v) => v > 0)).toBe(true);
        expect(t.contests).toBeGreaterThanOrEqual(1);
        expect(t.lights).toBeGreaterThanOrEqual(3);
        expect(t.stuck).toEqual([]);
        expect(t.circling).toEqual([]);
      },
      120_000,
    );
  }
});
