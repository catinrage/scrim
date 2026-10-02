/**
 * The debug harness's pokes are the sim's own operations (sim/debug-ops.ts),
 * dispatched like any action — from the debug API (`__scrim.arm`,
 * `__scrim.teleport`) and from the systems' helpers (`__scrim.ext.areas`,
 * `.deployables`, `.projectiles`, `.vehicles`), which keep their names and
 * answers for the scenarios. So a scenario's session is logged and replays,
 * and no client module reaches into the sim for it.
 */
import { describe, expect, test } from "bun:test";
import { createDebugApi } from "../src/client/debug";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { DUST_YARD } from "../src/maps/dust-yard";
import { ActionPlayback } from "../src/sim/actions";
import { AREA } from "../src/sim/areas/area";
import { debugAction } from "../src/sim/debug-ops";
import { MINE } from "../src/sim/deployables/mine";
import { held } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import { Sim } from "../src/sim/sim";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import type { ReplicaDriver } from "../src/client/replica-driver";
import { headlessGame } from "./game-fixtures";
import { knownState } from "../src/net/state-plan";
import { hashValue } from "../src/sim/hash";

type Helper = (...args: unknown[]) => unknown;
const ext = (track: string, name: string): Helper => DEBUG_EXT[track]![name] as unknown as Helper;

describe("the debug API and the systems' helpers dispatch the sim's debug operations", () => {
  test("the kit shortcuts and the teleport keep their answers, and are in the action log", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 1], settings: { botsAi: false } });
    const api = createDebugApi(game);
    // The API is the operator's hand on the match: what it answers and what it logs are the stepped sim's (the server's).
    const truth = game.authority;
    const logged = truth.actionLog.length;
    const it = api.arm("longshot", { mag: 2 });
    expect(it).toBe(held(truth.soldier(game.localId)!));
    expect(api.game.sim).toBe(truth);
    expect(it).toMatchObject({ def: "longshot", mag: 2 });
    // … and the game's own picture has it too, at once.
    expect(held(game.sim.soldier(game.localId)!)).toMatchObject({ def: "longshot", mag: 2 });
    expect(api.stow("scattergun")?.def).toBe("scattergun");
    expect(api.pick("sidearm")?.def).toBe("sidearm");
    expect(api.held()?.item).toBe("sidearm");
    expect(api.arm("no-such-item")).toBeNull();
    api.teleport(20.5, 20.5);
    expect(api.soldier()).toMatchObject({ x: 20.5, y: 20.5, vx: 0, vy: 0 });
    expect(truth.actionLog.slice(logged).map((l) => l.action.type)).toEqual(["debug", "debug", "debug", "debug", "teleport"]);
    expect(game.sim.stateHash()).toBe(hashValue(knownState(truth.state)));
  });

  test("the API's own reads do not take hold of the stepped sim; a scenario that does (`game.sim`) is followed from then on, field by field", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 1], settings: { botsAi: false } });
    const api = createDebugApi(game);
    const server = (game.driver as ReplicaDriver).server!;
    const me = game.localId;
    // Read through the API (a console's `__scrim.soldier()`): the game does not start comparing states every frame.
    expect(api.soldier()).toMatchObject({ id: me, alive: true });
    expect((JSON.parse(api.dump()) as { state: { tick: number } }).state.tick).toBe(0);
    server.sim.soldier(me)!.hp = 42;
    game.advance(0, false);
    expect(game.sim.soldier(me)!.hp).toBe(100);
    // A scenario takes the sim itself and writes a field by hand: the next frame shows it, and every frame after.
    const sim = api.game.sim;
    expect(sim).toBe(server.sim);
    sim.soldier(me)!.hp = 55;
    game.advance(0, false);
    expect(game.sim.soldier(me)!.hp).toBe(55);
    sim.soldier(me)!.hp = 70;
    game.render();
    expect(game.sim.soldier(me)!.hp).toBe(70);
    // What it adds by the sim's own mutators is in the game's picture by the API's next call.
    const late = sim.addSoldier({ name: "Late", team: 1, isBot: true, x: 20.5, y: 20.5 });
    expect(api.soldier(late.id)).toMatchObject({ x: 20.5, y: 20.5 });
    api.teleport(22.5, 20.5, late.id);
    expect([game.sim.soldier(late.id)!.x, sim.soldier(late.id)!.x]).toEqual([22.5, 22.5]);
    game.dispose();
  });

  test("ext.areas, ext.deployables, ext.projectiles and ext.vehicles change the sim through it", () => {
    const { game } = headlessGame({ map: DUST_YARD, bots: [0, 1], settings: { botsAi: false } });
    // (What a helper changes is the stepped sim, the server's: read there.)
    const sim = game.authority;
    const me = sim.soldier(game.localId)!;
    const logged = sim.actionLog.length;

    const cloud = ext("areas", "add")({ x: me.x + 3, y: me.y, radius: 2.5 }) as number;
    expect(sim.world.get(cloud)).toMatchObject({ kind: AREA.id, def: "smoke", radius: 2.5 });
    const fire = ext("areas", "start")("fire", me.x + 6, me.y, me.id) as number;
    expect(sim.world.get(fire)).toMatchObject({ kind: AREA.id, def: "fire", owner: me.id, team: me.team });
    expect(ext("areas", "clear")("smoke")).toBe(1);
    expect(sim.world.all(AREA).map((a) => a.def)).toEqual(["fire"]);
    expect(ext("areas", "clear")()).toBe(1);

    const mine = ext("deployables", "plant")("ap-mine", me.x + 2, me.y) as number;
    expect(sim.world.get(mine)).toMatchObject({ kind: MINE.id, owner: me.id, armIn: 0, item: "ap-mine" });
    expect(ext("deployables", "clear")()).toBe(1);
    expect(sim.world.all(MINE)).toHaveLength(0);
    expect(() => ext("deployables", "plant")("ap-mine", 5, 5, { owner: 999 })).toThrow("No soldier 999");

    const shell = ext("projectiles", "launch")({ def: "he", item: "he", owner: me.id, team: me.team, x: me.x, y: me.y, z: 1.2, vx: 4, vy: 0, vz: 2, soldierId: me.id }) as number;
    expect(sim.world.get(shell)?.kind).toBe(PROJECTILE.id);

    const truck = sim.spawnVehicle("pickup", me.x + 8, me.y + 6, 0)!;
    const hp = truck.hp;
    expect(ext("vehicles", "hurt")(truck.id, 40)).toBeGreaterThan(0);
    expect((sim.world.get(truck.id) as typeof truck).hp).toBeLessThan(hp);
    expect(ext("vehicles", "hurt")(999, 40)).toBe(0);
    expect(sim.world.all(VEHICLE)).toHaveLength(1);

    // Every poke is in the log (the refused plant too: it was taken, and threw as it was applied).
    expect(sim.actionLog.slice(logged).map((l) => (l.action.type === "debug" ? l.action.op : l.action.type))).toEqual([
      "areas.add",
      "areas.start",
      "areas.clear",
      "areas.clear",
      "mines.plant",
      "mines.clear",
      "mines.plant",
      "projectiles.launch",
      "spawnVehicle",
      "vehicles.hurt",
      "vehicles.hurt",
    ]);
  });

  test("a session of pokes replays from its log to the same state", () => {
    const fresh = (): Sim => new Sim(parseMap(DUST_YARD), { seed: 4, rules: { botsAi: false } });
    const a = fresh();
    const me = a.addSoldier({ name: "A", team: 0 });
    const hashes: number[] = [];
    for (let t = 1; t <= 200; t++) {
      if (t === 10) a.dispatch(debugAction("areas.start", "fire", me.x + 4, me.y, me.id));
      if (t === 30) a.dispatch(debugAction("mines.plant", "ap-mine", me.id, me.x + 2, me.y, 0, { arming: true }));
      if (t === 60) a.dispatch(debugAction("areas.blast", me.x + 2, me.y));
      if (t === 90) a.dispatch(debugAction("areas.add", { x: me.x - 3, y: me.y, radius: 3, age: 2 }));
      if (t === 120) a.dispatch(debugAction("kit.arm", me.id, "carbine", { mag: 7 }));
      a.step(new Map());
      hashes.push(a.stateHash());
    }
    const b = fresh();
    const playback = new ActionPlayback(a.actionLog);
    for (let i = 0; i < 200; i++) {
      b.step(new Map(), playback.due(b.state.tick + 1));
      if (b.stateHash() !== hashes[i]) throw new Error(`the replay parts at step ${i + 1}`);
    }
    expect(playback.done).toBe(true);
  });
});
