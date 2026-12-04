/**
 * Regression tests for Track 3B (bot scaling, perception fairness, and solid-box separation):
 * - separateSoldiers respects solid box obstacles (vehicles, object buildings, open enemy Team Gates);
 * - bots, team sight, and Heist guards honor o.hidden (enclosed hulls) and visibilityCheck hooks;
 * - 64-bot scaling stays deterministic and steps cleanly without O(N²) or per-tick A* blowups.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { startArea } from "../src/sim/areas/area";
import { hazardAt, steerClear } from "../src/sim/bot-hazards";
import { NAV } from "../src/sim/bot-nav";
import { visibleEnemy } from "../src/sim/bot-senses";
import { avoid } from "../src/sim/bot-traffic";
import type { GateState } from "../src/sim/build/work-gate";
import { BUTTON } from "../src/sim/command";
import { ALERT } from "../src/sim/guards/alert";
import { parseMap } from "../src/sim/map-parser";
import { pathfindCount } from "../src/sim/pathfinding";
import { takeSeat } from "../src/sim/seats/seats";
import { Sim } from "../src/sim/sim";
import { teamSees } from "../src/sim/team-sight";
import { solidBox } from "../src/sim/world/blockers";
import { circleOut, obb } from "../src/sim/world/obb";
import { buildSim, builder, putUp, ticks as buildTicks } from "./build-fixtures";
import { DEPOT_SPOTS, depot, play, put } from "./guard-fixtures";
import { addAt, cmd, rangeSim, runTicks } from "./sim-fixtures";

describe("separateSoldiers respects solid boxes (vehicles and enemy Team Gates)", () => {
  test("overlapping soldiers beside a parked vehicle hull are never pushed into the hull", () => {
    const sim = rangeSim({ rules: { botsAi: false, solidSoldiers: true } });
    const hull = sim.spawnVehicle("humvee", 15, 4.5, 0)!;
    expect(hull).not.toBeNull();
    const box = obb();
    expect(solidBox(hull, box)).toBe(true);
    // Two soldiers overlapping directly north of the Humvee's north face (y = 4.5 - box.hw).
    const edgeY = hull.y - box.hw;
    const a = addAt(sim, 15, edgeY - 0.35, { team: 0 });
    const b = addAt(sim, 15, edgeY - 0.5, { team: 1 });
    const p = { nx: 0, ny: 0, depth: 0 };
    expect(circleOut(box, a.x, a.y, a.radius - 1e-4, p)).toBe(false);
    expect(circleOut(box, b.x, b.y, b.radius - 1e-4, p)).toBe(false);
    for (let t = 0; t < 20; t++) {
      runTicks(sim, 1);
      expect(circleOut(box, a.x, a.y, a.radius - 1e-3, p)).toBe(false);
      expect(circleOut(box, b.x, b.y, b.radius - 1e-3, p)).toBe(false);
    }
  });

  test("overlapping enemy soldiers beside an open Team Gate are never pushed into or past the barred doorway", () => {
    const sim = buildSim({ rules: { buildCaps: false, botsAi: false, solidSoldiers: true } });
    const own = builder(sim, 4.5, 20.5);
    for (let tx = 1; tx <= 42; tx++) if (tx !== 14) putUp(sim, "blast-wall", own, tx + 0.5, 12.5);
    const gate = putUp(sim, "team-gate", own, 14.5, 12.5);
    // Friendly soldier stands south of the gate to open it.
    addAt(sim, 14.5, 13.8, { team: 0 });
    runTicks(sim, buildTicks(0.5));
    expect((gate.work[0] as GateState).open).toBe(1);
    expect(sim.map.isSolid(14, 12)).toBe(false);
    // Two overlapping enemy soldiers immediately north of the open gate doorway (y = 12 is the gate's north edge).
    const e1 = addAt(sim, 14.5, 11.65, { team: 1 });
    const e2 = addAt(sim, 14.5, 11.45, { team: 1 });
    for (let t = 0; t < 24; t++) {
      runTicks(sim, 1);
      // Neither enemy may cross into the barred doorway tile (y >= 12 - radius).
      expect(e1.y).toBeLessThanOrEqual(12 - e1.radius + 1e-3);
      expect(e2.y).toBeLessThanOrEqual(12 - e2.radius + 1e-3);
    }
  });
});

describe("bot, team, and guard perception fairness", () => {
  test("bots and team radar cannot spot or target a soldier hidden inside an enclosed armored vehicle hull", () => {
    const sim = rangeSim({ rules: { botsAi: true, botsFire: false, fogOfWar: true } });
    const bot = addAt(sim, 8.5, 4.5, { team: 0, isBot: true, aim: 0 });
    const humvee = sim.spawnVehicle("humvee", 15, 4.5, 0)!;
    const enemy = addAt(sim, 15, 4.5, { team: 1, aim: Math.PI });
    expect(takeSeat(sim, enemy, humvee, 0)).toBe(true);
    expect(enemy.hidden).toBe(true);
    // Direct bot sight must NOT see the hidden driver.
    expect(visibleEnemy(sim, bot)).toBeNull();
    // Team sight must NOT spot the hidden driver either.
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    expect(visibleEnemy(sim, bot)).toBeNull();
  });

  test("visibilityCheck hook hides targets from bots and team sight", () => {
    const sim = rangeSim({ rules: { botsAi: true, botsFire: false, fogOfWar: true } });
    const bot = addAt(sim, 8.5, 4.5, { team: 0, isBot: true, aim: 0 });
    const enemy = addAt(sim, 14.5, 4.5, { team: 1, aim: Math.PI });
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
    const off = sim.hooks.visibilityCheck.add((_ctx, p) => (p.targetId === enemy.id ? { visible: false } : undefined));
    try {
      expect(visibleEnemy(sim, bot)).toBeNull();
      runTicks(sim, 1);
      expect(teamSees(sim.state, 0, enemy.id)).toBe(false);
    } finally {
      off();
    }
    expect(visibleEnemy(sim, bot)?.id).toBe(enemy.id);
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, enemy.id)).toBe(true);
  });

  test("visibilityCheck hook hides thieves from Heist guards", () => {
    const { sim, thief, guard } = depot();
    const g = guard(DEPOT_SPOTS.watchPost);
    play(sim, 1);
    const off = sim.hooks.visibilityCheck.add(() => null);
    try {
      put(thief, DEPOT_SPOTS.yardLamp);
      play(sim, 3);
      expect(g.notice).toBe(0);
      expect(g.alert).toBe(ALERT.Calm);
    } finally {
      off();
    }
    // Once unhooked, the guard notices the thief standing in the yard lamp pool.
    play(sim, 3, () => g.alert >= ALERT.Suspicious);
    expect(g.alert).toBeGreaterThanOrEqual(ALERT.Suspicious);
  });
});

describe("64-bot scaling, determinism, and spatial-hash parity", () => {
  const valley = parseMap(DUST_VALLEY);

  function match64(seed: number): Sim {
    const sim = new Sim(valley, { mode: "tdm", seed, rules: { botsAi: true, botsFire: true } });
    for (let i = 0; i < 32; i++) {
      sim.addSoldier({ name: `r${i}`, team: 0, isBot: true });
      sim.addSoldier({ name: `t${i}`, team: 1, isBot: true });
    }
    return sim;
  }

  test("64 bots step deterministically, cap per-tick A* plans, and stay within tick budget without stalling", () => {
    const a = match64(0x64b07);
    const b = match64(0x64b07);
    const none = new Map();
    const maxPlans = NAV.freePlansPerTick + NAV.turnPlansPerTick;
    let peakPlans = 0;
    const t0 = performance.now();
    for (let t = 0; t < 64; t++) {
      const c0 = pathfindCount();
      a.step(none);
      const c1 = pathfindCount();
      peakPlans = Math.max(peakPlans, c1 - c0);
      b.step(none);
    }
    const elapsedMs = performance.now() - t0;
    expect(a.stateHash()).toBe(b.stateHash());
    // Per-tick A* cap prevents a 64-bot match-start spike (all 64 planning on tick 1).
    expect(peakPlans).toBeGreaterThan(0);
    expect(peakPlans).toBeLessThanOrEqual(maxPlans);
    // All 64 bots should have active paths or engagements within 1 second (no starvation).
    let active = 0;
    for (const s of a.state.soldiers) {
      if (!s.alive || s.bot!.path.length > 0 || s.bot!.mode === "engage") active++;
    }
    expect(active).toBeGreaterThanOrEqual(56);
    // Two sims × 64 ticks = 128 sim ticks total; must comfortably average well under 15.6 ms/tick even on busy CI.
    expect(elapsedMs / 128).toBeLessThan(15.6);
  }, 60_000);

  test("spatial-hash queries in bot-senses, team-sight, bot-traffic, bot-hazards, and hearing work accurately at N > 12", () => {
    const sim = rangeSim({ rules: { botsAi: false, fogOfWar: true, solidSoldiers: true } });
    const bot = addAt(sim, 5.5, 4.5, { team: 0, isBot: true, aim: 0 });
    const nearFoe = addAt(sim, 10.5, 4.5, { team: 1, aim: Math.PI });
    const farFoe = addAt(sim, 16.5, 4.5, { team: 1, aim: Math.PI });
    // Pad roster past SPATIAL_MIN (> 12) with distant bystanders and a distant listening bot.
    const distantListener = addAt(sim, 34.5, 4.5, { team: 0, isBot: true, aim: Math.PI });
    for (let i = 0; i < 14; i++) addAt(sim, 30.5 + (i % 5), 2.5 + Math.floor(i / 5), { team: i % 2 });
    // Nearest foe selected with exact tie-breaking.
    expect(visibleEnemy(sim, bot)?.id).toBe(nearFoe.id);
    // Stepping team sight spots both on-screen foes.
    runTicks(sim, 1);
    expect(teamSees(sim.state, 0, nearFoe.id)).toBe(true);
    expect(teamSees(sim.state, 0, farFoe.id)).toBe(true);
    // At N > 12, visibilityCheck still hides targets from both visibleEnemy and stepTeamSight.
    const offVis = sim.hooks.visibilityCheck.add((_ctx, p) => (p.targetId === nearFoe.id ? { visible: false } : undefined));
    try {
      expect(visibleEnemy(sim, bot)?.id).toBe(farFoe.id);
      runTicks(sim, 1);
      expect(teamSees(sim.state, 0, nearFoe.id)).toBe(false);
      expect(teamSees(sim.state, 0, farFoe.id)).toBe(true);
    } finally {
      offVis();
    }
    // Hearing via spatial hash: nearby bot hears a close shot; out-of-range bot does not.
    sim.emit("shot", { soldierId: nearFoe.id, x: nearFoe.x, y: nearFoe.y, z: 1.2, angle: Math.PI, weapon: "mp5sd", burst: 0, mag: 29, mode: 0 });
    expect(bot.bot!.memory.heard).not.toBeNull();
    expect(distantListener.bot!.memory.heard).toBeNull();
    // Local avoidance detects an oncoming soldier directly ahead.
    const blocker = addAt(sim, 6.4, 4.5, { team: 0 });
    bot.vx = 4;
    blocker.vx = -4;
    const steered = avoid(sim, bot, 1, 0);
    expect(Math.abs(steered.y)).toBeGreaterThan(0.05);
    // Hazard queries find a nearby enemy fire pool via LAYER.Area.
    const fire = startArea(sim, "fire", { x: 6.2, y: 4.5, owner: nearFoe.id, team: 1, item: "molotov", source: -1 });
    fire.age = 1;
    expect(hazardAt(sim, bot, 6.2, 4.5)?.id).toBe(fire.id);
    const cleared = steerClear(sim, bot, bot.bot!, { x: 1, y: 0 });
    expect(cleared).not.toEqual({ x: 1, y: 0 });
    void BUTTON;
    void cmd;
  });
});
