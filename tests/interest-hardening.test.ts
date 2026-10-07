/**
 * Who sees what, for M7's leaks (docs/plan M8b piece 4; sim/interest/bodies.ts `knownCopy`, events-for.ts `soundOf`,
 * state-for.ts): a body the player's own eyes do not see is sent with what that knowledge gives, and no more —
 *
 * - by **ear**: about where it is (a 2 m grid), what it is heard making — no aim, no health, nothing else it holds;
 * - by **its light** seen through a wall: the light — where, which way, that it is on —, not the body;
 * - by **team sight** (the radar): where it is and which way it faces;
 * - a **`sound`** heard and not seen: what it is and about where — not the muzzle, its height, nor the aim;
 * - **`noticedBy`**: the guards the player sees;
 * - **the roster's** alive state and K/D: everyone's, as CS's scoreboard shows them.
 */
import { describe, expect, test } from "bun:test";
import { EAR_GRID, rosterOf } from "../src/sim/interest";
import { SOUND_GRID } from "../src/sim/interest/events-for";
import { Sim } from "../src/sim/sim";
import { createSoldier } from "../src/sim/state";
import { EAST, got, inFrame, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { BUTTON } from "../src/sim/command";
import { entityUnchanged, GROUPS, MOUNT_GROUPS, projectEntity } from "../src/sim/field-groups";
import type { EmplacementEntity } from "../src/sim/seats/types";
import { emplacement, emplacementSim, NEST, pressUse } from "./emplacement-fixtures";
import { addAt, arm, cmd, runTicks } from "./sim-fixtures";

const REST = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []);

/** Me west of the tall wall; a foe east of it, out of my sight, hurt, crouched, armed; and (`mate`) a friend who sees it. */
function scene(mate = false) {
  const sim = new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, mode: "tdm" });
  const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me", aim: 0 });
  const foe = addAt(sim, EAST.x + 0.3, EAST.y + 0.4, { team: 1, name: "foe", aim: 1 });
  foe.hp = 61;
  foe.crouch = 1;
  arm(sim, foe, "carbine");
  const friend = mate ? addAt(sim, EAST.x + 6, EAST.y, { team: 0, name: "mate", aim: Math.PI }) : null;
  const served = serve(sim, [me.id]);
  return { sim, served, me, foe, friend };
}

describe("a body known by ear alone", () => {
  test("is sent about where it is and the barrel it is heard by: no aim, no health, nothing else it holds", () => {
    const { sim, served, me, foe } = scene();
    arm(sim, foe, "m134").spin = 1;
    served.step(new Map([[foe.id, cmd({ aimAngle: 1 })]]));
    const held = foe.items.find((it) => it.uid === foe.hand)!;
    held.spin = 1;
    served.step();
    const body = inFrame(served.frame(me.id), foe.id)!;
    expect(body).toBeDefined();
    expect([body.x, body.y]).toEqual([Math.round(foe.x / EAR_GRID) * EAR_GRID, Math.round(foe.y / EAR_GRID) * EAR_GRID]);
    expect([body.x, body.y]).not.toEqual([foe.x, foe.y]);
    expect([body.aim, body.hp, body.crouch, body.armour]).toEqual([REST.aim, REST.hp, REST.crouch, REST.armour]);
    expect(body.items.map((it) => [it.uid, it.def, it.spin])).toEqual([[held.uid, "m134", held.spin]]);
    expect(body.hand).toBe(held.uid);
    // (Its public row as ever.)
    expect([body.name, body.team, body.alive]).toEqual(["foe", 1, true]);
  });
});

describe("a body known by its light alone", () => {
  test("is the light: where it stands, its beam's way and how low its lamp is (its stance), that it is on and its lamp by its kind (sim/lamp.ts) — not its health nor its hands", () => {
    const { sim, served, me, foe } = scene();
    foe.aim = Math.PI / 2;
    foe.flashlight = true;
    served.step();
    const body = inFrame(served.frame(me.id), foe.id)!;
    expect(body).toMatchObject({ x: foe.x, y: foe.y, aim: foe.aim, crouch: foe.crouch, flashlight: true });
    const lamp = foe.items.find((it) => it.def === "flashlight")!;
    expect([body.hp, body.items.map((it) => [it.uid, it.def]), body.hand]).toEqual([REST.hp, [[lamp.uid, "flashlight"]], REST.hand]);
    void sim;
  });
});

describe("a body my team sees and I do not", () => {
  test("is the radar's: where it is and which way it faces — and what it does is heard, not seen", () => {
    const { sim, served, me, foe } = scene(true);
    served.run(3);
    const body = inFrame(served.frame(me.id), foe.id)!;
    expect(body).toMatchObject({ x: foe.x, y: foe.y, aim: foe.aim });
    expect([body.hp, body.crouch, body.items, body.armour, body.vx, body.vy]).toEqual([REST.hp, REST.crouch, [], REST.armour, REST.vx, REST.vy]);
    sim.emit("shot", { soldierId: foe.id, weapon: "carbine", x: foe.x + 0.6, y: foe.y, z: 1.2, angle: 0.3, burst: 0, mag: 17 });
    served.step();
    expect(got(served.frame(me.id), "shot")).toEqual([]);
    expect(got(served.frame(me.id), "sound")).toMatchObject([{ of: "shot", by: foe.id }]);
  });
});

describe("a sound heard and not seen", () => {
  test("is what it is and about where: no muzzle to the centimetre, no height, no aim", () => {
    const { sim, served, me, foe } = scene();
    sim.emit("shot", { soldierId: foe.id, weapon: "carbine", x: foe.x + 0.63, y: foe.y + 0.21, z: 0.93, angle: 0.4, burst: 2, mag: 11 });
    served.step();
    const [rec] = got(served.frame(me.id), "sound");
    const g = (v: number): number => Math.round(v / SOUND_GRID) * SOUND_GRID;
    expect(rec).toMatchObject({ of: "shot", item: "carbine", by: -1, x: g(foe.x + 0.63), y: g(foe.y + 0.21), z: g(0.93) });
    expect(rec).not.toHaveProperty("angle");
    expect(rec).not.toHaveProperty("mag");
  });
});

describe("the roster", () => {
  test("who is alive, and every player's kills and deaths, are everyone's — as CS's scoreboard shows them", () => {
    const { sim, served, me, foe } = scene();
    foe.kills = 4;
    foe.deaths = 2;
    served.step();
    expect(inFrame(served.frame(me.id), foe.id)).toBeUndefined();
    expect(rosterOf(served.frame(me.id).state).find((r) => r.id === foe.id)).toMatchObject({ alive: true, kills: 4, deaths: 2 });
    void sim;
  });
});

describe("a mount's rounds", () => {
  test("what its brass pile shows is everyone's who sees it; the count that seeds its spread is the server's", () => {
    expect([MOUNT_GROUPS.brass, MOUNT_GROUPS.shotCount]).toEqual(["presence", "server"]);
    const sim = emplacementSim();
    const e = emplacement(sim);
    const s = addAt(sim, NEST.x - 1, NEST.y);
    pressUse(sim, s);
    expect(s.seat).toBe(e.id);
    runTicks(sim, 40, () => new Map([[s.id, cmd({ aimAngle: 0, buttons: BUTTON.Fire })]]));
    const m = e.mounts[0]!;
    expect(m.shotCount).toBeGreaterThan(3);
    expect(m.brass).toBe(m.shotCount);
    const seen = projectEntity(e, GROUPS.public | GROUPS.presence) as EmplacementEntity;
    expect(seen.mounts[0]!.brass).toBe(m.brass);
    expect(seen.mounts[0]).not.toHaveProperty("shotCount");
    // (A copy stays the copy while only the server's count moves.)
    expect(entityUnchanged(e, seen, GROUPS.public | GROUPS.presence)).toBe(true);
    m.shotCount += 5;
    expect(entityUnchanged(e, seen, GROUPS.public | GROUPS.presence)).toBe(true);
    m.brass += 1;
    expect(entityUnchanged(e, seen, GROUPS.public | GROUPS.presence)).toBe(false);
    // The server's own copy has it all.
    expect((projectEntity(e, GROUPS.public | GROUPS.presence | GROUPS.server) as EmplacementEntity).mounts[0]!.shotCount).toBe(m.shotCount);
  });
});
