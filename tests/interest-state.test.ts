/**
 * The state a player may have (sim/interest/state-for.ts; docs/plan principle 6, M7): public fields of everyone, in
 * the roster; presence of the bodies it knows; what its side shares of its friends; its own; nothing of the
 * server's — a whole state all the same, which a replica loads.
 */
import { describe, expect, test } from "bun:test";
import { HEIST_TEST } from "../src/maps/heist-test";
import { debugAction } from "../src/sim/debug-ops";
import { GROUPS, SOLDIER_GROUPS, STATE_GROUPS, type FieldGroup } from "../src/sim/field-groups";
import { heistOf } from "../src/sim/heist/state";
import { HEIST_OBJECTIVE, HEIST_SIDE } from "../src/sim/heist/types";
import { bodyGroups, BY_EAR, KIND_INTEREST, rosterOf, type RosterRow } from "../src/sim/interest";
import { held } from "../src/sim/items/inventory";
import { playerView } from "../src/sim/perception/player";
import { createMatch } from "../src/sim/recipe";
import { Sim } from "../src/sim/sim";
import { SNAPSHOT_VERSION } from "../src/sim/snapshot";
import { createSoldier, createState, type SimState, type Soldier } from "../src/sim/state";
import { modeById } from "../src/sim/teams/modes";
import { entityKinds } from "../src/sim/world/kinds";
import { EAST, inFrame, NEAR, serve, VIEW_YARD, WEST } from "./interest-fixtures";
import { addAt, arm, cmd, setRules } from "./sim-fixtures";
import { withTestMode } from "./test-kinds";

const yard = (mode?: string): Sim => new Sim(VIEW_YARD, { seed: 3, rules: { botsAi: false }, ...(mode ? { mode } : {}) });
const keysOf = (table: Readonly<Record<string, FieldGroup>>, ...groups: FieldGroup[]): string[] => Object.keys(table).filter((k) => groups.includes(table[k]!));

/** Where a friend stands out of everyone's sight: far across the yard, off every screen. */
const FAR = { x: 60.5, y: 30.5 } as const;

/** Me west of the wall and an enemy beside me in plain sight; an enemy behind the wall; a friend far off, who sees neither. */
function scene(mode?: string) {
  const sim = yard(mode);
  const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
  const mate = addAt(sim, FAR.x, FAR.y, { team: 0, name: "mate" });
  const seen = addAt(sim, NEAR.x, NEAR.y, { team: 1, name: "seen" });
  const hidden = addAt(sim, EAST.x, EAST.y, { team: 1, name: "hidden", aim: 0 });
  for (const s of [me, mate, seen, hidden]) {
    s.armour = 40;
    s.hp = 73;
    s.fireCooldown = 0.2;
    s.kills = s.id;
  }
  const served = serve(sim, [me.id, seen.id, -1]);
  return { sim, served, me, mate, seen, hidden };
}

describe("what a player's state holds", () => {
  test("its own soldier whole but for the server's; a friend's presence and what its side shares; an enemy's presence; of one out of sight, nothing", () => {
    const { served, me, mate, seen, hidden } = scene();
    served.step(new Map([[hidden.id, cmd({ aimAngle: 0 })]]));
    const f = served.frame(me.id);
    expect(f.state.soldiers.map((s) => s.name)).toEqual(["me", "mate", "seen"]);
    const own = inFrame(f, me.id)!;
    for (const k of keysOf(SOLDIER_GROUPS, "public", "presence", "team", "owner") as (keyof Soldier)[]) expect({ k, v: own[k] }).toEqual({ k, v: me[k] });
    expect([own.shotCount, own.bot, own.ledger, own.lastCommand, own.pinged]).toEqual([0, null, [], null, []]);
    // A friend, wherever it is: where, and how hurt, its armour — not its timers, nor what is in its magazines.
    const friend = inFrame(f, mate.id)!;
    expect([friend.x, friend.y, friend.hp, friend.armour]).toEqual([mate.x, mate.y, 73, 40]);
    // (As a soldier at rest has them: nothing picked, nothing held before.)
    const atRest = createSoldier(0, { name: "", team: 0, x: 0, y: 0 }, { nextItemUid: 1 }, []);
    expect([friend.fireCooldown, friend.lastHand, friend.picks]).toEqual([0, atRest.lastHand, atRest.picks]);
    expect(friend.picks).not.toEqual(mate.picks);
    // An enemy in sight: its body, the bar over its head — not its armour.
    const foe = inFrame(f, seen.id)!;
    expect([foe.x, foe.y, foe.aim, foe.hp, foe.hand]).toEqual([seen.x, seen.y, seen.aim, 73, seen.hand]);
    expect([foe.armour, foe.fireCooldown]).toEqual([0, 0]);
    expect(inFrame(f, hidden.id)).toBeUndefined();
    // Its row is in the roster all the same: who it is and its score — no place.
    const row = rosterOf(f.state).find((r) => r.id === hidden.id)!;
    expect(row).toEqual({ id: hidden.id, name: "hidden", team: 1, isBot: false, alive: true, kills: hidden.id, deaths: 0, assists: 0, skin: hidden.skin, actor: hidden.actor, radius: hidden.radius });
    // (Every public field a soldier has: `away` is there only while its player is — tests/interest-presence.test.ts.)
    expect(Object.keys(row).sort()).toEqual(keysOf(SOLDIER_GROUPS, "public").filter((k) => k !== "away" && k !== "offField").sort());
    expect(rosterOf(f.state).map((r) => r.name)).toEqual(["me", "mate", "seen", "hidden"]);
  });

  test("it is a whole state: every field of a state and of a soldier is there, the server's own at nothing", () => {
    const { sim, served, me } = scene();
    served.step();
    const f = served.frame(me.id);
    // (And everyone's row, which a sim's own state has no need of: its soldiers are its roster.)
    expect(Object.keys(f.state)).toEqual([...Object.keys(sim.state), "roster"]);
    expect(Object.keys(sim.state)).toEqual(Object.keys(createState(1)));
    const whole = Object.keys(createSoldier(1, { name: "s", team: 0, x: 0, y: 0 }));
    for (const s of f.state.soldiers) expect(Object.keys(s)).toEqual(whole);
    // (A counter at 0, a list empty: whatever the truth holds — and what it does not hold yet, lag compensation's, not there.)
    for (const k of keysOf(STATE_GROUPS, "server") as (keyof SimState)[]) expect({ k, v: f.state[k] }).toEqual({ k, v: !(k in sim.state) ? undefined : Array.isArray(sim.state[k]) ? [] : 0 });
    expect(sim.state.rng).not.toBe(0);
    for (const k of ["tick", "time", "rules", "teams", "relations", "env"] as const) expect(f.state[k]).toEqual(sim.state[k]);
    // What is cut for the player is a copy: no body in it is the sim's own. (What is everyone's is handed on as it is,
    // to be read: sim/interest/state-for.ts.)
    for (const s of f.state.soldiers) expect(s).not.toBe(sim.soldier(s.id)!);
    f.state.soldiers[0]!.x += 5;
    expect(sim.soldier(me.id)!.x).toBe(WEST.x);
  });

  test("a replica loads it, and holds no body the player does not know", () => {
    const { sim, served, me, hidden, seen } = scene();
    served.step();
    const f = served.frame(me.id);
    const replica = yard();
    replica.loadState({ version: SNAPSHOT_VERSION, map: sim.map.data.def.id, seed: 0, modeOptions: {}, state: f.state, queued: [], seq: 0 }, true);
    expect(replica.soldier(hidden.id)).toBeUndefined();
    expect(replica.soldier(seen.id)).toMatchObject({ x: seen.x, y: seen.y });
    expect(replica.state.entities.map((e) => e.id)).toEqual(f.state.entities.map((e) => e.id));
    // Whoever shows a row asks the roster: the replica's is what the server sent, a stepped sim's its own soldiers'.
    expect(rosterOf(replica.state).map((r) => r.name)).toEqual(["me", "mate", "seen", "hidden"]);
    expect(rosterOf(sim.state).map((r) => r.name)).toEqual(["me", "mate", "seen", "hidden"]);
    expect(sim.state.roster).toBeUndefined();
  });

  test("what a body carries shows on it by its kind; how the one in hand is set; never what is in it", () => {
    const { served, me, seen } = scene();
    const gun = arm(served.sim, seen, "carbine");
    gun.mag = 3;
    gun.reserve = 11;
    served.step();
    const foe = inFrame(served.frame(me.id), seen.id)!;
    expect(foe.items.map((it) => it.def)).toEqual(seen.items.map((it) => it.def));
    const shown = held(foe)!;
    expect([shown.def, shown.mode, shown.heat]).toEqual(["carbine", gun.mode, gun.heat]);
    // As a carbine is made, not as this one is.
    expect([shown.mag, shown.reserve]).not.toEqual([3, 11]);
    for (const it of foe.items) expect(Object.keys(it).sort()).toEqual(Object.keys(shown).sort());
    // Its own: every round counted.
    const mine = inFrame(served.frame(seen.id), seen.id)!;
    expect([held(mine)!.mag, held(mine)!.reserve]).toEqual([3, 11]);
  });
});

describe("its team's shared sight", () => {
  test("an enemy only a teammate sees is known where the team shares what its members see — and not in a free-for-all", () => {
    const { served, me, mate, hidden } = scene();
    served.step();
    expect(inFrame(served.frame(me.id), hidden.id)).toBeUndefined();
    // The mate comes to stand by the hidden enemy, east of the wall: its eyes are the team's.
    Object.assign(mate, { x: EAST.x, y: EAST.y + 1 });
    served.step();
    const st = served.sim.state;
    expect(st.sightings.some((r) => r.team === 0 && r.id === hidden.id && r.seen)).toBe(true);
    const f = served.frame(me.id);
    expect(inFrame(f, hidden.id)).toMatchObject({ x: hidden.x, y: hidden.y });
    expect(f.state.sightings.every((r) => r.team === 0)).toBe(true);
    expect(f.state.sightings.length).toBeGreaterThan(0);
    // The mate gone: nobody of the team sees it.
    served.sim.removeSoldier(mate.id);
    served.step();
    expect(inFrame(served.frame(me.id), hidden.id)).toBeUndefined();
  });

  test("a free-for-all: nobody is a friend, nothing is shared — each knows what its own eyes see", () => {
    const sim = yard("dm");
    const me = addAt(sim, WEST.x, WEST.y, { team: 0, name: "me" });
    const other = addAt(sim, FAR.x, FAR.y, { team: 0, name: "same team" });
    const seen = addAt(sim, NEAR.x, NEAR.y, { team: 0, name: "seen" });
    seen.armour = 40;
    const served = serve(sim, [me.id]);
    served.step();
    const f = served.frame(me.id);
    expect(f.state.soldiers.map((s) => s.name)).toEqual(["me", "seen"]);
    expect(inFrame(f, seen.id)!.armour).toBe(0);
    expect(f.state.sightings).toEqual([]);
    expect(inFrame(f, other.id)).toBeUndefined();
    expect(rosterOf(f.state)).toHaveLength(3);
  });
});

describe("a body that is heard", () => {
  test("one that makes a sound all along within hearing is known, by ear: a spinning barrel behind the wall", () => {
    const { served, me, hidden } = scene();
    served.sim.removeSoldier(served.sim.state.soldiers.find((s) => s.name === "mate")!.id);
    served.step();
    expect(inFrame(served.frame(me.id), hidden.id)).toBeUndefined();
    const gun = arm(served.sim, hidden, "m134");
    gun.spin = 1;
    served.step(new Map([[hidden.id, cmd({ aimAngle: 0, buttons: 0 })]]));
    gun.spin = 1;
    served.step();
    const sim = served.sim;
    const view = playerView(sim, me.id);
    const ear = { x: me.x, y: me.y };
    expect(bodyGroups(sim, view, ear, hidden) & BY_EAR).toBe(BY_EAR);
    expect(bodyGroups(sim, view, null, hidden)).toBe(0);
    expect(bodyGroups(sim, view, { x: me.x - 200, y: me.y }, hidden)).toBe(0);
    expect(bodyGroups(sim, view, ear, hidden) & (GROUPS.owner | GROUPS.team | GROUPS.server)).toBe(0);
  });
});

describe("what its side shares", () => {
  test("pings: its own side's, never the other's", () => {
    const { served, me, seen } = scene();
    served.step(
      new Map([
        [me.id, cmd({ ping: { kind: 0, x: 10, y: 10, target: -1 } })],
        [seen.id, cmd({ ping: { kind: 0, x: 12, y: 12, target: -1 } })],
      ]),
    );
    expect(served.sim.state.pings.map((p) => p.by).sort()).toEqual([me.id, seen.id].sort());
    expect(served.frame(me.id).state.pings.map((p) => p.by)).toEqual([me.id]);
    expect(served.frame(seen.id).state.pings.map((p) => p.by)).toEqual([seen.id]);
    expect(served.frame(-1).state.pings).toHaveLength(2);
  });
});

describe("a mode's own state", () => {
  test("a heist: what the guards know of the thieves is theirs; what the thieves have done is theirs until it is over", () => {
    const { sim, players } = createMatch({ mode: "heist", map: HEIST_TEST, seed: 7, bots: [0, 2], options: { players: [{ name: "thief", team: 0 }] } });
    const thief = sim.soldier(players[0]!)!;
    const guard = sim.state.soldiers.find((s) => s.team === HEIST_SIDE.Guards)!;
    const served = serve(sim, [thief.id, guard.id, -1]);
    const st = heistOf(sim.state)!;
    Object.assign(st, { seenX: 12, seenY: 9, seenAt: 3, seenId: thief.id, seenBy: guard.id, sights: [{ id: thief.id, at: 3 }], suspicions: [{ x: 1, y: 2, at: 1, by: guard.id, why: "noise" }], objective: HEIST_OBJECTIVE.Out, loot: 2, alarms: 1, seen: 1 });
    served.step();
    const truth = heistOf(sim.state)!;
    const forThief = heistOf(served.frame(thief.id).state)!;
    expect([forThief.seenX, forThief.seenY, forThief.seenAt, forThief.seenId, forThief.seenBy, forThief.sights, forThief.suspicions]).toEqual([0, 0, -1, -1, -1, [], []]);
    expect([forThief.objective, forThief.loot, forThief.alarms, forThief.seen, forThief.phase]).toEqual([truth.objective, truth.loot, 1, 1, truth.phase]);
    const forGuard = heistOf(served.frame(guard.id).state)!;
    expect([forGuard.seenX, forGuard.seenY, forGuard.seenId, forGuard.suspicions.length]).toEqual([12, 9, thief.id, 1]);
    expect([forGuard.objective, forGuard.loot]).toEqual([HEIST_OBJECTIVE.Safe, 0]);
    expect(Object.keys(forGuard)).toEqual(Object.keys(truth));
    expect(heistOf(served.frame(-1).state)).toEqual(truth);
    // Over: the score is everyone's.
    truth.result = "won";
    served.step();
    expect(heistOf(served.frame(guard.id).state)!.loot).toBe(truth.loot);
    // The state itself is never touched.
    expect(heistOf(sim.state)!.seenX).toBe(12);
  });

  test("a mode without secrets: all of its state is everyone's", () => {
    const { sim, players } = createMatch({ mode: "tdm", map: HEIST_TEST, seed: 7, bots: [0, 1], options: { players: [{ name: "p", team: 0 }] } });
    const served = serve(sim, [players[0]!]);
    served.step();
    expect(served.frame(players[0]!).state.mode).toEqual(sim.state.mode);
  });
});

describe("every entity kind has its rule", () => {
  test("a kind the sim registers says how a player knows a thing of it (sim/interest/kinds.ts): none is left to the default by oversight", () => {
    const unruled = Object.keys(entityKinds()).filter((id) => !id.startsWith("test-") && !Object.hasOwn(KIND_INTEREST, id));
    expect({ "entity kinds without a rule in src/sim/interest/kinds.ts (seen by their point and never kept until one is written)": unruled }).toEqual({
      "entity kinds without a rule in src/sim/interest/kinds.ts (seen by their point and never kept until one is written)": [],
    });
  });
});

describe("what is raised", () => {
  test("something a soldier summoned is no player: it has no row of the roster — whoever sees it knows it by its body", () => {
    const { sim, served, me, seen } = scene();
    seen.summon = { master: me.id, item: "bonecaller", left: 20, age: 3, rise: 1, bones: 4 };
    served.step();
    const f = served.frame(me.id);
    expect(rosterOf(f.state).map((r) => r.name)).toEqual(["me", "mate", "hidden"]);
    expect(inFrame(f, seen.id)).toMatchObject({ name: "seen", summon: { master: me.id, item: "bonecaller" } });
    // (A stepped sim's own roster, the same.)
    expect(rosterOf(sim.state).map((r) => r.name)).toEqual(["me", "mate", "hidden"]);
  });
});

describe("the roster as the mode allows", () => {
  const HUSH = withTestMode({ ...modeById("sandbox"), id: "test-hides-dead", name: "Who is dead is a side's own", hidesDead: true });

  test("where a mode hides who is dead, the other side's rows show them alive and their scores untold", () => {
    const { served, me, hidden, mate } = scene(HUSH.id);
    Object.assign(hidden, { alive: false, deaths: 2, respawnTimer: 5 });
    Object.assign(mate, { alive: false, respawnTimer: 5 });
    served.step();
    const row = (id: number): RosterRow => rosterOf(served.frame(me.id).state).find((r) => r.id === id)!;
    expect([row(hidden.id).alive, row(hidden.id).kills, row(hidden.id).deaths]).toEqual([true, 0, 0]);
    expect([row(mate.id).alive, row(me.id).kills]).toEqual([false, me.id]);
    // A spectator is told.
    expect(rosterOf(served.frame(-1).state).find((r) => r.id === hidden.id)!.alive).toBe(false);
  });
});

describe("what lifts the fog lifts places, not ownership", () => {
  test("the fog of war off: every body, as an onlooker sees it; a spectator: everything but the server's", () => {
    const { served, me, hidden } = scene();
    setRules(served.sim, { fogOfWar: false });
    served.sim.removeSoldier(served.sim.state.soldiers.find((s) => s.name === "mate")!.id);
    served.step();
    const open = inFrame(served.frame(me.id), hidden.id)!;
    expect([open.x, open.y, open.hp]).toEqual([hidden.x, hidden.y, 73]);
    expect([open.armour, open.fireCooldown]).toEqual([0, 0]);
    const watched = inFrame(served.frame(-1), hidden.id)!;
    expect([watched.armour, watched.fireCooldown > 0, watched.shotCount, watched.bot]).toEqual([40, true, 0, null]);
    expect(served.frame(-1).state.rng).toBe(0);
    expect(served.sim.dispatch(debugAction("kit.stow", hidden.id, "thermal"))).toBeGreaterThan(0);
  });
});
