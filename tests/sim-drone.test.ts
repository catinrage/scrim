/**
 * The piloted quadcopter (docs/tracks/drone.md), its flight: the kit launches it and seats its pilot at once — a
 * remote seat, the body kneeling where it stood; the stick flies it with inertia, the wheel moves its height, it
 * faces where the pilot points; E (or the kit's key) hands control back and it flies home, lands and lies there until
 * E picks it up (the owner's ask, 2026-10-07: sim/drone/set-down.ts); a station's drone lifts off the table and docks
 * back on it, charging; the battery runs out and the link reaches only so far (less through walls) — a kit's drone
 * then sets itself down where it is, a station's falls; all of it deterministic.
 */
import { describe, expect, test } from "bun:test";
import { BUTTON } from "../src/sim/command";
import { DRONES } from "../src/sim/content";
import { KIT, LEG } from "../src/sim/drone/drone";
import { CLEAR_HEIGHT } from "../src/sim/drone/flight";
import { linkOf, linkView, wallsBetween } from "../src/sim/drone/link";
import { STATION_REACH, TABLE } from "../src/sim/drone/station";
import { TICK_DT } from "../src/sim/types";
import { ARCADE, drone, droneSim, drones, fly, flyFor, launchKit, pilotAt, station, STATION, WALL_X } from "./drone-fixtures";
import { addAt, arm, cmd, of, runTicks } from "./sim-fixtures";

const QUAD = DRONES.get("quad");

describe("launching from the kit", () => {
  test("Fire held through the channel puts the quad down ahead and seats its owner at once, kneeling where it stood", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5, 0);
    const log = runTicks(sim, 64, () => new Map([[s.id, cmd({ aimDist: 3, buttons: BUTTON.Fire })]]));
    const e = drone(sim);
    expect(e.x).toBeCloseTo(30.5 + 0.9, 6);
    expect(e.y).toBeCloseTo(20.5, 6);
    expect(e.mode).toBe("launch");
    expect(e.owner).toBe(s.id);
    expect(e.team).toBe(s.team);
    expect(s.seat).toBe(e.id);
    expect(e.seats).toEqual([s.id]);
    expect(of(log, "deploy")).toEqual([expect.objectContaining({ soldierId: s.id, item: KIT, entityId: e.id, kind: "drone" })]);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, entityId: e.id, taken: true })]);
    expect(of(log, "drone")).toEqual([expect.objectContaining({ droneId: e.id, what: "launch", by: s.id })]);
    // The kit is used up (infinite ammo off); the body stays where it stood and kneels over the controller.
    expect(s.items.find((it) => it.def === KIT)?.count).toBe(0);
    flyFor(sim, s, fly(s, 1, 0), 1);
    expect([s.x, s.y]).toEqual([30.5, 20.5]);
    expect(s.crouch).toBe(1);
  });

  test("not under a roof: the kit needs the open sky over its spot", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 22.5, 33.5, 0);
    runTicks(sim, 64, () => new Map([[s.id, cmd({ aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(drones(sim)).toHaveLength(0);
    expect(s.seat).toBe(-1);
  });

  test("it spins up on the spot, then climbs straight up to its height; sideways only once clear of every block", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    // (It has spun a few ticks already, since the channel ended.)
    flyFor(sim, s, fly(s, 1, 0), QUAD.spinUp - e.timer - 2 * TICK_DT);
    expect(e.z).toBeCloseTo(LEG, 6);
    let x0 = e.x;
    while (e.z < CLEAR_HEIGHT - 0.01) {
      flyFor(sim, s, fly(s, 1, 0), TICK_DT);
      expect(e.x).toBe(x0);
    }
    flyFor(sim, s, fly(s, 1, 0), 0.3);
    expect(e.x).toBeGreaterThan(x0);
    flyFor(sim, s, fly(s, 0, 0), 4);
    expect(e.mode).toBe("fly");
    expect(e.z).toBeCloseTo(QUAD.cruise, 1);
  });
});

describe("piloting", () => {
  test("the stick pushes it with inertia: it gathers speed, leans into the push, and drifts to a stop when let go", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 0, 0), 4);
    expect(e.mode).toBe("fly");
    flyFor(sim, s, fly(s, 1, 0), 0.1);
    const early = e.vx;
    expect(e.ax).toBeGreaterThan(0);
    flyFor(sim, s, fly(s, 1, 0), 2);
    expect(early).toBeLessThan(e.vx * 0.5);
    expect(e.vx).toBeGreaterThan(QUAD.speed * 0.95);
    expect(e.vx).toBeLessThanOrEqual(QUAD.speed + 1e-9);
    const x = e.x;
    flyFor(sim, s, fly(s, 0, 0), 0.25);
    // Let go, it slows with the push reversed, carrying on a while.
    expect(e.ax).toBeLessThan(0);
    expect(e.x).toBeGreaterThan(x + 1);
    flyFor(sim, s, fly(s, 0, 0), 3);
    expect(Math.abs(e.vx)).toBeLessThan(0.05);
  });

  test("it turns to face where its pilot points, at its yaw rate", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 0, 0, 0, { x: e.x, y: e.y - 20 }), 4);
    expect(e.angle).toBeCloseTo(-Math.PI / 2, 3);
  });

  test("the wheel moves the height it holds, a step a notch, between its lowest and highest", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 0, 0), 4);
    for (let i = 0; i < 10; i++) {
      flyFor(sim, s, fly(s, 0, 0, BUTTON.Prev), TICK_DT);
      flyFor(sim, s, fly(s, 0, 0), TICK_DT);
    }
    expect(e.alt).toBe(QUAD.maxAlt);
    flyFor(sim, s, fly(s, 0, 0), 3);
    expect(e.z).toBeCloseTo(QUAD.maxAlt, 1);
    for (let i = 0; i < 20; i++) flyFor(sim, s, fly(s, 0, 0, BUTTON.Next), TICK_DT);
    expect(e.alt).toBe(QUAD.minAlt);
  });

  test("the pilot's body stays put and is a body: a round finds it while it flies", () => {
    const sim = droneSim({ rules: { godMode: false } });
    const s = pilotAt(sim, 30.5, 20.5);
    launchKit(sim, s);
    const enemy = addAt(sim, 38.5, 20.5, { team: 1, aim: Math.PI, primary: "carbine" });
    const hp = s.hp;
    const log = runTicks(sim, 3, () => new Map([[s.id, fly(s, 1, 0)], [enemy.id, cmd({ aimAngle: Math.PI, aimDist: 8, buttons: BUTTON.Fire })]]));
    expect(of(log, "hit")).toEqual([expect.objectContaining({ targetId: s.id, targetKind: "soldier" })]);
    expect(s.hp).toBeLessThan(hp);
    expect(s.alive).toBe(true);
    expect(s.seat).toBeGreaterThanOrEqual(0);
    expect([s.x, s.y]).toEqual([30.5, 20.5]);
  });

  test("its pilot's death cuts the seat: the drone flies home on its own", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 1, 0), 4);
    s.hp = 1;
    const log = runTicks(sim, 1, () => new Map([[s.id, fly(s, 1, 0)]]));
    expect(of(log, "seat")).toEqual([]);
    sim.state.soldiers.find((o) => o.id === s.id)!.alive = true;
    // Killed outright:
    const killer = addAt(sim, 33.5, 20.5, { team: 1, aim: Math.PI, primary: "carbine" });
    runTicks(sim, 64, () => new Map([[killer.id, cmd({ aimAngle: Math.PI, aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(s.alive).toBe(false);
    expect(s.seat).toBe(-1);
    expect(e.seats).toEqual([-1]);
    expect(["home", "land", "idle"]).toContain(e.mode);
  });
});

describe("handing control back", () => {
  test("E hands control back: the soldier's own item comes back up, and the drone flies home and lands where it rose", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    const home = { x: e.homeX, y: e.homeY };
    flyFor(sim, s, fly(s, 1, 0.4), 4);
    expect(Math.hypot(e.x - home.x, e.y - home.y)).toBeGreaterThan(20);
    const log = flyFor(sim, s, fly(s, 0, 0, BUTTON.Use), TICK_DT);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, entityId: e.id, taken: false, reason: "left" })]);
    expect(of(log, "switch")).toHaveLength(1);
    expect(s.seat).toBe(-1);
    // Its own legs again at once; the drone on its way home the same tick.
    expect(of(log, "drone").map((d) => d.what)).toEqual(["home"]);
    const after = runTicks(sim, 64 * 12, () => new Map([[s.id, cmd({ moveY: 0 })]]));
    expect(of(after, "drone").map((d) => d.what)).toEqual(["descend", "land"]);
    expect(e.mode).toBe("idle");
    const land = of(after, "drone").find((d) => d.what === "land")!;
    expect(land.x).toBeCloseTo(home.x, 1);
    expect(land.y).toBeCloseTo(home.y, 1);
    expect(land.z).toBeCloseTo(LEG, 6);
  });

  test("landed, a kit's drone lies there until E picks it up: meanwhile its kit is used up and nothing flies", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    expect(s.items.find((it) => it.def === KIT)?.count).toBe(0);
    flyFor(sim, s, fly(s, 1, 0), 3);
    flyFor(sim, s, fly(s, 0, 0, BUTTON.Use), TICK_DT);
    // The owner walks off meanwhile: the drone lands where it rose and stays there.
    const log = runTicks(sim, 64 * 12, (i) => new Map([[s.id, cmd({ moveX: i < 64 * 2 ? -1 : 0 })]]));
    expect(s.x).toBeLessThan(25);
    expect(of(log, "drone").map((d) => d.what)).toEqual(["descend", "land"]);
    expect([drones(sim), e.mode]).toEqual([[e], "idle"]);
    // The kit raised and Fire held: nothing to launch.
    arm(sim, s, KIT);
    runTicks(sim, 64 * 2, () => new Map([[s.id, cmd({ aimAngle: s.aim, aimDist: 3, buttons: BUTTON.Fire })]]));
    expect([drones(sim), s.seat]).toEqual([[e], -1]);
    // To it, E: the kit is carried again, the drone gone — and it flies again.
    s.x = e.x - 1;
    s.y = e.y;
    const taken = runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(taken, "drone")).toEqual([expect.objectContaining({ droneId: e.id, what: "pickup", by: s.id })]);
    expect(drones(sim)).toHaveLength(0);
    expect(s.items.find((it) => it.def === KIT)?.count).toBe(1);
    s.x = 30.5;
    arm(sim, s, KIT);
    const again = launchKit(sim, s);
    expect(again.id).not.toBe(e.id);
    expect(again.battery).toBeGreaterThan(QUAD.battery - 0.5);
    expect(again.bombs).toBe(QUAD.bombs);
    expect(s.seat).toBe(again.id);
  });

  test("under infinite ammo (the kit never used up) it still lies there, and E packs it into the kit carried", () => {
    const sim = droneSim({ rules: { infiniteAmmo: true } });
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 1, 0), 2);
    flyFor(sim, s, fly(s, 0, 0, BUTTON.Use), TICK_DT);
    runTicks(sim, 64 * 10);
    expect(drones(sim)).toEqual([e]);
    s.x = e.x - 1;
    s.y = e.y;
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(drones(sim)).toHaveLength(0);
    expect(s.items.filter((it) => it.def === KIT).map((it) => it.count)).toEqual([1]);
  });

  test("the kit's key hands control back as E does", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 1, 0), 2);
    const log = runTicks(sim, 1, () => new Map([[s.id, { ...fly(s, 0, 0), slot: 5 }]]));
    expect(of(log, "seat")).toEqual([expect.objectContaining({ taken: false, reason: "left" })]);
    expect(s.seat).toBe(-1);
    runTicks(sim, 2);
    expect(e.mode).toBe("home");
  });

  test("its owner dead, it lies where it landed, switched off: E by it picks it up — the kit is carried again", () => {
    const sim = droneSim({ rules: { godMode: false, respawnDelay: 999 } });
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 1, 0), 3);
    const killer = addAt(sim, 33.5, 20.5, { team: 1, aim: Math.PI, primary: "carbine" });
    runTicks(sim, 64, () => new Map([[killer.id, cmd({ aimAngle: Math.PI, aimDist: 3, buttons: BUTTON.Fire })]]));
    expect(s.alive).toBe(false);
    runTicks(sim, 64 * 12);
    expect(e.mode).toBe("idle");
    const mate = addAt(sim, e.x - 1, e.y, { team: 0 });
    const log = runTicks(sim, 2, (i) => new Map([[mate.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    expect(of(log, "drone")).toEqual([expect.objectContaining({ what: "pickup", by: mate.id })]);
    expect(drones(sim)).toHaveLength(0);
    expect(mate.items.find((it) => it.def === KIT)?.count).toBe(1);
  });
});

describe("the station", () => {
  test("E at the table flies its drone off the pad: the soldier steps behind the table and stands there to fly it", () => {
    const sim = droneSim();
    const st = station(sim);
    expect(st.docked).toBe(true);
    const s = addAt(sim, STATION.x - 1.5, STATION.y + 0.4);
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    const e = drone(sim);
    expect(st.docked).toBe(false);
    expect(st.drone).toBe(e.id);
    expect(e.station).toBe(st.id);
    expect(s.seat).toBe(e.id);
    expect(s.x).toBeCloseTo(STATION.x + TABLE.operator.x, 6);
    expect(e.x).toBeCloseTo(STATION.x + TABLE.pad.x, 6);
    expect(e.z).toBeCloseTo(TABLE.pad.z + LEG, 6);
    flyFor(sim, s, fly(s, 0, 0), 1);
    expect(s.crouch).toBe(0);
    expect(Math.hypot(s.x - STATION.x, s.y - STATION.y)).toBeLessThan(STATION_REACH);
  });

  test("let go, its drone lands back on the pad and docks: out of the world, charging, its clamp restocked", () => {
    const sim = droneSim();
    const st = station(sim);
    const s = addAt(sim, STATION.x - 1.2, STATION.y);
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    const e = drone(sim);
    flyFor(sim, s, fly(s, 1, 0), 5);
    e.bombs = 0;
    const let_go = flyFor(sim, s, fly(s, 0, 0, BUTTON.Use), TICK_DT);
    const log = runTicks(sim, 64 * 15);
    expect([...of(let_go, "drone"), ...of(log, "drone")].map((d) => d.what)).toEqual(["home", "descend", "dock"]);
    expect(drones(sim)).toHaveLength(0);
    expect(st.docked).toBe(true);
    expect(st.bombs).toBe(QUAD.bombs);
    const charge = st.battery;
    expect(charge).toBeLessThan(QUAD.battery);
    runTicks(sim, 64 * 5);
    expect(st.battery).toBeGreaterThan(charge);
  });

  test("a lost drone is replaced on the pad after the definition's restock", () => {
    const sim = droneSim();
    const st = station(sim);
    const s = addAt(sim, STATION.x - 1.2, STATION.y);
    runTicks(sim, 2, (i) => new Map([[s.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    const e = drone(sim);
    flyFor(sim, s, fly(s, 0, 0), 4);
    e.battery = TICK_DT / 2;
    runTicks(sim, 1, () => new Map([[s.id, fly(s, 0, 0)]]));
    expect(e.mode).toBe("fall");
    expect(st.drone).toBe(-1);
    expect(st.docked).toBe(false);
    runTicks(sim, Math.round((QUAD.restock - 1) * 64));
    expect(st.docked).toBe(false);
    runTicks(sim, 64 * 1.5);
    expect(st.docked).toBe(true);
    expect(st.battery).toBe(QUAD.battery);
  });

  test("soldiers walk round the table", () => {
    const sim = droneSim();
    const s = addAt(sim, STATION.x, STATION.y - 3);
    runTicks(sim, 64 * 2, () => new Map([[s.id, cmd({ moveY: 1 })]]));
    expect(Math.hypot(s.x - STATION.x, s.y - STATION.y)).toBeGreaterThanOrEqual(TABLE.foot.r + s.radius - 1e-6);
  });
});

describe("the battery and the link", () => {
  test("flying drains the battery: flat, a kit's drone sets itself down where it is, and its pilot's feed cuts back", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    const before = e.battery;
    flyFor(sim, s, fly(s, 0, 0), 5);
    expect(before - e.battery).toBeCloseTo(5, 9);
    flyFor(sim, s, fly(s, 1, 0), 1);
    e.battery = 1;
    const log = flyFor(sim, s, fly(s, 0, 0), 1.2);
    // Over open floor: straight down at once.
    expect(of(log, "drone").map((d) => d.what)).toEqual(["flat", "descend"]);
    expect(of(log, "seat")).toEqual([expect.objectContaining({ soldierId: s.id, taken: false, reason: "lost" })]);
    const at = { x: e.x, y: e.y };
    const down = runTicks(sim, 64 * 8);
    expect(of(down, "drone").map((d) => d.what)).toEqual(["land"]);
    // Down whole where it was, not broken: E picks it up.
    expect([e.mode, e.battery]).toEqual(["idle", 0]);
    expect(Math.hypot(e.x - at.x, e.y - at.y)).toBeLessThan(2);
    expect(e.z).toBeCloseTo(LEG, 6);
  });

  test("flat over a roof, it sets itself down on the nearest open floor; a station's drone, flat, still falls", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 23.5, 26.5, Math.PI / 2);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 0, 1), 0.5);
    flyFor(sim, s, fly(s, 0, 0), 2);
    e.x = (ARCADE.x0 + ARCADE.x1) / 2;
    e.y = (ARCADE.y0 + ARCADE.y1) / 2;
    e.vx = 0;
    e.vy = 0;
    e.battery = TICK_DT / 2;
    runTicks(sim, 64 * 10);
    expect(e.mode).toBe("idle");
    const under = e.x > ARCADE.x0 && e.x < ARCADE.x1 && e.y > ARCADE.y0 && e.y < ARCADE.y1;
    expect(under).toBe(false);
    expect(Math.min(e.x - ARCADE.x0 + 0.5, ARCADE.x1 + 0.5 - e.x, e.y - ARCADE.y0 + 0.5, ARCADE.y1 + 0.5 - e.y)).toBeLessThan(1.5);
    // The station's.
    const other = addAt(sim, STATION.x - 1.2, STATION.y, { team: 0 });
    runTicks(sim, 2, (i) => new Map([[other.id, cmd({ buttons: i === 0 ? BUTTON.Use : 0 })]]));
    const st = drones(sim).find((d) => d.station >= 0)!;
    flyFor(sim, other, fly(other, 0, 0), 2);
    st.battery = TICK_DT / 2;
    const log = runTicks(sim, 2);
    expect(of(log, "drone").map((d) => d.what)).toEqual(["flat"]);
    expect(st.mode).toBe("fall");
  });

  test("the link: its reach in the open, a fifth less for each wall between, clear to 60 % of it, gone at it", () => {
    const sim = droneSim();
    const view = linkView();
    linkOf(sim.map, QUAD, 20, 20, 0.85, 50, 20, 10, view);
    expect(view.walls).toBe(0);
    expect(view.reach).toBe(QUAD.range);
    expect(view.quality).toBe(1);
    // Behind the wall (3 tiles thick, 4 m tall... well, tall blocks): one wall between.
    expect(wallsBetween(sim.map, WALL_X + 5, 20, 0.85, WALL_X - 10, 20, 10)).toBe(1);
    linkOf(sim.map, QUAD, WALL_X + 5, 20, 0.85, WALL_X - 30, 20, 10, view);
    expect(view.reach).toBeCloseTo(QUAD.range * 0.8, 9);
    expect(view.quality).toBeLessThan(1);
    // High over the wall from a pilot standing well back: the line clears the wall's top.
    expect(wallsBetween(sim.map, WALL_X + 30, 20, 0.85, WALL_X - 5, 20, 12)).toBe(0);
  });

  test("beyond its reach for half a second the link is lost: the pilot is back in its body, the drone sets itself down", () => {
    const sim = droneSim();
    const s = pilotAt(sim, 5.5, 12.5);
    const e = launchKit(sim, s);
    flyFor(sim, s, fly(s, 0, 0), 4);
    let lost = false;
    let beyond = 0;
    for (let t = 0; t < 12 && !lost; t += TICK_DT) {
      const log = flyFor(sim, s, fly(s, 1, 0), TICK_DT);
      lost = of(log, "drone").some((d) => d.what === "lost");
      const d = Math.hypot(e.x - s.x, e.y - s.y, e.z - 0.85);
      if (!lost) beyond = d > QUAD.range ? beyond + TICK_DT : 0;
    }
    expect(lost).toBe(true);
    // Lost as it had been beyond its reach (60 m: nothing between) for half a second.
    expect(beyond).toBeGreaterThanOrEqual(QUAD.lostAfter - 2 * TICK_DT);
    expect(beyond).toBeLessThanOrEqual(QUAD.lostAfter + TICK_DT);
    expect(e.signal).toBeLessThan(0.05);
    expect(s.seat).toBe(-1);
    const at = { x: e.x, y: e.y };
    runTicks(sim, 64 * 8);
    expect(e.mode).toBe("idle");
    expect(Math.hypot(e.x - at.x, e.y - at.y)).toBeLessThan(3);
  });
});

describe("bots", () => {
  test("a bot never launches a drone (no bot flies one), and one whose drone lies landed does not get it back by itself", () => {
    const sim = droneSim({ rules: { botsAi: true, botsFire: false } });
    const bot = addAt(sim, 40.5, 12.5, { isBot: true });
    arm(sim, bot, KIT);
    runTicks(sim, 64 * 6);
    expect(drones(sim)).toHaveLength(0);
    // A drone of its own lying landed (as one recalled lies): its kit stays used up — only E takes it back.
    const s = pilotAt(sim, 30.5, 20.5);
    const e = launchKit(sim, s);
    e.owner = bot.id;
    bot.items.find((it) => it.def === KIT)!.count = 0;
    flyFor(sim, s, fly(s, 0, 0, BUTTON.Use), TICK_DT);
    runTicks(sim, 64 * 8);
    expect([e.mode, bot.items.find((it) => it.def === KIT)!.count]).toEqual(["idle", 0]);
  });
});

describe("determinism", () => {
  test("the same commands fly the same flight: the same states and the same logs", () => {
    const run = () => {
      const sim = droneSim();
      const s = pilotAt(sim, 30.5, 20.5);
      launchKit(sim, s);
      const log = runTicks(sim, 64 * 12, (i) => new Map([[s.id, fly(s, Math.sin(i / 50), Math.cos(i / 37), i % 97 === 0 ? BUTTON.Fire : i === 700 ? BUTTON.Use : i % 31 === 0 ? BUTTON.Prev : 0, { x: 40 + (i % 13), y: 10 })]]));
      return { hash: sim.stateHash(), log: JSON.stringify(log) };
    };
    const a = run();
    const b = run();
    expect(a.hash).toBe(b.hash);
    expect(a.log).toBe(b.log);
  });
});
