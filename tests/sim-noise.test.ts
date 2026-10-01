/**
 * Noise (sim/noise.ts): the `noise` event, the payload that makes one where a projectile goes off, and what bots do
 * with it — within its reach they go and look, beyond it they hear nothing; it is a heard place, never a sighting.
 */
import { describe, expect, test } from "bun:test";
import { PROJECTILES } from "../src/sim/content";
import { GRENADE_BOUNCE } from "../src/sim/content/projectiles";
import { makeNoise, movesLoudly } from "../src/sim/noise";
import type { ProjectileDef } from "../src/sim/projectiles/types";
import { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { hashValue } from "../src/sim/hash";
import { blurOf, isSight, type HeardFact } from "../src/sim/bot-memory";
import { leadAt } from "./bot-fixtures";
import { addAt, cmd, of, runTicks } from "./sim-fixtures";
import { FIELD, ROOMS } from "./sim-yards";
import { withTestDefs } from "./test-defs";
import { addGrenade } from "./world-fixtures";

/** A thing that makes a noise heard 10 m off where it comes to rest (or 1.5 s after it was thrown). */
const CLACKER: ProjectileDef = {
  id: "test-clacker",
  motion: "bounce",
  radius: 0.05,
  gravity: 9.8,
  drag: 0,
  bounce: GRENADE_BOUNCE,
  fuse: 1.5,
  trigger: "rest-or-fuse",
  hitsBodies: false,
  tumble: 12,
  payload: { kind: "noise", reach: 10 },
};
withTestDefs(PROJECTILES, CLACKER);

const sim = (map = FIELD): Sim => new Sim(map, { seed: 5, rules: { godMode: true } });
const bot = (s: Sim, x: number, y: number, team = 1): Soldier => addAt(s, x, y, { team, isBot: true, name: "bot" });
/** What the bot is doing (as the sim left it: a string, so a test may compare it after setting it). */
const modeOf = (b: Soldier): string => b.bot!.mode;

describe("the noise event", () => {
  test("makeNoise emits one `noise` with its reach, its maker and its source; a reach of nothing is silence", () => {
    const s = sim();
    const me = addAt(s, 20.5, 20.5);
    s.log.length = 0;
    makeNoise(s, { x: 12, y: 9, reach: 7, by: me.id, source: "test-door" });
    makeNoise(s, { x: 12, y: 9, reach: 0, by: me.id, source: "test-door" });
    expect(s.log.filter((e) => e.type === "noise")).toEqual([{ type: "noise", x: 12, y: 9, z: 0, reach: 7, by: me.id, source: "test-door", sourceId: -1 }]);
  });

  test("moving loudly is running: not walking, not standing", () => {
    expect(movesLoudly({ walking: false, vx: 4, vy: 0 })).toBe(true);
    expect(movesLoudly({ walking: true, vx: 4, vy: 0 })).toBe(false);
    expect(movesLoudly({ walking: false, vx: 1, vy: 1 })).toBe(false);
  });
});

describe("the noise payload", () => {
  test("where the projectile comes to rest it makes its noise, put down to whoever threw it", () => {
    const s = sim();
    const me = addAt(s, 20.5, 20.5);
    const g = addGrenade(s, CLACKER.id, 26.5, 20.5, { owner: me.id, team: me.team, resting: true, item: "test-clacker" });
    const log = runTicks(s, 2);
    expect(of(log, "noise")).toHaveLength(1);
    expect(of(log, "noise")[0]).toMatchObject({ x: 26.5, y: 20.5, reach: 10, by: me.id, source: "test-clacker", sourceId: g.id });
    // It went off: out of the world, and nobody was hurt by it.
    expect(of(log, "entityEnd").some((e) => e.entityId === g.id && e.reason === "went-off")).toBe(true);
    expect(of(log, "hit")).toHaveLength(0);
  });
});

describe("bots hear a noise", () => {
  /** A bot `dist` m east of a noise of reach 10 m put down to an enemy far off: does it go and look? */
  const heard = (dist: number, o: { friend?: boolean; nobody?: boolean } = {}): { searching: boolean; bot: Soldier; s: Sim } => {
    const s = sim();
    const thrower = addAt(s, 3.5, 30.5, { team: o.friend ? 1 : 0 });
    const b = bot(s, 30.5 + dist, 10.5);
    b.bot!.mode = "patrol";
    makeNoise(s, { x: 30.5, y: 10.5, reach: 10, by: o.nobody ? -1 : thrower.id, source: "test-clacker" });
    return { searching: modeOf(b) === "search", bot: b, s };
  };

  test("at its reach it is heard; beyond it, not", () => {
    expect(heard(9.9).searching).toBe(true);
    expect(heard(10).searching).toBe(true);
    expect(heard(10.1).searching).toBe(false);
    expect(heard(25).searching).toBe(false);
  });

  test("it sends the bot to where the noise was, as a heard place: no target, no sighting", () => {
    const { bot: b, s } = heard(6);
    expect(b.bot).toMatchObject({ mode: "search", targetId: -1 });
    // A heard fact (sim/bot-memory.ts): a noise's place, 6 m off — within its doubt of where it was —, nobody's.
    const lead = leadAt(b) as HeardFact;
    expect(lead).toMatchObject({ kind: "noise", at: s.state.time, r: blurOf(6) });
    expect([Math.abs(lead.x - 30.5) <= lead.r, Math.abs(lead.y - 10.5) <= lead.r, isSight(lead)]).toEqual([true, true, false]);
    expect(b.bot!.memory.seen).toEqual([]);
    expect(s.state.sightings).toEqual([]);
    // Stepping on: it walks toward the noise, and its team still has seen nobody.
    const x0 = b.x;
    runTicks(s, 64);
    expect(b.x).toBeLessThan(x0 - 1);
    expect(s.state.sightings.filter((g) => g.team === b.team)).toEqual([]);
  });

  test("a friend's noise is not gone after; one nobody made is everyone's to hear", () => {
    expect(heard(6, { friend: true }).searching).toBe(false);
    expect(heard(6, { nobody: true }).searching).toBe(true);
  });

  test("a bot in a fight does not leave it for a noise; a wall muffles a sound, it does not stop it", () => {
    const s = sim(ROOMS);
    const thrower = addAt(s, 2.5, 2.5, { team: 0 });
    // Behind the rooms' wall (a metre of it: half a sound's reach), 3 m from the noise — and one 6 m from it.
    const b = bot(s, 11.5, 2.5);
    const far = bot(s, 14.5, 2.5);
    b.bot!.mode = "engage";
    makeNoise(s, { x: 8.5, y: 2.5, reach: 8, by: thrower.id, source: "test-clacker" });
    expect(modeOf(b)).toBe("engage");
    // (Heard all the same: it is in its memory, for when the fight is over.)
    expect(b.bot!.memory.heard).toMatchObject({ kind: "noise" });
    b.bot!.mode = "patrol";
    makeNoise(s, { x: 8.5, y: 2.5, reach: 8, by: thrower.id, source: "test-clacker" });
    expect(b.bot).toMatchObject({ mode: "search" });
    expect(Math.abs(leadAt(b)!.x - 8.5)).toBeLessThanOrEqual(blurOf(3));
    // Within the noise's 8 m, past the 4 m the wall leaves of it: unheard.
    expect(far.bot!.memory.heard).toBeNull();
    expect(modeOf(far)).toBe("patrol");
  });

  test("thrown, its noise pulls a bot that could not see the throw; the same seed, the same state", () => {
    const run = (): Sim => {
      const s = sim(ROOMS);
      const me = addAt(s, 2.5, 2.5, { team: 0 });
      // Behind the wall, within the half of its reach the wall leaves — and held there (a command of its own) until it has heard.
      const b = bot(s, 11.5, 3.5);
      addGrenade(s, CLACKER.id, 8.5, 3.5, { owner: me.id, team: me.team, z: 1, vx: -1, fuse: CLACKER.fuse, item: "test-clacker" });
      // Step until it goes off (the rooms are sealed from each other: the bot cannot walk there, so it is asked at once).
      const still = () => new Map([[me.id, cmd()], [b.id, cmd()]]);
      let log = runTicks(s, 1, still);
      for (let i = 0; i < 120 && of(log, "noise").length === 0; i++) log = runTicks(s, 1, still);
      expect(of(log, "noise")).toHaveLength(1);
      expect(modeOf(b)).toBe("search");
      const lead = leadAt(b) as HeardFact;
      expect(lead.kind).toBe("noise");
      expect(Math.max(Math.abs(lead.x - of(log, "noise")[0]!.x), Math.abs(lead.y - of(log, "noise")[0]!.y))).toBeLessThanOrEqual(lead.r);
      runTicks(s, 60);
      return s;
    };
    expect(hashValue(run().state)).toBe(hashValue(run().state));
  });
});
