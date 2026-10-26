/**
 * Possession in base war (sim/basewar/possess.ts): a player — on the bench, with no body (sim/basewar/bench.ts) —
 * takes a unit of its side — its body up in the unit's place, with its gun, as hurt — and gives it back — the unit on
 * its lane again, as hurt as the soldier, the soldier on the bench again —; refused for an enemy's unit, a vehicle, a
 * bot, one already riding; a death or a body gone to a bot ends it.
 */
import { describe, expect, test } from "bun:test";
import { UNITS } from "../src/sim/content";
import { heldItem } from "../src/sim/loadout";
import { hpMax } from "../src/sim/scripts/tune";
import { spawnSquad, UNIT, type UnitEntity } from "../src/sim/units";
import { possessable } from "../src/sim/basewar/possess";
import type { Sim } from "../src/sim/sim";
import { hudModel } from "../src/client/commander/hud-model";
import { livePort } from "../src/client/commander/port";
import { baseWarSim, order, play, player, war } from "./basewar-fixtures";

/** A squad of `count` units of `def` for team `team` at (x, 15), standing (no lane): the units, newest last. */
function squad(sim: Sim, def: string, team: number, x: number, count = 1): UnitEntity[] {
  const before = new Set(sim.world.all(UNIT).map((u) => u.id));
  spawnSquad(sim, { unit: def, team, owner: -1, x, y: 15, angle: 0, lane: -1, count });
  return sim.world.all(UNIT).filter((u) => !before.has(u.id));
}

describe("possession", () => {
  test("a unit taken: the player's body where it stood, its gun and a knife, as hurt; the unit gone; a warp says so", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    expect([a.alive, a.offField]).toEqual([false, true]);
    const [u] = squad(sim, "rifleman", 0, 30);
    u!.hp = u!.maxHp / 2;
    const warps: string[] = [];
    sim.events.on("warp", (e) => warps.push(e.how));
    expect(order(sim, a, "possess", u!.id)).toBe("");
    expect([a.alive, a.offField]).toEqual([true, undefined]);
    expect(sim.world.get(u!.id)).toBeUndefined();
    expect([Math.round(a.x), Math.round(a.y)]).toEqual([30, 15]);
    expect(heldItem(a)?.def).toBe("ak47");
    expect(a.items.map((i) => i.def).sort()).toEqual(["ak47", "knife"]);
    expect(a.hp).toBe(Math.round(hpMax(a) / 2));
    expect(war(sim).riders).toEqual([{ soldier: a.id, unit: "rifleman", team: 0, owner: -1, lane: -1, squad: u!.squad }]);
    expect(warps).toEqual(["possess"]);
  });

  test("let go: the unit back where the soldier stands, as hurt, in its squad; the soldier on the bench again", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    const [u, mate] = squad(sim, "rifleman", 0, 30, 2);
    expect(order(sim, a, "possess", mate!.id)).toBe("");
    a.x = 34;
    a.hp = hpMax(a) / 4;
    expect(order(sim, a, "release")).toBe("");
    const back = sim.world.all(UNIT).find((x) => x.id !== u!.id)!;
    expect([back.def, Math.round(back.x), back.squad, back.team]).toEqual(["rifleman", 34, u!.squad, 0]);
    expect(back.hp).toBe(Math.round(back.maxHp / 4));
    expect(war(sim).riders).toEqual([]);
    expect([a.alive, a.offField, a.respawnTimer]).toEqual([false, true, -1]);
    expect(a.items.some((i) => i.def === "ak47")).toBe(false);
    expect(order(sim, a, "release")).toBe("riding");
    play(sim, 10);
    expect(a.alive).toBe(false);
  });

  test("refused: an enemy's unit, a vehicle or a drone, a bot's body, one riding already, the dead, nothing", () => {
    const sim = baseWarSim();
    const [a, bot] = [player(sim, 0), player(sim, 0, "bot", true)];
    play(sim, 0.5);
    const [enemy] = squad(sim, "rifleman", 1, 50);
    const [truck] = squad(sim, "pickup-gunner", 0, 30);
    const [drone] = squad(sim, "recon-drone", 0, 26);
    const [mine, other] = squad(sim, "rifleman", 0, 22, 2);
    expect(order(sim, a, "possess", enemy!.id)).toBe("unit");
    expect(order(sim, a, "possess", truck!.id)).toBe("kind");
    expect(order(sim, a, "possess", drone!.id)).toBe("kind");
    expect(order(sim, a, "possess", 99999)).toBe("unit");
    expect(order(sim, a, "possess")).toBe("args");
    expect(order(sim, bot, "possess", mine!.id)).toBe("bot");
    expect(order(sim, a, "possess", mine!.id)).toBe("");
    expect(order(sim, a, "possess", other!.id)).toBe("riding");
  });

  test("on foot with a carried gun may be possessed; vehicles, drones and mounted guns wait for their hulls", () => {
    const ok = UNITS.all.filter(possessable).map((d) => d.id);
    expect(ok).toContain("rifleman");
    expect(ok).toContain("medic");
    expect(ok).not.toContain("pickup-gunner");
    expect(ok).not.toContain("recon-drone");
  });

  test("a rider who dies has let go: no unit comes back, and it is on the bench again (no respawn), free to possess another", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    const [u] = squad(sim, "rifleman", 0, 30);
    order(sim, a, "possess", u!.id);
    a.hp = 0;
    a.alive = false;
    a.respawnTimer = 5;
    play(sim, 0.2);
    expect(war(sim).riders).toEqual([]);
    expect(sim.world.all(UNIT).filter((x) => x.team === 0)).toHaveLength(0);
    play(sim, 6);
    expect([a.alive, a.offField]).toEqual([false, true]);
    const [next] = squad(sim, "rifleman", 0, 26);
    expect(order(sim, a, "possess", next!.id)).toBe("");
    expect([a.alive, Math.round(a.x)]).toEqual([true, 26]);
  });

  test("a body that goes to a bot gives its unit back first", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    const [u] = squad(sim, "rifleman", 0, 30);
    order(sim, a, "possess", u!.id);
    a.isBot = true;
    play(sim, 0.1);
    expect(war(sim).riders).toEqual([]);
    expect(sim.world.all(UNIT).filter((x) => x.team === 0)).toHaveLength(1);
    expect([a.alive, a.offField]).toEqual([false, true]);
  });
});

describe("the commander's view of it (client/commander/port.ts, hud-model.ts)", () => {
  test("the port says what the local player rides; a picked unit's card can be taken when it is its own, on foot", () => {
    const sim = baseWarSim();
    const a = player(sim, 0);
    play(sim, 0.5);
    const [u] = squad(sim, "rifleman", 0, 30, 3);
    const [truck] = squad(sim, "pickup-gunner", 0, 40);
    const [enemy] = squad(sim, "rifleman", 1, 50);
    const port = livePort(sim, () => a.id, (x) => sim.dispatch(x));
    const st = port.read()!;
    expect(st.riding).toBeNull();
    const card = (id: number) => hudModel(st, null, () => undefined, id).unit!;
    expect([card(u!.id).own, card(u!.id).takeable, card(u!.id).squad]).toEqual([true, true, 3]);
    expect(card(truck!.id).takeable).toBe(false);
    expect([card(enemy!.id).own, card(enemy!.id).takeable]).toEqual([false, false]);
    const answers: string[] = [];
    port.order({ order: "possess", args: [u!.id] }, (why) => answers.push(why));
    expect(answers).toEqual([""]);
    expect(port.read()!.riding).toBe("rifleman");
    port.order({ order: "release", args: [] });
    expect(port.read()!.riding).toBeNull();
  });
});
