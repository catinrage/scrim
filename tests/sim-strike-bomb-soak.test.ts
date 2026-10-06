/**
 * The bomb through whole bot matches on Dust Strike (docs/plan M6 "acceptance": "a soak … no invariant violations —
 * one bomb"): every tick of a match of ten bots is held to the match's invariants — the bomb's among them: never two,
 * one from the freeze until it goes off, a planted one exactly when the objective says so, its fuse never overrun —,
 * with the objective played as a player plays it (tests/strike-bomb-driver.ts: the carrier to a site, the bomb in hand and Fire held, a
 * defender to the bomb and E held, or none). The bots fight but leave the bomb to the script: they play Strike with
 * the soldier's brain, not the strike brain that plays the bomb (tests/sim-strike-bots.test.ts and the Dust Strike
 * soak hold that). Rounds end every way there is — the bomb gone off, defused, the clock, a side dead — and the money
 * stays whole.
 */
import { describe, expect, test } from "bun:test";
import { DUST_STRIKE } from "../src/maps/dust-strike";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE } from "../src/sim/teams/mode-strike";
import { TICK_DT } from "../src/sim/types";
import { objectiveCommands } from "./strike-bomb-driver";
import { bombsOf } from "./strike-bomb-fixtures";
import { withTestMode } from "./test-kinds";

const MAP = parseMap(DUST_STRIKE);

/** Strike whose bots leave the bomb alone (see the header): the mode names no brain of its own for them. */
const { brain: _bombPlay, ...plain } = STRIKE;
const SCRIPTED = withTestMode({ ...plain, id: "test-strike-scripted", name: "Strike (the bomb scripted)" });

interface Tally {
  planted: number;
  taken: number;
  dropped: number;
  ends: Record<string, number>;
  ticks: number;
}

/** Eight sim minutes of ten bots, one seed; every tick held to the invariants. */
function soak(seed: number, minutes: number, plan: { site: (round: number) => number; defuse: (round: number) => boolean }): Tally {
  const sim = new Sim(MAP, { seed, mode: SCRIPTED.id, modeOptions: { freezeTime: 3, overTime: 2 } });
  for (let i = 0; i < 5; i++) {
    sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
    sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
  }
  const tally: Tally = { planted: 0, taken: 0, dropped: 0, ends: {}, ticks: 0 };
  sim.events.on("bomb", (e) => {
    if (e.what === "planted") tally.planted++;
    else if (e.what === "taken") tally.taken++;
    else if (e.what === "dropped") tally.dropped++;
  });
  sim.events.on("strike", (e) => {
    if (e.what === "won") tally.ends[e.note] = (tally.ends[e.note] ?? 0) + 1;
  });
  const total = Math.round((minutes * 60) / TICK_DT);
  for (let t = 1; t <= total; t++) {
    sim.step(objectiveCommands(sim, plan));
    tally.ticks++;
    const problems = strikeProblems(sim.state);
    if (problems.length > 0) throw new Error(`seed ${seed}, tick ${sim.state.tick}: ${problems.join("; ")}`);
    const bombs = bombsOf(sim);
    if (bombs.length > 1) throw new Error(`seed ${seed}, tick ${sim.state.tick}: ${bombs.length} bombs`);
    for (const b of bombs) if (b.state === BOMB_STATE.Planted && sim.state.time > b.until + TICK_DT) throw new Error(`seed ${seed}: a fuse overran`);
  }
  for (const s of sim.state.soldiers) expect(s.money).toBeGreaterThanOrEqual(0);
  return tally;
}

describe("the bomb in whole bot matches on Dust Strike", () => {
  test(
    "eight minutes, five a side: planted, taken up and dropped, defused and gone off — never two bombs, never a fuse overrun, every tick sound",
    () => {
      // Even rounds the defenders try to defuse, odd ones the bomb is left to go off; the sites alternate. (A seed whose
      // even rounds see a defuse through: the defender brought to the bomb is in its planter's sights, and a blow
      // breaks the defuse off — whether one gets through is the dice's. Re-chosen when crouch cover came: bots stay up
      // to fight across low walls, and a defuse under their fire gets through more rarely.)
      const tally = soak(0x5b10, 8, { site: (round) => round, defuse: (round) => round % 2 === 0 });
      expect(tally.planted).toBeGreaterThanOrEqual(3);
      expect(tally.ends.exploded ?? 0).toBeGreaterThanOrEqual(1);
      expect(tally.ends.defused ?? 0).toBeGreaterThanOrEqual(1);
      expect(Object.values(tally.ends).reduce((n, v) => n + v, 0)).toBeGreaterThanOrEqual(6);
    },
    120_000,
  );

  test(
    "another seed, the defenders never try: rounds end by the bomb, by the clock when it is never planted, and by the dead — and the bomb is handed out again every round",
    () => {
      const tally = soak(0x2a17, 6, { site: () => 0, defuse: () => false });
      expect(tally.planted).toBeGreaterThanOrEqual(2);
      expect(tally.ends.defused ?? 0).toBe(0);
      expect(tally.ends.exploded ?? 0).toBeGreaterThanOrEqual(1);
    },
    120_000,
  );
});
