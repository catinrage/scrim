/**
 * Fair bot vision (user feedback: "bots can see me when I can't"). A bot sees
 * only what a player standing where it stands would have on screen: the 16:9
 * view rectangle (rules.botViewHalfWidth × botViewHalfHeight, a 1920 × 1080
 * player's view by default) centred on it and pushed along its aim by the
 * camera's look-ahead — and still only in line of sight. Hearing may send it
 * to look, never to shoot.
 */
import { describe, expect, test } from "bun:test";
import { BASE_VIEW_HEIGHT, LOOK_AHEAD, LOOK_AHEAD_MAX, lookAheadTarget } from "../src/client/camera";
import { rulesFrom } from "../src/client/game";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { botView, inBotView, SENSES, visibleEnemy } from "../src/sim/bot-senses";
import { BUTTON } from "../src/sim/command";
import { Sim } from "../src/sim/sim";
import { DEFAULT_RULES, type Soldier } from "../src/sim/state";
import { TICK_DT, type Team } from "../src/sim/types";
import { addAt, cmd, of, runTicks, type Logged } from "./sim-fixtures";
import { headlessGame } from "./game-fixtures";
import { FIELD } from "./sim-yards";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

function fieldSim(seed = 3): Sim {
  return new Sim(FIELD, { seed, rules: { godMode: true } });
}

const bot = (sim: Sim, x: number, y: number, aim = 0, team: Team = 1): Soldier => addAt(sim, x, y, { team, aim, isBot: true, name: "bot" });

describe("a bot's screen", () => {
  test("is a player's 16:9 view: 15 m tall by default, the camera's look-ahead — the match's rule, never the local camera's zoom", () => {
    expect(DEFAULT_RULES.botViewHalfHeight).toBeCloseTo(BASE_VIEW_HEIGHT / 2, 9);
    expect(DEFAULT_RULES.botViewHalfWidth).toBeCloseTo(((BASE_VIEW_HEIGHT / 2) * 16) / 9, 9);
    expect(SENSES.lookAhead).toBe(LOOK_AHEAD);
    expect(SENSES.lookAheadMax).toBe(LOOK_AHEAD_MAX);
    // Zooming out no longer makes every bot see farther (M3.3): the settings name no bot view, and the game's sim keeps the rule.
    expect(Object.keys(rulesFrom({ ...DEFAULT_SETTINGS, viewHeight: 20 }))).not.toContain("botViewHalfHeight");
    const { game } = headlessGame({ map: FIELD.def, bots: [0, 1], settings: { viewHeight: 20 } });
    expect(game.camera.baseViewHeight).toBe(20);
    expect(game.sim.rules.botViewHalfHeight).toBe(DEFAULT_RULES.botViewHalfHeight);
    expect(game.sim.rules.botViewHalfWidth).toBe(DEFAULT_RULES.botViewHalfWidth);
    game.settings.viewHeight = 26;
    game.applySettings();
    expect(game.sim.rules.botViewHalfHeight).toBe(DEFAULT_RULES.botViewHalfHeight);
  });

  test("centred on the bot, pushed along its aim like the camera", () => {
    const sim = fieldSim();
    const b = bot(sim, 30.5, 20.5, 0);
    b.aimDist = 4;
    const v = botView(b, sim.rules);
    const cam = lookAheadTarget({ x: b.x, y: b.y }, { x: b.x + 4, y: b.y });
    expect(v.x).toBeCloseTo(cam.x, 9);
    expect(v.y).toBeCloseTo(cam.y, 9);
    expect(v.halfWidth).toBe(sim.rules.botViewHalfWidth);
    expect(v.halfHeight).toBe(sim.rules.botViewHalfHeight);
    b.aim = -Math.PI / 2;
    b.aimDist = 40;
    const far = botView(b, sim.rules);
    expect(far.x).toBeCloseTo(b.x, 9);
    expect(far.y).toBeCloseTo(b.y - LOOK_AHEAD_MAX, 9);
  });

  test("an enemy 10 m east in the open is seen and shot; 20 m east is never seen nor shot at", () => {
    const near = fieldSim();
    const b1 = bot(near, 20.5, 20.5, 0);
    addAt(near, 30.5, 20.5, { team: 0, aim: Math.PI });
    expect(visibleEnemy(near, b1)).not.toBeNull();
    const log1 = runTicks(near, ticks(1.5));
    expect(of(log1, "shot").filter((e) => e.soldierId === b1.id).length).toBeGreaterThan(0);

    const far = fieldSim();
    const b2 = bot(far, 20.5, 20.5, 0);
    const e2 = addAt(far, 40.5, 20.5, { team: 0, aim: Math.PI });
    for (const aimDist of [4, 20, 64]) {
      b2.aimDist = aimDist;
      expect(visibleEnemy(far, b2)).toBeNull();
    }
    b2.aimDist = 4;
    // Thinking for itself (it patrols west, away from the enemy) for three seconds: never engaged, never a shot.
    const log2 = runTicks(far, ticks(3));
    expect(of(log2, "shot").filter((e) => e.soldierId === b2.id)).toHaveLength(0);
    expect(b2.bot!.mode).not.toBe("engage");
    expect(e2.hp).toBe(100);
  });

  test("9 m straight north is off screen (the view is 7.5 m each way, plus the look-ahead); 9 m east is on it", () => {
    const sim = fieldSim();
    const b = bot(sim, 30.5, 20.5, -Math.PI / 2);
    const north = addAt(sim, 30.5, 11.5, { team: 0 });
    expect(inBotView(b, sim.rules, north.x, north.y)).toBe(false);
    expect(visibleEnemy(sim, b)).toBeNull();
    north.x = 39.5;
    north.y = 20.5;
    b.aim = 0;
    expect(inBotView(b, sim.rules, north.x, north.y)).toBe(true);
    expect(visibleEnemy(sim, b)?.id).toBe(north.id);
  });

  test("aiming far pushes the view out, as the camera leans toward the cursor", () => {
    const sim = fieldSim();
    const b = bot(sim, 20.5, 20.5, 0);
    const e = addAt(sim, 36.5, 20.5, { team: 0 });
    b.aimDist = 4;
    expect(visibleEnemy(sim, b)).toBeNull();
    b.aimDist = 20;
    expect(visibleEnemy(sim, b)?.id).toBe(e.id);
    // Leaning the other way shrinks the side behind the aim.
    const w = addAt(sim, 11.5, 20.5, { team: 0 });
    expect(inBotView(b, sim.rules, w.x, w.y)).toBe(false);
  });

  test("a target it is fighting is lost once it leaves the screen, and the bot goes to look for it", () => {
    const sim = fieldSim();
    const b = bot(sim, 20.5, 20.5, 0);
    const e = addAt(sim, 28.5, 20.5, { team: 0, aim: Math.PI });
    runTicks(sim, ticks(0.5));
    expect(b.bot!.mode).toBe("engage");
    e.x = 44.5;
    runTicks(sim, 1);
    expect(b.bot!.mode).toBe("search");
  });

  test("symmetric: a bot fighting you is on your screen when you look at it", () => {
    const sim = fieldSim();
    const b = bot(sim, 30.5, 20.5, 0);
    const rules = sim.rules;
    let seen = 0;
    for (let i = 0; i < 400; i++) {
      const a = (i * 2.399963) % (Math.PI * 2);
      const d = 1 + ((i * 0.618034) % 1) * 22;
      const px = b.x + Math.cos(a) * d;
      const py = b.y + Math.sin(a) * d;
      // Engaged: the bot aims at the target and its aim distance is the target's distance.
      b.aim = a;
      b.aimDist = d;
      if (!inBotView(b, rules, px, py)) continue;
      seen++;
      const cam = lookAheadTarget({ x: px, y: py }, { x: b.x, y: b.y });
      expect(Math.abs(b.x - cam.x)).toBeLessThanOrEqual(rules.botViewHalfWidth + 1e-9);
      expect(Math.abs(b.y - cam.y)).toBeLessThanOrEqual(rules.botViewHalfHeight + 1e-9);
    }
    expect(seen).toBeGreaterThan(100);
  });

  test("hearing sends it to look but never to shoot: every shot it fires is at an enemy on its screen", () => {
    for (const seed of [1, 2, 3]) {
      const sim = fieldSim(seed);
      const b = bot(sim, 12.5, 20.5, Math.PI);
      b.hp = 100_000;
      const shooter = addAt(sim, 36.5, 20.5, { team: 0, aim: Math.PI });
      const log: Logged[] = [];
      let offScreenShots = 0;
      for (let i = 0; i < ticks(8); i++) {
        const onScreen = inBotView(b, sim.rules, shooter.x, shooter.y);
        const aim = Math.atan2(b.y - shooter.y, b.x - shooter.x);
        const step = runTicks(sim, 1, () => new Map([[shooter.id, cmd({ aimAngle: aim, aimDist: 24, buttons: i % 90 === 0 ? BUTTON.Fire : 0 })]]));
        if (!onScreen) offScreenShots += of(step, "shot").filter((e) => e.soldierId === b.id).length;
        log.push(...step);
      }
      expect(of(log, "hit").some((h) => h.targetId === b.id)).toBe(true);
      expect(offScreenShots).toBe(0);
      // It heard the shots and came looking; once the shooter was on its screen it fought back.
      expect(of(log, "shot").some((e) => e.soldierId === b.id)).toBe(true);
    }
  });
});
