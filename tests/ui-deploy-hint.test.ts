/**
 * The HUD's hint with a deployable up in hand (ui/deploy-hint.ts): nothing
 * where it may go; "Too close to another mine" within a mine's spacing of
 * another; no wall in reach for a tripwire; nothing for anything else in hand.
 */
import { describe, expect, test } from "bun:test";
import { MINE } from "../src/sim/deployables/mine";
import { deployHint } from "../src/ui/deploy-hint";
import { addAt, rangeSim } from "./sim-fixtures";

function holding(item: string, x: number, y: number, aim = 0) {
  const sim = rangeSim();
  const s = addAt(sim, x, y, { aim });
  sim.give(s.id, item);
  s.hand = s.items.find((i) => i.def === item)!.uid;
  s.drawTimer = 0;
  return { sim, s };
}

describe("the deploy hint", () => {
  test("none where it may go; too close to another mine within its spacing", () => {
    const { sim, s } = holding("ap-mine", 10, 4.5);
    expect(deployHint(sim, s)).toBe("");
    MINE.deploy!(sim, s, "ap-mine", { x: 11.5, y: 4.5, z: 0, angle: 0 });
    expect(deployHint(sim, s)).toBe("Too close to another mine");
    s.aim = Math.PI;
    expect(deployHint(sim, s)).toBe("");
  });

  test("a tripwire with no wall in reach says so; with one ahead, nothing", () => {
    const { sim, s } = holding("tripwire", 10, 4.5, 0);
    expect(deployHint(sim, s)).toMatch(/No wall in reach/);
    s.y = 7.2;
    s.aim = Math.PI / 2;
    expect(deployHint(sim, s)).toBe("");
  });

  test("nothing with a gun in hand", () => {
    const sim = rangeSim();
    const s = addAt(sim, 10, 4.5, { primary: "carbine" });
    expect(deployHint(sim, s)).toBe("");
  });
});
