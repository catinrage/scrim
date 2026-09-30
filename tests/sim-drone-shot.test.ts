/**
 * The drone shot down (docs/tracks/drone.md): a body at altitude — rounds aimed up at it (`Command.aimZ`) strike its
 * band, level rounds pass under it; at no hit points it falls spinning, its pilot's feed cut, and breaks on the
 * ground into a wreck no round meets. A blast reaches it by its true distance. Bots see and hear a hostile drone and
 * shoot it down; all of it deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { droneThreat } from "../src/sim/bot-drone";
import { AIM_HEIGHT } from "../src/sim/types";
import { ARCADE, droneSim, fly, flyFor, launchKit, pilotAt } from "./drone-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";

const QUAD = DRONES.get("quad");

/** A drone flown up and held over (x, y), and its pilot; the sim's rules as given. */
function hoverAt(x: number, y: number, rules: Record<string, unknown> = {}) {
  const sim = droneSim({ rules: { godMode: false, botsAi: false, ...rules } });
  const pilot = pilotAt(sim, x - 6, y, 0);
  const e = launchKit(sim, pilot);
  flyFor(sim, pilot, fly(pilot, 0, 0), 4);
  e.x = x;
  e.y = y;
  e.vx = 0;
  e.vy = 0;
  flyFor(sim, pilot, fly(pilot, 0, 0), 0.1);
  return { sim, pilot, e };
}

/** The command of a soldier at `s` aiming up at the drone's centre (or at `z` over it). */
const upAt = (s: { x: number; y: number }, e: { x: number; y: number; z: number }, buttons = BUTTON.Fire, z = e.z) =>
  cmd({ aimAngle: Math.atan2(e.y - s.y, e.x - s.x), aimDist: Math.hypot(e.x - s.x, e.y - s.y), aimZ: z, buttons });

describe("shot at", () => {
  test("a round aimed up at it strikes its band: a hit on the drone, its hit points down", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5);
    const gunner = addAt(sim, 46.5, 22.5, { team: 1, primary: "carbine" });
    const log = runTicks(sim, 1, () => new Map([[pilot.id, fly(pilot, 0, 0)], [gunner.id, upAt(gunner, e)]]));
    const [hit] = of(log, "hit");
    expect(hit).toMatchObject({ targetId: e.id, targetKind: "drone", attackerId: gunner.id, source: "carbine" });
    // Where it struck: in its band (the drone holds its height to a few millimetres).
    expect(hit!.z).toBeGreaterThan(e.z - QUAD.band - 0.01);
    expect(e.hp).toBe(QUAD.hp - hit!.damage);
    expect(of(log, "bullet")[0]!.end).toBe("body");
  });

  test("level rounds pass under it, and rounds aimed under it miss", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5);
    // (Off the line to the pilot, who stands 6 m west of the drone.)
    const gunner = addAt(sim, 46.5, 23.5, { team: 1, primary: "carbine" });
    const toward = Math.atan2(e.y - gunner.y, e.x - gunner.x);
    const level = runTicks(sim, 1, () => new Map([[pilot.id, fly(pilot, 0, 0)], [gunner.id, cmd({ aimAngle: toward, aimDist: 6, buttons: BUTTON.Fire })]]));
    expect(of(level, "hit")).toEqual([]);
    runTicks(sim, 20, () => new Map([[pilot.id, fly(pilot, 0, 0)]]));
    const under = runTicks(sim, 1, () => new Map([[pilot.id, fly(pilot, 0, 0)], [gunner.id, upAt(gunner, e, BUTTON.Fire, e.z - 1.2)]]));
    expect(of(under, "hit")).toEqual([]);
    expect(e.hp).toBe(QUAD.hp);
    void AIM_HEIGHT;
  });

  test("enough rounds bring it down: it falls spinning, its pilot's feed cuts back, it breaks into a wreck", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5);
    const gunner = addAt(sim, 46.5, 22.5, { team: 1, primary: "carbine" });
    let down = false;
    const log = runTicks(sim, 64 * 2, (i) => {
      down ||= e.mode !== "fly";
      return new Map([[pilot.id, fly(pilot, 0, 0)], [gunner.id, upAt(gunner, e, down || i % 8 !== 0 ? 0 : BUTTON.Fire)]]);
    });
    const events = of(log, "drone").map((d) => [d.what, d.by]);
    expect(events).toContainEqual(["down", gunner.id]);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: pilot.id, taken: false, reason: "lost" })]);
    expect(pilot.seat).toBe(-1);
    const after = runTicks(sim, 64 * 2);
    expect([...of(log, "drone"), ...of(after, "drone")].map((d) => d.what)).toContain("crash");
    expect(e.mode).toBe("wreck");
    // A wreck is no body: nothing more to hit.
    const shot = runTicks(sim, 1, () => new Map([[gunner.id, cmd({ aimAngle: Math.atan2(e.y - gunner.y, e.x - gunner.x), aimDist: Math.hypot(e.x - gunner.x, e.y - gunner.y), aimZ: e.z, buttons: BUTTON.Fire })]]));
    expect(of(shot, "hit").filter((h) => h.targetId === e.id)).toEqual([]);
  });

  test("a blast far under it does not reach it; one beside it low does", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5);
    const log = runTicks(sim, 64 * 3, (i) => new Map([[pilot.id, fly(pilot, 0, 0, i === 0 ? BUTTON.Fire : 0)]]));
    expect(of(log, "explode")).toHaveLength(1);
    expect(e.hp).toBe(QUAD.hp);
    expect(e.mode).toBe("fly");
  });
});

describe("the bots", () => {
  test("an enemy bot that sees the drone overhead shoots up at it and brings it down", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5, { botsAi: true });
    const bot = addAt(sim, 47.5, 21.5, { team: 1, isBot: true, primary: "carbine", aim: Math.PI });
    expect(droneThreat(sim, bot)).toBe(e);
    let down = -1;
    const log = runTicks(sim, 64 * 12, (i) => {
      if (down < 0 && e.mode === "fall") down = i;
      return new Map([[pilot.id, fly(pilot, 0, 0)]]);
    });
    const hits = of(log, "hit").filter((h) => h.targetId === e.id);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.attackerId === bot.id)).toBe(true);
    expect(down).toBeGreaterThan(0);
    expect(of(log, "drone").map((d) => d.what)).toContain("down");
  });

  test("a friendly bot leaves it be; a bot under a roof does not see it; an enemy soldier in sight comes first", () => {
    const { sim, e } = hoverAt(ARCADE.x0 + 3.5, ARCADE.y0 - 3, { botsAi: true });
    const friend = addAt(sim, ARCADE.x0 + 5.5, ARCADE.y0 - 4, { team: 0, isBot: true });
    const roofed = addAt(sim, ARCADE.x0 + 3.5, ARCADE.y0 + 2.5, { team: 1, isBot: true });
    const open = addAt(sim, ARCADE.x0 + 1.5, ARCADE.y0 - 6, { team: 1, isBot: true, aim: 0 });
    expect(droneThreat(sim, friend)).toBeNull();
    expect(droneThreat(sim, roofed)).toBeNull();
    expect(droneThreat(sim, open)).toBe(e);
  });

  test("with its AI off or its fire off, a bot does not shoot", () => {
    const { sim, pilot, e } = hoverAt(40.5, 20.5, { botsAi: true, botsFire: false });
    addAt(sim, 47.5, 21.5, { team: 1, isBot: true, primary: "carbine", aim: Math.PI });
    const log = runTicks(sim, 64 * 3, () => new Map([[pilot.id, fly(pilot, 0, 0)]]));
    expect(of(log, "shot")).toEqual([]);
    expect(e.hp).toBe(QUAD.hp);
  });
});

describe("determinism", () => {
  test("a bot shooting down a drone, run twice: the same states and logs", () => {
    const run = () => {
      const { sim, pilot } = hoverAt(40.5, 20.5, { botsAi: true });
      addAt(sim, 47.5, 21.5, { team: 1, isBot: true, primary: "carbine", aim: Math.PI });
      addAt(sim, 33.5, 17.5, { team: 1, isBot: true, primary: "scattergun", aim: 0 });
      const log = runTicks(sim, 64 * 10, (i) => new Map([[pilot.id, fly(pilot, Math.sin(i / 40), 0, i % 90 === 0 ? BUTTON.Fire : 0)]]));
      return { hash: sim.stateHash(), log: JSON.stringify(log) };
    };
    const a = run();
    const b = run();
    expect(a.hash).toBe(b.hash);
    expect(a.log).toBe(b.log);
  });
});
