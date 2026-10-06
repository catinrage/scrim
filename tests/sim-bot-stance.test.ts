/**
 * Bots and the crouch (sim/bot-stance.ts): fire discipline against a covered
 * target, crouching behind low cover to hide while it reloads (blind there:
 * crouch cover), standing up to fire over it and to wait between bursts,
 * crouching still to shoot far only where it still sees, moving slowly and
 * silently crouched — and none of it with `rules.botsCrouch` off.
 *
 * On the lanes (tests/sim-yards.ts) a low wall (0.95 m) stands at x 10–11 on
 * row 6; row 7 is open sand. The player (god mode, so it stays up) stands or
 * crouches on one side, a bot on the other.
 */
import { describe, expect, test } from "bun:test";
import { BOT_STANCE } from "../src/sim/bot-stance";
import { BUTTON } from "../src/sim/command";
import { Sim } from "../src/sim/sim";
import { soldiersSee } from "../src/sim/los";
import { chestAt, CROUCH, eyeHeight } from "../src/sim/stance";
import type { SimRules, Soldier } from "../src/sim/state";
import { AIM_HEIGHT, TICK_DT } from "../src/sim/types";
import { addAt, arm, cmd, type Logged, of, runTicks, slotItem } from "./sim-fixtures";
import { LANE, LANES } from "./sim-yards";

const WALL_ROW = LANE.lowWall + 0.5;
/** Open sand with no solid anywhere near: the lanes east of their solids (x 12–38), a middle row. */
const FIELD = { x0: 13.5, y: 5.5 } as const;
const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function lanes(rules: Partial<SimRules> = {}, seed = 5): Sim {
  return new Sim(LANES, { seed, rules: { godMode: true, infiniteAmmo: true, ...rules } });
}

const bot = (sim: Sim, x: number, y: number, aim = Math.PI): Soldier => addAt(sim, x, y, { team: 1, aim, isBot: true, name: "bot" });

/** Run `seconds` with the player holding `buttons` (and facing the bot); the bots think. */
function run(sim: Sim, player: Soldier, seconds: number, buttons: number, each?: () => void): Logged[] {
  const out: Logged[] = [];
  for (let i = 0; i < ticks(seconds); i++) {
    out.push(...runTicks(sim, 1, () => new Map([[player.id, cmd({ buttons })]])));
    each?.();
  }
  return out;
}

describe("fire discipline", () => {
  for (const botsCrouch of [true, false]) {
    test(`a bot holds its fire at a player crouched behind a low wall, and fires once he stands (botsCrouch ${botsCrouch})`, () => {
      const sim = lanes({ botsCrouch });
      const player = addAt(sim, 11.5, WALL_ROW);
      const b = bot(sim, 2.5, WALL_ROW, 0);
      // Crouched behind the wall he is out of the bot's sight (crouch cover); glimpsed as he went down, he is hunted —
      // and never fired at into the wall.
      const hidden = run(sim, player, 4, BUTTON.Crouch);
      expect(b.bot!.targetId).toBe(player.id);
      expect(of(hidden, "shot").filter((e) => e.soldierId === b.id)).toEqual([]);
      expect(of(hidden, "impact")).toEqual([]);
      // Up: fired on, and hit.
      const shown = run(sim, player, 2, 0);
      expect(of(shown, "shot").filter((e) => e.soldierId === b.id).length).toBeGreaterThan(0);
      expect(of(shown, "hit").filter((e) => e.targetId === player.id).length).toBeGreaterThan(0);
    });
  }
});

describe("crouching behind low cover", () => {
  test("a bot behind a low wall crouches to hide while it reloads, stands up to fire over it, and stays up between bursts (crouched it would be blind)", () => {
    const sim = lanes();
    const player = addAt(sim, 2.5, WALL_ROW);
    const b = bot(sim, 11.5, WALL_ROW);
    arm(sim, b, "carbine");
    slotItem(b, 0)!.mag = 3;
    let reloadingCrouched = 0;
    let reloading = 0;
    let crouchedAtAll = 0;
    let hiddenWhileDown = 0;
    const log = run(sim, player, 8, 0, () => {
      const r = b.reloadStage !== "idle";
      if (r) reloading++;
      if (r && b.crouch >= 0.5) reloadingCrouched++;
      if (b.crouch >= 0.5) crouchedAtAll++;
      if (b.crouch === 1 && !soldiersSee(sim.map, [], player.x, player.y, b.x, b.y, eyeHeight(player), eyeHeight(b))) hiddenWhileDown++;
    });
    const shots = of(log, "shot").filter((e) => e.soldierId === b.id);
    expect(shots.length).toBeGreaterThan(5);
    expect(reloading).toBeGreaterThan(0);
    // Down for most of the reload (it takes CROUCH.time to get there).
    expect(reloadingCrouched / reloading).toBeGreaterThan(0.8);
    // Down there it is out of the player's sight; and it is down for little but the reload (it stands up in CROUCH.time
    // once it is done — no ducking between bursts).
    expect(hiddenWhileDown).toBeGreaterThan(0);
    expect(crouchedAtAll - reloadingCrouched).toBeLessThan(ticks(BOT_STANCE.hold + CROUCH.time));
    // Every round it fired cleared its own wall (fired standing, or up enough): no impact on it, and hits on the player.
    expect(of(log, "impact").filter((e) => e.x >= 9.99 && e.x <= 11.01 && e.soldierId === b.id)).toEqual([]);
    expect(of(log, "hit").filter((e) => e.attackerId === b.id).length).toBeGreaterThan(0);
    for (const e of shots) expect(e.z).toBeGreaterThan(chestAt(1));
  });

  test("with no low wall anywhere near, a bot at close range stands and strafes as before", () => {
    const sim = lanes();
    const player = addAt(sim, FIELD.x0, FIELD.y);
    const b = bot(sim, FIELD.x0 + 7, FIELD.y);
    arm(sim, b, "carbine");
    let crouched = 0;
    run(sim, player, 5, 0, () => {
      if (b.crouch > 0) crouched++;
    });
    expect(crouched).toBe(0);
  });
});

describe("crouching to shoot far", () => {
  test("fighting beyond BOT_STANCE.far with a clear line, a bot crouches and holds still, firing from its crouched chest", () => {
    const sim = lanes();
    const player = addAt(sim, FIELD.x0, FIELD.y);
    const b = bot(sim, FIELD.x0 + BOT_STANCE.far + 2, FIELD.y);
    arm(sim, b, "carbine");
    const x0 = b.x;
    expect(BOT_STANCE.far + 2).toBeLessThan(14);
    const log = run(sim, player, 6, 0);
    const shots = of(log, "shot").filter((e) => e.soldierId === b.id);
    expect(shots.length).toBeGreaterThan(5);
    const low = shots.filter((e) => e.z < AIM_HEIGHT - CROUCH.chestDrop * 0.9);
    expect(low.length / shots.length).toBeGreaterThan(0.6);
    // Crouched and still: it barely moved from where it started shooting.
    expect(Math.abs(b.x - x0)).toBeLessThan(1);
    expect(b.crouch).toBe(1);
  });

  test("with botsCrouch off, the same bot never crouches", () => {
    const sim = lanes({ botsCrouch: false });
    const player = addAt(sim, FIELD.x0, FIELD.y);
    const b = bot(sim, FIELD.x0 + BOT_STANCE.far + 2, FIELD.y);
    arm(sim, b, "carbine");
    let crouched = 0;
    const log = run(sim, player, 6, 0, () => {
      if (b.crouch > 0) crouched++;
    });
    expect(crouched).toBe(0);
    expect(of(log, "stance")).toEqual([]);
  });
});

describe("crouched bots", () => {
  test("move slowly and silently: every step of a soldier crouched — a bot's or a player's — is quiet", () => {
    const sim = lanes();
    const b = addAt(sim, FIELD.x0, FIELD.y, { name: "walker" });
    arm(sim, b, "carbine");
    const steps: { loud: boolean; crouch: number }[] = [];
    sim.events.on("step", (e) => {
      if (e.soldierId === b.id) steps.push({ loud: e.loud, crouch: b.crouch });
    });
    for (let i = 0; i < ticks(6); i++) runTicks(sim, 1, () => new Map([[b.id, cmd({ moveX: i < ticks(3) ? 1 : -1, buttons: BUTTON.Crouch })]]));
    // Fully down (a soldier standing up picks up speed, and is heard once it is fast).
    expect(steps.filter((s) => s.crouch === 1).length).toBeGreaterThan(0);
    for (const e of steps.filter((s) => s.crouch === 1)) expect(e.loud).toBe(false);
  });

  test("a bot fight across low walls is deterministic: the same seed, the same hashes, tick for tick", () => {
    const fight = (): number[] => {
      const sim = new Sim(LANES, { seed: 9, rules: { infiniteAmmo: true } });
      for (let i = 0; i < 2; i++) {
        addAt(sim, 3.5, LANE.crate + 0.5 + i * 4, { team: 0, isBot: true, name: `a${i}` });
        addAt(sim, 12.5, LANE.crate + 0.5 + i * 4, { team: 1, isBot: true, name: `b${i}`, aim: Math.PI });
      }
      const hashes: number[] = [];
      for (let t = 0; t < ticks(20); t++) {
        sim.step(new Map());
        if (t % 16 === 0) hashes.push(sim.stateHash());
      }
      return hashes;
    };
    expect(fight()).toEqual(fight());
  });
});
