/**
 * Regression suite for Track 1C (FoW / interest / ping / spectator / Base War possess leaks).
 * Covers:
 * 1. Competitive spectator FoW bypass (mode-strike.ts, server/team-change.ts)
 * 2. Strike planted bomb `defuser` broadcast map-wide (sim/interest/kinds.ts, state-for.ts)
 * 3. Entity-ping wallhack & live vehicle tracker (sim/pings.ts)
 * 4. Through-wall FoW & event leaks (sim/interest/kinds.ts, events-for.ts, event-classes.ts, bodies.ts, state-for.ts)
 * 5. Base War possess infinite ammo / weapon duplication (sim/basewar/possess.ts)
 */
import { describe, expect, test } from "bun:test";
import { changeTeam, NO_SPECTATORS, watchPlace, type TeamHost } from "../src/server/team-change";
import { Seating } from "../src/server/seating";
import type { SeatView } from "../src/server/seat";
import { BUTTON } from "../src/sim/command";
import { DRONES, VEHICLES } from "../src/sim/content";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { placeDoor } from "../src/sim/doors/door";
import { launchDrone } from "../src/sim/drone/drone";
import type { DroneEntity } from "../src/sim/drone/types";
import { PICKUP, spawnDrop } from "../src/sim/drops";
import { createKnowledge, LIGHT, stateFor } from "../src/sim/interest";
import { SOUND_GRID } from "../src/sim/interest/events-for";
import { playerView } from "../src/sim/perception/player";
import { newItem } from "../src/sim/items/inventory";
import { heldItem } from "../src/sim/loadout";
import { parseMap } from "../src/sim/map-parser";
import type { MapDef } from "../src/sim/map-types";
import { Sim } from "../src/sim/sim";
import { BOMB_KIND, type BombEntity } from "../src/sim/strike/bomb-types";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { HEIST_MODE } from "../src/sim/heist/types";
import { spawnSquad, UNIT, type UnitEntity } from "../src/sim/units";
import { spawnVehicle } from "../src/sim/vehicles/vehicle";
import type { VehicleEntity } from "../src/sim/vehicles/types";
import { baseWarSim, order, play, player, war } from "./basewar-fixtures";
import { EAST, got, inFrame, NEAR, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, arm, cmd, letGo } from "./sim-fixtures";
import { BOMB_SLOT, bombOf, carrierOf, PLANT, stand, ticks } from "./strike-bomb-fixtures";
import { goLive, QUICK, SPOT, strikeSim } from "./strike-fixtures";

/** 64 x 24 yard bisected from top to bottom by an unbroken tall wall at x = 20 (zero LOS across). */
function splitYard(): MapDef {
  const rows: string[] = [];
  for (let y = 0; y < 24; y++) {
    let row = "";
    for (let x = 0; x < 64; x++) {
      const edge = x === 0 || y === 0 || x === 63 || y === 23;
      const wall = x === 20;
      row += edge || wall ? "H" : x === 3 && y === 12 ? "A" : x === 60 && y === 12 ? "B" : ".";
    }
    rows.push(row);
  }
  return { id: "test-split-yard", name: "Split yard", map: rows };
}
const SPLIT_YARD = parseMap(splitYard());

function fakeHost(seating: Seating): TeamHost {
  return {
    seating,
    seated(_seat, sim, side, watch) {
      if (watch) return watchPlace(sim, side);
      return typeof side === "number" ? { watches: side } : { refused: "no" };
    },
  };
}

describe("1. competitive spectator FoW bypass", () => {
  test("competitive Strike disables allowSpectators by default while Strike Practice and TDM keep it on", () => {
    const strike = new Sim(VIEW_YARD, { seed: 1, mode: STRIKE_MODE, rules: { botsAi: false } });
    const practice = new Sim(VIEW_YARD, { seed: 1, mode: STRIKE_PRACTICE_MODE, rules: { botsAi: false } });
    const tdm = new Sim(VIEW_YARD, { seed: 1, mode: "tdm", rules: { botsAi: false } });

    expect(strike.state.rules.allowSpectators).toBe(false);
    expect(watchPlace(strike, undefined)).toEqual({ refused: NO_SPECTATORS });
    expect(watchPlace(strike, 0)).toEqual({ refused: NO_SPECTATORS });

    expect(practice.state.rules.allowSpectators).toBe(true);
    expect(watchPlace(practice, undefined)).toEqual({ watches: -1 });
    expect(tdm.state.rules.allowSpectators).toBe(true);
    expect(watchPlace(tdm, undefined)).toEqual({ watches: -1 });
  });

  test("side-restricted modes (Strike, Heist) never hand out omniscient watches: -1 even when allowSpectators is enabled", () => {
    const strike = new Sim(VIEW_YARD, { seed: 2, mode: STRIKE_MODE, rules: { botsAi: false, allowSpectators: true } });
    const heist = new Sim(VIEW_YARD, { seed: 2, mode: HEIST_MODE, rules: { botsAi: false, allowSpectators: true } });

    for (const sim of [strike, heist]) {
      const noSide = watchPlace(sim, undefined);
      expect(typeof noSide === "object" && "refused" in noSide).toBe(true);
      const negSide = watchPlace(sim, -1);
      expect(typeof negSide === "object" && "refused" in negSide).toBe(true);
      expect(watchPlace(sim, 0)).toEqual({ watches: 0 });
      expect(watchPlace(sim, 1)).toEqual({ watches: 1 });
    }
  });

  test("a player switching to spectate in a side-restricted mode stays bound to their own side and cannot watch enemies", () => {
    const sim = new Sim(VIEW_YARD, { seed: 3, mode: STRIKE_MODE, rules: { botsAi: false, allowSpectators: true } });
    const s = addAt(sim, WEST.x, WEST.y, { team: 0, name: "raider" });
    const host = fakeHost(new Seating());
    const seat: SeatView = { id: 1, name: "raider", soldier: s.id, watcher: false, side: 0, later: false, operator: false };

    // Asking to watch enemy side (1) while on team 0 must be refused.
    const enemyWatch = changeTeam(host, seat, sim, 1, true);
    expect(typeof enemyWatch === "object" && "refused" in enemyWatch).toBe(true);

    // Asking to watch without specifying a side must bind to own team (0), never -1.
    const ownWatch = changeTeam(host, seat, sim, undefined, true);
    expect(ownWatch).toEqual({ watches: 0 });
  });
});

describe("2. Strike planted bomb defuser mask", () => {
  test("planted bomb hides defuser from attackers without LOS while showing it to defending teammates, LOS attackers, and spectators", () => {
    const sim = strikeSim(QUICK);
    const a1 = addAt(sim, 3.5, 2.5, { team: 0, name: "a1" });
    const a2 = addAt(sim, 3.5, 3.5, { team: 0, name: "a2" });
    const d1 = addAt(sim, 30.5, 2.5, { team: 1, name: "d1", aim: Math.PI });
    const d2 = addAt(sim, 30.5, 3.5, { team: 1, name: "d2", aim: Math.PI });
    goLive(sim);
    const carrier = carrierOf(sim);
    const otherAttacker = carrier === a1 ? a2 : a1;

    // Plant on A site (east of middle block x 14-19).
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    stand(sim, otherAttacker, SPOT.site.x + 1, SPOT.site.y);
    stand(sim, d1, SPOT.site.x, SPOT.site.y + 1);
    stand(sim, d2, SPOT.west.x, SPOT.west.y);
    const served = serve(sim, [carrier.id, otherAttacker.id, d1.id, d2.id, -1]);

    served.step(new Map([[carrier.id, cmd({ aimAngle: carrier.aim, slot: BOMB_SLOT })]]));
    for (let i = 0; i < ticks(BOMB_ITEM.drawTime + 0.05); i++) served.step();
    for (let i = 0; i < ticks(PLANT + 0.1); i++) {
      served.step(new Map([[carrier.id, cmd({ aimAngle: carrier.aim, buttons: BUTTON.Fire })]]));
    }

    const realBomb = bombOf(sim);
    expect(realBomb).toBeDefined();
    // Move carrier west of the middle block (no LOS to site/defuser); keep otherAttacker in plain sight of the bomb.
    stand(sim, carrier, 10.5, 5.5);
    stand(sim, otherAttacker, realBomb!.x + 1, realBomb!.y);
    stand(sim, d1, realBomb!.x, realBomb!.y);
    stand(sim, d2, 10.5, 5.5); // far defender with no LOS to bomb, but same team as d1
    served.step();
    // Defender d1 holds Use to defuse.
    served.step(new Map([[d1.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));
    served.step(new Map([[d1.id, cmd({ aimAngle: 0, buttons: BUTTON.Use })]]));

    expect(realBomb!.defuser).toBe(d1.id);
    const bombIn = (id: number) => served.frame(id).state.entities.find((e) => e.kind === BOMB_KIND) as BombEntity | undefined;

    // Attacker without LOS knows bomb is planted, but MUST NOT see defuser.
    expect(bombIn(carrier.id)).toBeDefined();
    expect(bombIn(carrier.id)!.defuser).toBe(-1);

    // Defending teammate (even far away) sees who is defusing.
    expect(bombIn(d2.id)!.defuser).toBe(d1.id);
    // Attacker with direct LOS sees who is defusing.
    expect(bombIn(otherAttacker.id)!.defuser).toBe(d1.id);
    // Omniscient spectator sees who is defusing.
    expect(bombIn(-1)!.defuser).toBe(d1.id);
  });
});

describe("3. entity-ping wallhack & live vehicle tracker", () => {
  test("cannot attach a ping to an unseen entity behind a wall when fogOfWar is enabled", () => {
    const sim = new Sim(SPLIT_YARD, { seed: 4, mode: "tdm", rules: { botsAi: false, fogOfWar: true } });
    const me = addAt(sim, 10.5, 12.5, { team: 0, aim: 0 });
    const foe = addAt(sim, 28.5, 12.5, { team: 1, aim: Math.PI });
    spawnDrop(sim, foe, newItem(sim.state, "ak47"), 0, { speed: 0, up: 0 }, { x: 28.5, y: 12.5, z: 0 });
    const pickup = sim.world.all(PICKUP)[0]!;
    const car = spawnVehicle(sim, VEHICLES.all[0]!, 30.5, 12.5, 0);
    sim.step(letGo(sim, new Map()));

    // Try pinging unseen pickup by its entity ID.
    sim.step(letGo(sim, new Map([[me.id, cmd({ ping: { kind: 0, x: 12, y: 12, target: pickup.id } })]])));
    const p1 = sim.state.pings.at(-1)!;
    expect(p1.target).toBe(-1);
    expect([p1.x, p1.y]).toEqual([12, 12]);

    // Try pinging unseen vehicle by its entity ID.
    sim.step(letGo(sim, new Map([[me.id, cmd({ ping: { kind: 0, x: 13, y: 12, target: car.id } })]])));
    const p2 = sim.state.pings.at(-1)!;
    expect(p2.target).toBe(-1);
    expect([p2.x, p2.y]).toEqual([13, 12]);
  });

  test("a ping on a visible vehicle stops tracking once the vehicle moves out of sight", () => {
    const sim = new Sim(VIEW_YARD, { seed: 5, mode: "tdm", rules: { botsAi: false, fogOfWar: true } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, aim: 0 });
    const car = spawnVehicle(sim, VEHICLES.all[0]!, NEAR.x, NEAR.y, 0);
    sim.step(letGo(sim, new Map()));

    // Ping visible vehicle.
    sim.step(letGo(sim, new Map([[me.id, cmd({ ping: { kind: 0, x: car.x, y: car.y, target: car.id } })]])));
    const ping = sim.state.pings[0]!;
    expect(ping.target).toBe(car.id);
    expect(ping.seen).toBe(true);
    const lastX = ping.x;
    const lastY = ping.y;

    // Move vehicle behind the tall wall (out of LOS).
    car.x = EAST.x + 6;
    car.y = EAST.y;
    sim.step(letGo(sim, new Map()));

    expect(ping.seen).toBe(false);
    expect([ping.x, ping.y]).toEqual([lastX, lastY]);
  });
});

describe("4. through-wall FoW & event leaks", () => {
  test("4a. heard-only enemy vehicles and drones mask seats, owner, and mount state/aim", () => {
    const sim = new Sim(SPLIT_YARD, { seed: 6, mode: "tdm", rules: { botsAi: false } });
    const me = addAt(sim, 10.5, 12.5, { team: 0, aim: 0 });
    const driver = addAt(sim, 28.5, 12.5, { team: 1, aim: Math.PI });
    const pilot = addAt(sim, 28.5, 16.5, { team: 1, aim: Math.PI });

    const carDef = VEHICLES.all.find((v) => v.mounts.length > 0) ?? VEHICLES.all[0]!;
    const car = spawnVehicle(sim, carDef, 28.5, 12.5, 0.25);
    car.owner = driver.id;
    car.team = 1;
    car.seats[0] = driver.id;
    driver.seat = car.id;
    driver.seatIndex = 0;
    if (car.mounts[0]) {
      car.mounts[0].yaw = 2.5;
      car.mounts[0].fireCooldown = 0.4;
      car.mounts[0].item.mag = 17;
    }

    const drone = launchDrone(sim, DRONES.all[0]!, pilot, { x: 28.5, y: 16.5, z: 0, angle: 0.4 }, 77);
    drone.mode = "fly";
    drone.z = 2.0; // below tall wall so unseen across x = 20
    drone.seats[0] = pilot.id;
    pilot.seat = drone.id;
    pilot.seatIndex = 0;

    const served = serve(sim, [me.id]);
    served.step();
    const f = served.frame(me.id);

    const seenCar = f.state.entities.find((e) => e.id === car.id) as VehicleEntity | undefined;
    expect(seenCar).toBeDefined(); // heard by hum for engine audio
    expect(seenCar!.owner).toBe(-1);
    expect(seenCar!.seats.every((id) => id === -1)).toBe(true);
    if (seenCar!.mounts[0]) {
      expect(seenCar!.mounts[0].yaw).toBe(seenCar!.angle);
      expect(seenCar!.mounts[0].fireCooldown).toBe(0);
      expect(seenCar!.mounts[0].item.mag).toBe(0);
    }

    const seenDrone = f.state.entities.find((e) => e.id === drone.id) as DroneEntity | undefined;
    expect(seenDrone).toBeDefined(); // heard by hum for rotor audio
    expect(seenDrone!.owner).toBe(-1);
    expect(seenDrone!.station).toBe(-1);
    expect(seenDrone!.seats.every((id) => id === -1)).toBe(true);
  });

  test("4b. unseen heard events quantize coords, suppress player death heard, and hush entity/endpoint/weapon details", () => {
    const sim = new Sim(SPLIT_YARD, { seed: 7, mode: "tdm", rules: { botsAi: false } });
    // Stand west of wall x=20 facing west so screen leans west; short-range unseen sounds at x=22.37 are within 9 m,
    // while glowing warp/transit at x=36.37 are off-screen yet within 42-50 m earshot.
    const me = addAt(sim, 17.5, 12.5, { team: 0, aim: Math.PI });
    const foe = addAt(sim, 22.37, 12.63, { team: 1, aim: Math.PI });
    const door = placeDoor(sim, { kind: "door", x: 24.5, y: 12.5, angle: 0 });
    const served = serve(sim, [me.id]);
    served.step();

    // Emit unseen events behind the wall within earshot.
    sim.emit("death", { victimId: foe.id, victimKind: "soldier", killerId: 99, source: "carbine", x: 22.37, y: 12.63, angle: 1.2, headshot: true });
    sim.emit("door", { entityId: door.id, def: door.def, soldierId: foe.id, what: "open", loud: false, x: 24.37, y: 12.63 });
    sim.emit("vehicleSwitch", { entityId: 502, def: "humvee", soldierId: foe.id, x: 24.37, y: 12.63, what: "start", on: true });
    sim.emit("warp", { soldierId: foe.id, otherId: -1, sourceId: 503, how: "blink", item: "blink", x: 58.81, y: 20.19, x2: 46.37, y2: 12.63 });
    sim.emit("transit", { what: "soldier", id: foe.id, from: 504, to: 505, x: 58.81, y: 20.19, z: 0.2, x2: 46.37, y2: 12.63, z2: 0.2, turn: 1.5 });
    sim.emit("beam", { soldierId: foe.id, targetId: 88, item: "laser", x0: 24.37, y0: 12.63, z0: 1.2, x1: 36.89, y1: 19.44, z1: 1.2, hop: 0, end: "wall", surface: "stone", nx: 1, ny: 0, nz: 0, pulse: true, burning: true });
    sim.emit("arc", { soldierId: foe.id, fromId: 87, targetId: 88, targetKind: "soldier", jump: 0, item: "tesla", x0: 24.37, y0: 12.63, z0: 1.2, x1: 36.89, y1: 19.44, z1: 1.2, damage: 25, hold: 0.2, wet: 1, blocked: true });
    sim.emit("switch", { soldierId: foe.id, slot: 2, from: "pistol", to: "awp", drawTime: 0.8 });
    sim.emit("pin", { soldierId: foe.id, kind: "he" });
    sim.emit("throw", { soldierId: foe.id, grenadeId: 506, kind: "he", x: 22.37, y: 12.63, z: 1.2, vx: 12, vy: 3, vz: 4, lob: true });
    sim.emit("busy", { soldierId: foe.id, state: "start", what: "defuse", item: "kit", time: 5 });
    sim.emit("stance", { soldierId: foe.id, x: 22.37, y: 12.63, crouch: true });
    served.step();

    const f = served.frame(me.id);
    const heard = got(f, "heard");

    // Player death out of sight gives locationless `kill`, never a `heard` event.
    expect(got(f, "kill")).toHaveLength(1);
    expect(heard.filter((h) => h.of === "death")).toEqual([]);

    // Every heard event coordinate is quantized to SOUND_GRID.
    for (const h of heard) {
      expect(h.x).toBe(Math.round(h.x / SOUND_GRID) * SOUND_GRID);
      expect(h.y).toBe(Math.round(h.y / SOUND_GRID) * SOUND_GRID);
      expect(h.z).toBe(Math.round(h.z / SOUND_GRID) * SOUND_GRID);
    }

    const byOf = (of: string) => heard.find((h) => h.of === of)!;
    expect((byOf("door").event as Record<string, unknown>).entityId).toBe(-1);
    expect((byOf("vehicleSwitch").event as Record<string, unknown>).entityId).toBe(-1);

    // Endpoints of warp/transit/beam/arc must not leak unseen remote coordinates.
    const wEv = byOf("warp").event as Record<string, number>;
    expect([wEv.x, wEv.y, wEv.x2, wEv.y2]).toEqual([byOf("warp").x, byOf("warp").y, byOf("warp").x, byOf("warp").y]);
    const tEv = byOf("transit").event as Record<string, number>;
    expect([tEv.x, tEv.y, tEv.x2, tEv.y2, tEv.turn]).toEqual([byOf("transit").x, byOf("transit").y, byOf("transit").x, byOf("transit").y, 0]);
    const bEv = byOf("beam").event as Record<string, number>;
    expect([bEv.x0, bEv.y0, bEv.x1, bEv.y1, bEv.nx]).toEqual([byOf("beam").x, byOf("beam").y, byOf("beam").x, byOf("beam").y, 0]);
    const aEv = byOf("arc").event as Record<string, unknown>;
    expect([aEv.x0, aEv.y0, aEv.x1, aEv.y1, aEv.wet, aEv.blocked]).toEqual([byOf("arc").x, byOf("arc").y, byOf("arc").x, byOf("arc").y, 0, false]);

    // Weapon / item / work IDs & exact coords stripped on switch/pin/throw/busy/stance.
    expect((byOf("switch").event as Record<string, unknown>).to).toBe("");
    expect((byOf("pin").event as Record<string, unknown>).kind).toBe("");
    expect((byOf("throw").event as Record<string, unknown>).kind).toBe("");
    expect((byOf("throw").event as Record<string, unknown>).x).toBe(byOf("throw").x);
    expect((byOf("busy").event as Record<string, unknown>).what).toBe("");
    expect((byOf("busy").event as Record<string, unknown>).item).toBe("");
    expect((byOf("stance").event as Record<string, unknown>).x).toBe(byOf("stance").x);
  });

  test("4c. BY_EAR enemy hides presence script bag keys and strips s.busy timer/target fields", () => {
    const sim = new Sim(SPLIT_YARD, { seed: 8, mode: "tdm", rules: { botsAi: false } });
    const me = addAt(sim, 16.5, 12.5, { team: 0, aim: 0 });
    const foe = addAt(sim, 22.5, 12.5, { team: 1, aim: Math.PI });
    const gun = arm(sim, foe, "m134");
    gun.spin = 1;
    foe.busy = { what: "cuff", ref: 42, left: 2.34, total: 4.0, item: "cuffs", hold: 0, speed: 0.5, hurt: true };
    sim.state.scripts = {
      bags: {
        mod: {
          rng: 0,
          data: {},
          soldiers: { [String(foe.id)]: { pubKey: "ok", secretPresence: "leaked" } },
          entities: {},
          shown: { pubKey: "public", secretPresence: "presence" },
        },
      },
      events: [],
      inside: {},
      zones: [],
    };
    const filtered = stateFor(sim, playerView(sim, me.id), createKnowledge(sim)).state;
    const body = filtered.soldiers.find((s) => s.id === foe.id);
    expect(body).toBeDefined();
    expect(body!.busy).toEqual({ what: "cuff", ref: -1, left: 0, total: 0, item: "", hold: 0, speed: 0, hurt: false });
    const bag = filtered.scripts!.bags.mod!.soldiers[String(foe.id)];
    expect(bag).toEqual({ pubKey: "ok" });
  });

  test("4d. LIGHT.through is false: unbroken solid wall blocks flashlight/glow reveal while corner beam still reveals", () => {
    expect(LIGHT.through).toBe(false);
    // Unbroken wall: enemy shining flashlight (even right against wall!) or glowing status MUST NOT reveal.
    const sim = new Sim(SPLIT_YARD, { seed: 9, mode: "dm", rules: { botsAi: false } });
    const me = addAt(sim, 16.5, 12.5, { team: 0, aim: 0 });
    const foe = addAt(sim, 21.4, 12.5, { team: 0, aim: Math.PI }); // pressed against wall x=20 shining west into wall
    foe.flashlight = true;
    const served = serve(sim, [me.id]);
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();

    // Glowing status behind unbroken wall also must not reveal.
    foe.flashlight = false;
    foe.x = 24.5;
    foe.status.push({ id: "burning", amount: 1, hold: 5, source: "fire", by: -1, pulse: 0, carry: 0 });
    served.step();
    // Note: burning also hums (heard), so check specifically that lightShows does NOT trigger (x/y stay quantized or check BY_LIGHT).
    const glowingBody = inFrame(served.frame(me.id), foe.id);
    if (glowingBody) expect(glowingBody.x).not.toBe(foe.x); // not BY_LIGHT exact coords

    // Around a corner (VIEW_YARD): flashlight cone crossing onto visible floor STILL reveals via BY_LIGHT.
    const corner = new Sim(VIEW_YARD, { seed: 9, mode: "dm", rules: { botsAi: false } });
    const cMe = addAt(corner, WEST.x, WEST.y, { team: 0, aim: 0 });
    const cFoe = addAt(corner, EAST.x, EAST.y, { team: 0, aim: Math.PI / 2 });
    cFoe.flashlight = true;
    const cServed = serve(corner, [cMe.id]);
    cServed.step();
    expect(inFrame(cServed.frame(cMe.id), cFoe.id)).toBeDefined();
  });

  test("4e. reset event veils seed to 0 for filtered players and spectators", () => {
    const sim = new Sim(VIEW_YARD, { seed: 10, mode: "tdm", rules: { botsAi: false } });
    const me = addAt(sim, WEST.x, WEST.y, { team: 0 });
    const served = serve(sim, [me.id, -1]);
    served.step();
    sim.emit("reset", { seed: 987654321 });
    served.step();
    expect(got(served.frame(me.id), "reset")).toMatchObject([{ seed: 0 }]);
    expect(got(served.frame(-1), "reset")).toMatchObject([{ seed: 0 }]);
  });
});

describe("5. Base War possess ammo & weapon duplication", () => {
  function squad(sim: Sim, def: string, team: number, x: number): UnitEntity {
    const before = new Set(sim.world.all(UNIT).map((u) => u.id));
    spawnSquad(sim, { unit: def, team, owner: -1, x, y: 15, angle: 0, lane: -1, count: 1 });
    return sim.world.all(UNIT).find((u) => !before.has(u.id))!;
  }

  test("possess/release enforces cooldown and preserves unit ammo instead of refilling on every cycle", () => {
    const sim = baseWarSim({}, { rules: { infiniteAmmo: false } });
    const a = player(sim, 0);
    play(sim, 0.5);
    const u = squad(sim, "rifleman", 0, 30);

    expect(order(sim, a, "possess", u.id)).toBe("");
    const gun = heldItem(a)!;
    expect(gun.def).toBe("ak47");
    gun.mag = 3;
    gun.reserve = 12;

    expect(order(sim, a, "release")).toBe("");
    const back = sim.world.all(UNIT).find((x) => x.team === 0)!;
    expect([back.mounts[0]!.item.mag, back.mounts[0]!.item.reserve]).toEqual([3, 12]);

    // Immediate re-possess must be refused by cooldown.
    expect(order(sim, a, "possess", back.id)).toBe("cooldown");

    // Snapshot/loadState preserves cooldown and unit ammo deterministically.
    const snap = sim.snapshot();
    sim.loadState(snap);
    const a2 = sim.soldier(a.id)!;
    expect(order(sim, a2, "possess", back.id)).toBe("cooldown");

    // After cooldown expires, re-possess restores the saved mag/reserve (no infinite ammo refill).
    play(sim, 3.2);
    expect(order(sim, a2, "possess", back.id)).toBe("");
    const restored = heldItem(a2)!;
    expect([restored.def, restored.mag, restored.reserve]).toEqual(["ak47", 3, 12]);
    void war(sim);
  });

  test("dropping possessed unit weapon and releasing does not duplicate weapons on the floor", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    const u = squad(sim, "rifleman", 0, 30);

    expect(order(sim, a, "possess", u.id)).toBe("");
    // Drop the unit's ak47 on the floor.
    sim.step(letGo(sim, new Map([[a.id, cmd({ buttons: BUTTON.Drop })]])));
    const dropped = sim.world.all(PICKUP).filter((p) => p.rack < 0 && p.item.def === "ak47");
    expect(dropped).toHaveLength(1);

    // Releasing must reclaim/remove the dropped gun rather than duplicating a fresh one on the unit + floor.
    expect(order(sim, a, "release")).toBe("");
    const floorAfter = sim.world.all(PICKUP).filter((p) => p.rack < 0 && p.item.def === "ak47");
    expect(floorAfter).toHaveLength(0);
  });
});
