/**
 * Sound through a linked pair of portals (audio/portal-hearing.ts): a sound in
 * front of the far end is heard by an ear in front of the near end from
 * behind the near end's face — where the pair shows it — and not from behind
 * either end, nor with no pair. Blue is on W1's north face (the line y 4,
 * facing −y) and orange on W2's west face (x 24, facing −x): W1 walls the
 * direct way off between the yard's north side and its east.
 */
import { describe, expect, test } from "bun:test";
import { heardThrough } from "../src/audio/portal-hearing";
import { clearLine } from "../src/sim/los";
import { TILES_ONLY } from "../src/sim/hitscan";
import { links } from "../src/sim/portals/transit";
import { Sim } from "../src/sim/sim";
import { EYE_HEIGHT } from "../src/sim/types";
import { openPortal, PORTAL_YARD } from "./portal-fixtures";

const yard = (): Sim => new Sim(PORTAL_YARD, { seed: 3, rules: { botsAi: false } });
const pair = (sim: Sim): void => {
  openPortal(sim, 1, 0, 8, 4, 0, -1, 4, 12);
  openPortal(sim, 1, 1, 24, 11, -1, 0, 8, 15);
};

describe("sound through a pair", () => {
  test("a sound in front of orange reaches an ear north of W1 from behind blue's face, the way through", () => {
    const sim = yard();
    pair(sim);
    // The direct way is walled off by W1.
    expect(clearLine(sim.map, 8, 2, EYE_HEIGHT, 22, 11, 1, TILES_ONLY)).toBe(false);
    const at = { x: 0, y: 0 };
    expect(heardThrough(sim.map, links(sim.world), 8, 2, 22, 11, 1, at)).toBe(true);
    // 2 m out from orange is 2 m behind blue: 4 m from the ear (the walled-off direct way is 16.6 m).
    expect(at.x).toBeCloseTo(8, 6);
    expect(at.y).toBeCloseTo(6, 6);
  });

  test("not from behind the far end, nor to an ear behind the near end, nor with no pair", () => {
    const sim = yard();
    const at = { x: 0, y: 0 };
    expect(heardThrough(sim.map, links(sim.world), 8, 2, 22, 11, 1, at)).toBe(false);
    pair(sim);
    const pairs = links(sim.world);
    expect(heardThrough(sim.map, pairs, 8, 2, 26, 11, 1, at)).toBe(false);
    expect(heardThrough(sim.map, pairs, 8, 7, 22, 11, 1, at)).toBe(false);
  });
});
