import { describe, expect, test } from "bun:test";
import { CUE_INFO, makeCue } from "../src/audio/cues";
import { MAX_BATCH, RepeatGate, TickClock } from "../src/audio/timing";
import { TICK_DT } from "../src/sim/types";

describe("tick clock: events keep their place within a frame's ticks", () => {
  test("before the first frame, and for the first tick after a frame, an event plays at once", () => {
    const c = new TickClock();
    expect(c.offset(5)).toBe(0);
    c.mark(1);
    expect(c.offset(1 + TICK_DT)).toBeCloseTo(0, 9);
  });

  test("a second tick in the same frame plays one tick later (auto fire keeps its rhythm)", () => {
    const c = new TickClock();
    c.mark(2);
    expect(c.offset(2 + 2 * TICK_DT)).toBeCloseTo(TICK_DT, 9);
  });

  test("ticks caught up after a hitch spread over the time they stand for", () => {
    const c = new TickClock();
    c.mark(3);
    const offsets = [1, 2, 3, 4, 5, 6].map((k) => c.offset(3 + k * TICK_DT));
    offsets.forEach((o, i) => expect(o).toBeCloseTo(i * TICK_DT, 9));
  });

  test("a restart (sim time back to 0) plays at once; a runaway batch is capped", () => {
    const c = new TickClock();
    c.mark(40);
    expect(c.offset(0)).toBe(0);
    expect(c.offset(40 + 10)).toBe(MAX_BATCH);
    c.reset();
    expect(c.offset(99)).toBe(0);
  });
});

describe("repeat gate: repeats within a cue's gap merge, measured in sim time", () => {
  const hit = makeCue("bodyHit", 0, 0, { weapon: "scattergun" });
  const marker = makeCue("hitMarker", 0, 0, { positional: false, variant: "hit" });
  const kill = makeCue("hitMarker", 0, 0, { positional: false, variant: "kill" });

  test("twelve pellets on one tick make one body slap; a later hit sounds again", () => {
    const g = new RepeatGate();
    let n = 0;
    for (let i = 0; i < 12; i++) if (g.pass(hit, 10)) n++;
    expect(n).toBe(1);
    expect(g.pass(hit, 10 + CUE_INFO.bodyHit.gap! + 1e-6)).toBe(true);
  });

  test("cues without a gap always pass; names are independent", () => {
    const g = new RepeatGate();
    const shot = makeCue("shot", 0, 0, { weapon: "carbine" });
    expect(g.pass(shot, 1)).toBe(true);
    expect(g.pass(shot, 1)).toBe(true);
    expect(g.pass(hit, 1)).toBe(true);
    expect(g.pass(marker, 1)).toBe(true);
  });

  test("the kill tick is never merged away: the killing pellet of a Scattergun blast is heard", () => {
    const g = new RepeatGate();
    expect(g.pass(marker, 5)).toBe(true);
    expect(g.pass(marker, 5)).toBe(false);
    expect(g.pass(kill, 5)).toBe(true);
    // …and a second kill in the same blast (two bodies) is still one kill tick.
    expect(g.pass(kill, 5)).toBe(false);
  });

  test("a restart (sim time going back) and reset() open the gate", () => {
    const g = new RepeatGate();
    expect(g.pass(hit, 30)).toBe(true);
    expect(g.pass(hit, 0)).toBe(true);
    expect(g.pass(hit, 0)).toBe(false);
    g.reset();
    expect(g.pass(hit, 0)).toBe(true);
  });
});
