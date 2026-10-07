/**
 * Whole bot nights of Nightfall (sim/teams/mode-nightfall.ts; the bots: sim/nightfall/bots/), on the Depot and on Dust
 * Yard, at Normal and at Hard: every night ends — at dawn or with the last survivor's fall —, both sides win some, the
 * Hollow wake and the fallen rise, the survivors strike their flares, the Hollow cut the Depot's power and the
 * survivors put it back; every tick holds the night's invariants (sim/nightfall/invariants.ts); and no bot stands
 * stuck — not moving a metre in WINDOW s while its mind sends it more than AWAY m off, out of a fight and not held.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { parseMap } from "../src/sim/map-parser";
import type { MapData } from "../src/sim/map-types";
import { nightfallProblems } from "../src/sim/nightfall/invariants";
import { NIGHTFALL_RESULT } from "../src/sim/nightfall/types";
import { isHeld } from "../src/sim/damage/status";
import { TICK_DT } from "../src/sim/types";
import { DEPOT_MAP, night, nightSim } from "./nightfall-fixtures";

const YARD = parseMap(DUST_YARD);
/** Sampled every half second; a bot this long (s) in one place, bound elsewhere, is stuck. */
const SAMPLE = 32;
const WINDOW = 12;
const AWAY = 2;

interface Night {
  readonly label: string;
  readonly result: string;
  readonly turns: number;
  readonly flares: number;
  readonly cuts: number;
  readonly fixes: number;
  readonly problems: readonly string[];
  readonly stuck: readonly string[];
}

/** One whole night of eight survivor bots on `map` at `difficulty`. */
function play(label: string, map: MapData, difficulty: string, seed: number): Night {
  const sim = nightSim({ seed, ai: true, difficulty, map, options: { intermission: 0 } });
  let flares = 0;
  let cuts = 0;
  let fixes = 0;
  sim.events.on("throw", (e) => {
    if (e.kind === "flare") flares++;
  });
  sim.events.on("lamp", (e) => {
    if (e.on) fixes++;
    else cuts++;
  });
  const problems: string[] = [];
  const stuck: string[] = [];
  const since = new Map<number, { x: number; y: number; t: number }>();
  const none = new Map();
  while (night(sim).result === NIGHTFALL_RESULT.Playing && sim.state.time < 430) {
    sim.step(none);
    const wrong = nightfallProblems(sim.state);
    if (wrong.length > 0 && problems.length < 5) problems.push(`tick ${sim.state.tick}: ${wrong.join("; ")}`);
    if (sim.state.tick % SAMPLE !== 0) continue;
    for (const s of sim.state.soldiers) {
      const m = s.bot?.nightfall;
      const l = since.get(s.id);
      const settled = !m || Math.hypot(s.x - m.x, s.y - m.y) <= AWAY;
      if (!s.alive || !l || Math.hypot(s.x - l.x, s.y - l.y) > 1 || settled || s.bot?.mode === "engage" || s.busy || isHeld(s)) since.set(s.id, { x: s.x, y: s.y, t: sim.state.time });
      else if (sim.state.time - l.t > WINDOW) {
        stuck.push(`${label}: ${s.name} (team ${s.team}) at ${s.x.toFixed(1)},${s.y.toFixed(1)} bound for ${m.x.toFixed(1)},${m.y.toFixed(1)} (${s.bot?.mode})`);
        since.set(s.id, { x: s.x, y: s.y, t: sim.state.time });
      }
    }
  }
  const st = night(sim);
  return { label, result: st.result, turns: st.turns.length, flares, cuts, fixes, problems, stuck };
}

describe("whole bot nights", () => {
  test(
    "on the Depot and Dust Yard, at Normal and Hard: every night ends, both sides win some, every tick is sound, nobody stuck",
    () => {
      const nights = [
        play("depot normal 7", DEPOT_MAP, "normal", 7),
        play("depot normal 1", DEPOT_MAP, "normal", 1),
        play("depot hard 4", DEPOT_MAP, "hard", 4),
        play("depot hard 7", DEPOT_MAP, "hard", 7),
        play("yard normal 5", YARD, "normal", 5),
        play("yard normal 1", YARD, "normal", 1),
        play("yard hard 2", YARD, "hard", 2),
        play("yard hard 3", YARD, "hard", 3),
      ];
      // Every night ends: at dawn, or with the last survivor's fall.
      expect(nights.map((n) => [n.label, n.result !== NIGHTFALL_RESULT.Playing])).toEqual(nights.map((n) => [n.label, true]));
      // Both sides win some.
      const fallen = nights.filter((n) => n.result === NIGHTFALL_RESULT.Fallen).length;
      expect(fallen).toBeGreaterThanOrEqual(2);
      expect(nights.length - fallen).toBeGreaterThanOrEqual(2);
      // The Hollow wake in every night; the fallen rise in some. (Since the flashlight shines from the shoulder, its
      // soft cone the dark rule's too, a little fewer: over 24 nights the fallen rose in 9 where they had in 12.)
      expect(nights.every((n) => n.turns >= 1)).toBe(true);
      expect(nights.filter((n) => n.turns >= 2).length).toBeGreaterThanOrEqual(3);
      // The survivors strike their flares; on the Depot the Hollow cut the power and the survivors put it back.
      expect(nights.reduce((a, n) => a + n.flares, 0)).toBeGreaterThan(8);
      const depot = nights.filter((n) => n.label.startsWith("depot"));
      expect(depot.reduce((a, n) => a + n.cuts, 0)).toBeGreaterThan(4);
      expect(depot.reduce((a, n) => a + n.fixes, 0)).toBeGreaterThan(2);
      expect(nights.flatMap((n) => n.problems)).toEqual([]);
      expect(nights.flatMap((n) => n.stuck)).toEqual([]);
    },
    240_000,
  );
});
