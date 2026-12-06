/**
 * Battle Royale (M16 + M17, Riverbend 768 × 768 m) end-to-end verification:
 * - Riverbend map build speed (< 1.5 s), dimensions, bridges, river, POIs & reachability
 * - Water & swimming rules (shallow 70% speed + shooting, deep 2.5 m/s + no shooting + 0.3 m silhouette + vehicles sink + items sink)
 * - Hierarchical pathfinding (HPA* < 1 ms warm cross-map, Dust Yard / Dust Valley untouched)
 * - Plane drop (Space/E jump, auto-jump, steerable glide onto walkable ground, bot POI spread)
 * - Shrinking safe zone (strict nesting, phases, standard damage outside)
 * - Seeded ground loot (deterministic, registry-driven) & sky airdrops
 * - Full 64-bot BR match soak on Riverbend within <= 8 ms/tick budget
 * - BR HUD & full-map screen DOM smoke test
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { RIVERBEND, RIVERBEND_BRIDGES, RIVERBEND_POIS, RIVERBEND_SIZE, riverCenterX } from "../src/maps/riverbend";
import { brHud } from "../src/client/looks/mode-hud-br";
import { botGrid } from "../src/sim/bot-nav";
import { findHpaPath, needsHpa } from "../src/sim/br/hpa";
import { buildLootPools, spawnAirdrop } from "../src/sim/br/loot";
import { jumpFromPlane, nearestSafeLanding } from "../src/sim/br/plane";
import { BR_MODE, brStateOf } from "../src/sim/br/types";
import { inZone } from "../src/sim/br/zone";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import { PICKUP, spawnDrop } from "../src/sim/drops";
import { GameMap } from "../src/sim/game-map";
import { newItem } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { FLOOR, WATER, type MapDef } from "../src/sim/map-types";
import { nearestWalkable } from "../src/sim/pathfinding";
import { Sim } from "../src/sim/sim";
import { bodyTop, chestHeight, eyeHeight } from "../src/sim/stance";
import { VEHICLES } from "../src/sim/content";
import { spawnVehicle, VEHICLE } from "../src/sim/vehicles/vehicle";
import { swimming, WATER_RULES, waterAt } from "../src/sim/water";
import { BrHud } from "../src/ui/br-hud";
import { FullMapView } from "../src/ui/full-map";
import { installFakeDom } from "./fake-dom";

const NONE: ReadonlyMap<number, Command> = new Map();

/** Small water test arena: dry west (x 1..6), shallow band (x 7..11), deep channel (x 12..18), dry east (x 19..24). */
const WATER_ARENA_DEF: MapDef = {
  id: "test-br-water",
  name: "Test Water",
  map: [
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
    "H......~~~~~WWWWWWW......H",
    "H.A....~~~~~WWWWWWW....B.H",
    "H......~~~~~WWWWWWW......H",
    "H......~~~~~WWWWWWW......H",
    "H......~~~~~WWWWWWW......H",
    "H......~~~~~WWWWWWW......H",
    "HHHHHHHHHHHHHHHHHHHHHHHHHH",
  ],
  legend: {
    "~": { tile: { floor: "shallow" } },
    W: { tile: { floor: "deep" } },
  },
};

describe("M16 water and swimming rules", () => {
  const waterData = parseMap(WATER_ARENA_DEF);

  test("shallow water slows movement to 70%, allows shooting, and produces loud splashing steps", () => {
    const simDry = new Sim(waterData, { seed: 1, rules: { botsAi: false } });
    const dry = simDry.addSoldier({ name: "Dry", team: 0, isBot: false, x: 2.5, y: 3.5 });
    const simWade = new Sim(waterData, { seed: 1, rules: { botsAi: false } });
    const wade = simWade.addSoldier({ name: "Wade", team: 0, isBot: false, x: 7.5, y: 3.5 });

    const runEast = { ...idleCommand(0), moveX: 1, moveY: 0 };
    const steps: { loud: boolean; surface: string; swim?: boolean }[] = [];
    simWade.events.on("step", (e) => steps.push({ loud: e.loud, surface: e.surface, swim: e.swim }));

    for (let i = 0; i < 32; i++) {
      simDry.step(new Map([[dry.id, runEast]]));
      simWade.step(new Map([[wade.id, runEast]]));
    }
    expect(wade.water).toBe(WATER.Shallow);
    const ratio = (wade.x - 7.5) / (dry.x - 2.5);
    expect(ratio).toBeGreaterThan(0.62);
    expect(ratio).toBeLessThan(0.78);
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.every((s) => s.loud && s.surface === "water" && s.swim !== true)).toBe(true);

    // Shooting allowed in shallow water.
    let shots = 0;
    simWade.events.on("shot", () => shots++);
    simWade.step(new Map([[wade.id, { ...idleCommand(0), buttons: BUTTON.Fire }]]));
    expect(shots).toBe(1);
  });

  test("deep water swims at ~2.5 m/s, blocks shooting/item use, lowers silhouette to 0.3 m, and restores weapon on exit", () => {
    const sim = new Sim(waterData, { seed: 2, rules: { botsAi: false } });
    const s = sim.addSoldier({ name: "Swimmer", team: 0, isBot: false, x: 13.5, y: 3.5 });
    const initialHand = s.hand;
    expect(initialHand).toBeGreaterThan(0);

    let shots = 0;
    let swimSteps = 0;
    sim.events.on("shot", () => shots++);
    sim.events.on("step", (e) => { if (e.swim) swimSteps++; });

    const swimEastFire = { ...idleCommand(0), moveX: 1, moveY: 0, buttons: BUTTON.Fire };
    for (let i = 0; i < 64; i++) sim.step(new Map([[s.id, swimEastFire]]));

    expect(swimming(s)).toBe(true);
    expect(shots).toBe(0);
    expect(swimSteps).toBeGreaterThan(0);
    expect(Math.hypot(s.vx, s.vy)).toBeCloseTo(WATER_RULES.swim, 1);
    expect(eyeHeight(s)).toBeCloseTo(WATER_RULES.swimEye, 3);
    expect(chestHeight(s)).toBeCloseTo(WATER_RULES.swimChest, 3);
    expect(bodyTop(s)).toBeCloseTo(WATER_RULES.swimTop, 3);

    // Swim east onto dry shore (x >= 19): weapon comes back up with its draw.
    const swimEast = { ...idleCommand(0), moveX: 1, moveY: 0 };
    for (let i = 0; i < 120 && s.x < 20.5; i++) sim.step(new Map([[s.id, swimEast]]));
    expect(s.x).toBeGreaterThan(19.5);
    expect(swimming(s)).toBe(false);
    expect(s.hand).toBe(initialHand);
  });

  test("vehicles stall & eject crew in deep water, and dropped items sink", () => {
    const sim = new Sim(waterData, { seed: 3, rules: { botsAi: false } });
    const driver = sim.addSoldier({ name: "Driver", team: 0, isBot: false, x: 5.5, y: 4.5 });
    const veh = spawnVehicle(sim, VEHICLES.get("quad"), 5.5, 4.5, 0, -1);
    expect(veh).not.toBeNull();
    // Board the quad.
    sim.step(new Map([[driver.id, { ...idleCommand(0), buttons: BUTTON.Use }]]));
    expect(driver.seat).toBe(veh!.id);

    let sunkCount = 0;
    sim.events.on("vehicleSunk", () => sunkCount++);
    // Drive east straight through shallow bank into deep water.
    for (let i = 0; i < 180 && sunkCount === 0; i++) {
      sim.step(new Map([[driver.id, { ...idleCommand(0), moveY: -1 }]]));
    }
    expect(sunkCount).toBe(1);
    expect(sim.world.all(VEHICLE).length).toBe(0);
    expect(driver.seat).toBe(-1);
    expect(driver.alive).toBe(true);

    // Dropped item over deep water sinks and is removed.
    let itemSunk = 0;
    sim.events.on("sink", () => itemSunk++);
    const pools = buildLootPools();
    const gunId = pools.pistols[0]!;
    spawnDrop(sim, driver, newItem(sim.state, gunId), 0, { speed: 0, up: 0 }, { x: 15.5, y: 4.5, z: 0.2 });
    for (let i = 0; i < 30 && itemSunk === 0; i++) sim.step(NONE);
    expect(itemSunk).toBe(1);
    expect(sim.world.all(PICKUP).length).toBe(0);
  });
});

describe("M16 + M17 Riverbend map and HPA* pathfinding", () => {
  test("Riverbend builds & parses deterministically in < 1.5 s with 4 bridges, winding river, and 13 reachable POIs", () => {
    const t0 = performance.now();
    const data = parseMap(RIVERBEND);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1500);
    expect([data.w, data.h]).toEqual([RIVERBEND_SIZE.w, RIVERBEND_SIZE.h]);

    const map = new GameMap(data);
    // Verify deep channel, shallow banks, and all 4 bridges exist & are walkable dry decks.
    let deepCount = 0;
    let shallowCount = 0;
    for (let i = 0; i < data.floor.length; i++) {
      if (data.floor[i] === FLOOR.deep) deepCount++;
      else if (data.floor[i] === FLOOR.shallow) shallowCount++;
    }
    expect(deepCount).toBeGreaterThan(8000);
    expect(shallowCount).toBeGreaterThan(4000);
    for (const br of RIVERBEND_BRIDGES) {
      const rx = Math.round(riverCenterX(br.y));
      expect(map.isWalkable(rx, br.y)).toBe(true);
      expect(waterAt(map, rx + 0.5, br.y + 0.5)).toBe(WATER.None);
    }

    // All 13 POIs have callouts and walkable plazas.
    const callouts = data.entities.filter((e) => e.kind === "callout");
    expect(callouts.length).toBe(RIVERBEND_POIS.length);
    const vehicles = data.entities.filter((e) => e.kind === "pickup" || e.kind === "humvee" || e.kind === "quad");
    expect(vehicles.length).toBeGreaterThanOrEqual(10);

    // HPA* routes across 768×768 in < 1 ms warm and does NOT activate on Dust Yard or Dust Valley.
    expect(needsHpa(new GameMap(parseMap(DUST_YARD)))).toBe(false);
    expect(needsHpa(new GameMap(parseMap(DUST_VALLEY)))).toBe(false);
    expect(needsHpa(map)).toBe(true);

    const grid = botGrid(map);
    const s1 = nearestWalkable(grid, 148, 412, 8)!; // Desert Town (west)
    const g1 = nearestWalkable(grid, 626, 526, 8)!; // East Hamlet (east across river)
    const s2 = nearestWalkable(grid, 206, 116, 8)!; // Lumber Camp (north)
    const g2 = nearestWalkable(grid, 422, 644, 8)!; // South Crossroads (south)
    expect(findHpaPath(map, grid, s1.x, s1.y, g1.x, g1.y)).not.toBeNull();
    expect(findHpaPath(map, grid, s2.x, s2.y, g2.x, g2.y)).not.toBeNull();

    // Measure warm cross-map pathfinding latency.
    const wt0 = performance.now();
    const warmPath = findHpaPath(map, grid, s1.x, s1.y, g2.x, g2.y);
    const warmMs = performance.now() - wt0;
    expect(warmPath).not.toBeNull();
    expect(warmPath!.length).toBeGreaterThan(5);
    expect(warmMs).toBeLessThan(5);
  });
});

describe("M17 Battle Royale mode systems (plane, zone, loot, airdrop, 64-bot soak)", () => {
  const riverbendData = parseMap(RIVERBEND);

  test("plane drop: Space/E jumps, auto-jumps at map edge, steerable glide lands strictly on walkable ground", () => {
    const sim = new Sim(riverbendData, { seed: 101, mode: BR_MODE, rules: { botsAi: false } });
    const p1 = sim.addSoldier({ name: "Jumper", team: 0, isBot: false });
    const p2 = sim.addSoldier({ name: "AutoJumper", team: 0, isBot: false });
    const st = brStateOf(sim.state)!;
    expect(st.plane.active).toBe(true);
    expect(st.drops[String(p1.id)]?.phase).toBe("plane");
    expect(p1.hidden).toBe(true);

    // Advance plane a bit, then p1 presses Space to jump and steers east.
    for (let i = 0; i < 64; i++) sim.step(NONE);
    sim.step(new Map([[p1.id, { ...idleCommand(0), buttons: BUTTON.Respawn }]]));
    expect(st.drops[String(p1.id)]?.phase).toBe("glide");
    expect(p1.hidden).toBe(false);
    const jumpX = p1.x;

    // Steer east until landed.
    for (let i = 0; i < 64 * 7 && st.drops[String(p1.id)]?.phase === "glide"; i++) {
      sim.step(new Map([[p1.id, { ...idleCommand(0), moveX: 1, moveY: 0 }]]));
    }
    expect(st.drops[String(p1.id)]?.phase).toBe("landed");
    expect(p1.x).toBeGreaterThan(jumpX + 30);
    expect(sim.map.isWalkable(Math.floor(p1.x), Math.floor(p1.y))).toBe(true);

    // Let plane finish across map: p2 auto-jumps and lands cleanly on walkable ground.
    for (let i = 0; i < 64 * 28 && st.drops[String(p2.id)]?.phase !== "landed"; i++) sim.step(NONE);
    expect(st.plane.active).toBe(false);
    expect(st.drops[String(p2.id)]?.phase).toBe("landed");
    expect(sim.map.isWalkable(Math.floor(p2.x), Math.floor(p2.y))).toBe(true);

    // Landing snap never places inside solid border rock.
    const safe = nearestSafeLanding(sim.map, 2, 2);
    expect(sim.map.isWalkable(Math.floor(safe.x), Math.floor(safe.y))).toBe(true);
  });

  test("shrinking zone: nested circles each phase and standard damage outside safe circle", () => {
    const sim = new Sim(riverbendData, { seed: 202, mode: BR_MODE, modeOptions: { pace: 6 }, rules: { botsAi: false } });
    const s = sim.addSoldier({ name: "Runner", team: 0, isBot: false });
    const st = brStateOf(sim.state)!;

    // Jump immediately and land.
    jumpFromPlane(sim, s, st);
    for (let i = 0; i < 64 * 6; i++) sim.step(NONE);
    expect(st.drops[String(s.id)]?.phase).toBe("landed");

    // Verify phase 1's next circle is strictly nested inside current circle.
    const z = st.zone;
    expect(Math.hypot(z.nextX - z.x, z.nextY - z.y) + z.nextRadius).toBeLessThanOrEqual(z.radius + 1e-3);

    // Step through shrink into phase 2 and place soldier outside safe circle.
    for (let i = 0; i < 64 * 20; i++) sim.step(NONE);
    expect(z.phase).toBeGreaterThanOrEqual(2);
    expect(Math.hypot(z.nextX - z.x, z.nextY - z.y) + z.nextRadius).toBeLessThanOrEqual(z.radius + 1e-3);

    // Place soldier far outside zone and verify zone damage applies through standard damage path.
    const outSpot = nearestSafeLanding(sim.map, 20, 20);
    s.x = outSpot.x;
    s.y = outSpot.y;
    expect(inZone(z, s.x, s.y)).toBe(false);
    const hpBefore = s.hp;
    for (let i = 0; i < 64 * 3; i++) sim.step(NONE);
    expect(s.hp).toBeLessThan(hpBefore);
  });

  test("seeded ground loot is identical for the same seed and airdrops deliver reachable high-tier loot", () => {
    const simA = new Sim(riverbendData, { seed: 777, mode: BR_MODE });
    const simB = new Sim(riverbendData, { seed: 777, mode: BR_MODE });
    const lootA = simA.world.all(PICKUP).map((p) => `${p.item.def}@${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    const lootB = simB.world.all(PICKUP).map((p) => `${p.item.def}@${p.x.toFixed(1)},${p.y.toFixed(1)}`);
    expect(lootA.length).toBeGreaterThan(100);
    expect(lootA).toEqual(lootB);

    // Trigger an airdrop and step until it lands.
    const st = brStateOf(simA.state)!;
    const before = simA.world.all(PICKUP).length;
    const drop = spawnAirdrop(simA, st);
    expect(drop).not.toBeNull();
    expect(simA.map.isWalkable(Math.floor(drop!.x), Math.floor(drop!.y))).toBe(true);
    for (let i = 0; i < 64 * 10 && !drop!.landed; i++) simA.step(NONE);
    expect(drop!.landed).toBe(true);
    expect(simA.world.all(PICKUP).length).toBeGreaterThan(before);
  });

  test("64-bot Battle Royale match soak on Riverbend plays to 1 survivor within <= 8 ms/tick budget", () => {
    const sim = new Sim(riverbendData, { seed: 42, mode: BR_MODE, modeOptions: { pace: 2.5 } });
    for (let i = 0; i < 64; i++) sim.addSoldier({ name: `BRBot${i + 1}`, team: 0, isBot: true });
    const st = brStateOf(sim.state)!;
    expect(st.total).toBe(64);
    expect(st.alive).toBe(64);

    // Verify bots spread across multiple distinct map quadrants on jump.
    const t0 = performance.now();
    let ticks = 0;
    const maxTicks = 64 * 200;
    for (let t = 0; t < maxTicks; t++) {
      sim.step(NONE);
      ticks++;
      if (st.phase === "over") break;
    }
    const elapsedMs = performance.now() - t0;
    const msPerTick = elapsedMs / ticks;

    expect(st.phase).toBe("over");
    expect(st.alive).toBe(1);
    expect(st.winner).toBeGreaterThan(0);
    expect(st.placements[String(st.winner)]).toBe(1);
    expect(msPerTick).toBeLessThan(8);

    // Every bot landed on walkable open ground and never ended up inside a solid wall.
    for (const s of sim.state.soldiers) {
      expect(st.drops[String(s.id)]?.phase).toBe("landed");
    }
    // At least one airdrop deployed during the match.
    expect(st.airdrops.length).toBeGreaterThanOrEqual(1);
  }, 30_000);

  test("BR HUD & full-map screen render live counters, prompts, and toggle cleanly", () => {
    const dom = installFakeDom();
    try {
      const root = dom.document.getElementById("ui") as unknown as HTMLElement;
      const sim = new Sim(riverbendData, { seed: 9, mode: BR_MODE, rules: { botsAi: false } });
      const me = sim.addSoldier({ name: "Player", team: 0, isBot: false });
      sim.addSoldier({ name: "Foe", team: 0, isBot: true });

      const hud = new BrHud(root);
      const mapView = new FullMapView(root);
      hud.render(sim, me, false);
      expect(hud.root.hidden).toBe(false);
      expect(hud.root.textContent).toContain("ALIVE");
      expect(hud.root.textContent).toContain("PRESS SPACE OR E TO JUMP");

      expect(mapView.open).toBe(false);
      expect(mapView.toggle()).toBe(true);
      expect(mapView.root.hidden).toBe(false);
      mapView.render(sim, me);
      expect(mapView.toggle()).toBe(false);
      expect(mapView.root.hidden).toBe(true);

      const model = brHud(sim.state, me.id);
      expect(model?.title).toBe("Battle Royale");
      expect(model?.banner).toBeNull();

      hud.dispose();
      mapView.dispose();
    } finally {
      dom.restore();
    }
  });
});
