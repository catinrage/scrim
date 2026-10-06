/**
 * The binoculars (sim/content/binoculars.ts): the sniper scope's view with nothing to shoot — Alt steps through the
 * scopes' two levels and off, the screen is pushed along the aim exactly as a scoped sniper's (the same sight and fog
 * rules: sim/perception/screen.ts), looking through them slows a soldier to a walk, the hands are full (no round
 * leaves them), and a switch lowers them. Offered with the gear in the sandbox's Give list.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { playerScreen } from "../src/sim/perception";
import { held } from "../src/sim/items/inventory";
import { load } from "../src/sim/items/weight";
import { familyOf } from "../src/ui/give-picker";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";

/** A soldier on the range facing east with `item` in hand (ready). */
function holding(item: string) {
  const sim = rangeSim();
  const s = addAt(sim, 5.5, 4.5);
  arm(sim, s, item);
  return { sim, s };
}

/** Press Alt once (and let go). */
const alt = (sim: ReturnType<typeof rangeSim>, id: number) => runTicks(sim, 2, (k) => new Map([[id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));

describe("the binoculars", () => {
  test("held gear with a scope's zoom and nothing to fire, in the kit pouch, listed with the gear", () => {
    const def = ITEMS.get("binoculars");
    expect([def.name, def.category, def.fire, def.alt]).toEqual(["Binoculars", "consumable", undefined, { kind: "zoom", levels: 2, speed: 0.4 }]);
    expect(familyOf(def)).toBe("Equipment");
  });

  test("Alt steps through the scopes' levels, 1, 2, off, as a sniper's scope does", () => {
    for (const id of ["binoculars", "awp"]) {
      const { sim, s } = holding(id);
      const levels: number[] = [];
      for (let i = 0; i < 3; i++) {
        alt(sim, s.id);
        levels.push(s.scope);
      }
      expect({ id, levels }).toEqual({ id, levels: [1, 2, 0] });
    }
  });

  test("they see as far as a sniper's scope: at each level the screen is pushed along the aim exactly as far", () => {
    const glass = holding("binoculars");
    const awp = holding("awp");
    const bare = playerScreen(glass.sim, glass.s, { x: 0, y: 0, halfWidth: 0, halfHeight: 0 });
    for (const level of [1, 2]) {
      alt(glass.sim, glass.s.id);
      alt(awp.sim, awp.s.id);
      const seen = playerScreen(glass.sim, glass.s);
      expect({ level, scope: glass.s.scope, screen: seen }).toEqual({ level, scope: level, screen: playerScreen(awp.sim, awp.s) });
      expect(seen.x).toBeGreaterThan(bare.x + 5);
      expect(seen.halfWidth).toBe(bare.halfWidth);
    }
  });

  test("looking through them, a soldier walks slowly: 0.4 of its run speed (2 m/s), back to full once lowered", () => {
    const { sim, s } = holding("binoculars");
    const run = () => {
      runTicks(sim, 64, () => new Map([[s.id, cmd({ moveX: 1 })]]));
      return Math.hypot(s.vx, s.vy);
    };
    const free = run();
    expect(free).toBeCloseTo(5 * load(s), 3);
    alt(sim, s.id);
    expect(run()).toBeCloseTo(2 * load(s), 3);
    alt(sim, s.id);
    alt(sim, s.id);
    expect(s.scope).toBe(0);
    expect(run()).toBeCloseTo(free, 3);
  });

  test("the hands are full: Fire while looking through them fires nothing", () => {
    const { sim, s } = holding("binoculars");
    alt(sim, s.id);
    const log = runTicks(sim, 64, (i) => new Map([[s.id, cmd({ buttons: i % 2 === 0 ? BUTTON.Fire : 0 })]]));
    expect(of(log, "shot")).toHaveLength(0);
    expect(of(log, "bullet")).toHaveLength(0);
    expect(s.scope).toBe(1);
  });

  test("taking up another item lowers them", () => {
    const { sim, s } = holding("binoculars");
    alt(sim, s.id);
    expect(s.scope).toBe(1);
    runTicks(sim, 2, (k) => new Map([[s.id, cmd({ slot: k === 0 ? 0 : -1 })]]));
    expect(held(s)?.def).not.toBe("binoculars");
    expect(s.scope).toBe(0);
  });

  test("G drops them like a gun, scope lowered", () => {
    const { sim, s } = holding("binoculars");
    alt(sim, s.id);
    const log = runTicks(sim, 2, (k) => new Map([[s.id, cmd({ buttons: k === 0 ? BUTTON.Drop : 0 })]]));
    expect(s.items.some((it) => it.def === "binoculars")).toBe(false);
    expect(s.scope).toBe(0);
    expect(of(log, "drop").some((e) => e.weapon === "binoculars")).toBe(true);
  });
});
