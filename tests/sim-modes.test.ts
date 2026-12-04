/**
 * Game modes and actors (foundation F6, P6b; sim/teams/modes.ts, actors.ts):
 * the Sandbox is today's rules behind the interface (the golden master holds
 * it byte for byte; here: its pieces), and a toy mode proves every point the
 * sim asks a mode — teams, relations, rules, options, setup and reset,
 * loadouts at join and respawn, spawning, respawn delays (a null one keeps
 * the dead down), scoring, what a death leaves, freezing play and the mode's
 * tick. Actors: every soldier is a `soldier` (its team's), and a test actor
 * with other numbers moves the heights, speed, hit points and radius.
 */
import { describe, expect, test } from "bun:test";
import { ACTORS, TEAMS } from "../src/sim/content";
import { SANDBOX_KIT } from "../src/sim/content/kits";
import { SANDBOX_TEAMS } from "../src/sim/content/teams";
import { applyDamage } from "../src/sim/damage/damage";
import { held } from "../src/sim/items/inventory";
import { NO_RESPAWN, spawnSpot } from "../src/sim/respawn";
import { Sim } from "../src/sim/sim";
import { BODY_TOP, chestHeight, CROUCH, eyeHeight, steadiness, strideOf } from "../src/sim/stance";
import { createState, DEFAULT_RULES } from "../src/sim/state";
import { actorOf, SOLDIER_ACTOR } from "../src/sim/teams/actors";
import { addTestMode, DEFAULT_MODE, modeById, modeOf, modes, relationsOf, type GameModeDef } from "../src/sim/teams/modes";
import { SANDBOX } from "../src/sim/teams/mode-sandbox";
import { REL, versus } from "../src/sim/teams/teams";
import type { ActorDef } from "../src/sim/teams/types";
import { AIM_HEIGHT, EYE_HEIGHT, MAX_HP, SOLDIER_RADIUS, TICK_DT } from "../src/sim/types";
import { hashValue } from "../src/sim/hash";
import { blow } from "./damage-fixtures";
import { addAt, cmd, of, RANGE, rangeSim, runTicks } from "./sim-fixtures";
import { BUTTON } from "../src/sim/command";
import { loose } from "./world-fixtures";
import { withTestDefs } from "./test-defs";
import { withTestMode } from "./test-kinds";

// ------------------------------------------------------------------ a toy mode

type ToyState = { ticks: number; kills: number; deaths: number; frozen: boolean; limit: number; setups: number };

/** Everyone knifes it out from the east end, 1.5 s respawns for all, kills scored in the mode's own state, no guns flung. */
const TOY: GameModeDef<ToyState> = withTestMode<ToyState>({
  id: "test-toy",
  name: "Toy",
  teams: ["raiders", "taskforce"],
  relations: (a, b) => (a === b ? REL.Ally : REL.Neutral),
  rules: { respawnDelay: 1.5, botRespawnDelay: 1.5, armour: true },
  options: { limit: 3, other: 1 },
  setup: (ctx, o) => ({ ticks: 0, kills: 0, deaths: ctx.state.soldiers.length, frozen: false, limit: o.limit ?? 0, setups: 1 }),
  loadout: () => [{ item: "knife" }, { item: "he", count: 2 }],
  spawnAt: (_ctx) => ({ index: 0, spawn: { x: 40.5, y: 4.5, angle: Math.PI, team: 0 } as never }),
  respawnDelay: (ctx, s) => (s.isBot ? null : ctx.state.rules.respawnDelay),
  onKill: (_ctx, _victim, _info, st) => {
    st.kills++;
  },
  frozen: (_ctx, st) => st.frozen,
  tick: (_ctx, st) => {
    st.ticks++;
  },
});

const toy = (sim: Sim): ToyState => sim.state.mode.state as ToyState;

const kill = (sim: Sim, id: number, by = -1) => applyDamage(sim, id, blow({ damage: 500, attackerId: by }));

describe("the Sandbox: today's rules behind the interface", () => {
  test("is the default mode: its id, an empty state, the sandbox's teams and relations, the default rules — and building allowed", () => {
    const sim = rangeSim();
    expect(DEFAULT_MODE).toBe("sandbox");
    expect(sim.state.mode).toEqual({ id: "sandbox", state: {} });
    expect(sim.state.teams.map((t) => t.def)).toEqual([...SANDBOX_TEAMS]);
    expect(sim.state.relations).toEqual(versus(2));
    expect(createState(1).mode).toEqual({ id: "sandbox", state: {} });
    expect(modeOf(sim)).toBe(SANDBOX);
    expect(new Sim(RANGE).rules).toEqual({ ...DEFAULT_RULES, building: true });
  });

  test("naming it changes nothing: the same state, tick for tick, through a fight and a reset", () => {
    const a = new Sim(RANGE, { seed: 5 });
    const b = new Sim(RANGE, { seed: 5, mode: "sandbox" });
    for (const sim of [a, b]) {
      sim.addSoldier({ name: "p", team: 0 });
      sim.addSoldier({ name: "Viper", team: 1, isBot: true });
    }
    for (let i = 0; i < 64 * 6; i++) {
      a.step(new Map());
      b.step(new Map());
      if (i === 200) {
        a.reset();
        b.reset();
      }
    }
    expect(a.stateHash()).toBe(b.stateHash());
  });

  test("the loadout is the sandbox kit with the soldier's primary; the spawn is its team's next point", () => {
    const sim = rangeSim();
    const s = sim.addSoldier({ name: "a", team: 0, primary: "longshot" });
    expect(s.items.map((i) => i.def)).toEqual(["longshot", ...SANDBOX_KIT.rest]);
    const bare = sim.addSoldier({ name: "b", team: 1, primary: null });
    expect(bare.items.map((i) => i.def)).toEqual([...SANDBOX_KIT.rest]);
    const spot = spawnSpot(sim, 0, 0, s.id);
    expect([s.x, s.y]).toEqual([spot!.spawn.x, spot!.spawn.y]);
  });

  test("scoring: an enemy's kill counts for the killer and its team; a friend's does not; the gun is flung", () => {
    const sim = rangeSim();
    const a = addAt(sim, 5.5, 3.5, { team: 0 });
    const b = addAt(sim, 8.5, 3.5, { team: 1 });
    const c = addAt(sim, 9.5, 5.5, { team: 1 });
    kill(sim, b.id, a.id);
    expect([a.kills, sim.state.teams[0]!.score, b.deaths, b.respawnTimer]).toEqual([1, 1, 1, sim.rules.respawnDelay]);
    expect(loose(sim).length).toBe(1);
    kill(sim, c.id, c.id);
    expect([c.kills, sim.state.teams[1]!.score, c.deaths]).toEqual([0, 0, 1]);
  });
});

describe("a toy mode: every point the sim asks", () => {
  test("its teams, relations and rules, under the options'; its setup gets its options over its defaults", () => {
    const sim = rangeSim({ mode: "test-toy", modeOptions: { limit: 9 }, rules: { armour: false } });
    expect(sim.state.mode.id).toBe("test-toy");
    expect(sim.state.teams.map((t) => t.def)).toEqual(["raiders", "taskforce"]);
    expect(sim.state.relations).toEqual([REL.Ally, REL.Neutral, REL.Neutral, REL.Ally]);
    expect(relationsOf(TOY as unknown as GameModeDef, 3)).toEqual([0, 2, 2, 2, 0, 2, 2, 2, 0]);
    expect([sim.rules.respawnDelay, sim.rules.armour]).toEqual([1.5, false]);
    expect(sim.modeOptions).toEqual({ limit: 9, other: 1 });
    expect(toy(sim).limit).toBe(9);
    // Options' teams win over the mode's.
    expect(rangeSim({ mode: "test-toy", teams: ["taskforce"] }).state.teams.map((t) => t.def)).toEqual(["taskforce"]);
  });

  test("an unknown mode throws, naming the known; a test mode needs a test- id", () => {
    expect(() => rangeSim({ mode: "nope" })).toThrow('Unknown game mode "nope"');
    expect(() => modeById("nope")).toThrow("sandbox");
    expect(() => addTestMode({ ...SANDBOX, id: "real" })).toThrow('"test-"');
    expect(Object.keys(modes())).toContain("sandbox");
  });

  test("joining and respawning: its loadout and its spawn; reset makes its state afresh", () => {
    const sim = rangeSim({ mode: "test-toy" });
    const s = sim.addSoldier({ name: "a", team: 0 });
    expect(s.items.map((i) => [i.def, i.count])).toEqual([["knife", 1], ["he", 2]]);
    expect([s.x, s.y, s.aim]).toEqual([40.5, 4.5, Math.PI]);
    expect(held(s)?.def).toBe("knife");
    runTicks(sim, 10);
    expect(toy(sim).ticks).toBe(10);
    sim.reset();
    expect(toy(sim)).toEqual({ ticks: 0, kills: 0, deaths: 0, frozen: false, limit: 3, setups: 1 });
    expect(sim.state.soldiers[0]!.items.map((i) => i.def)).toEqual(["knife", "he"]);
  });

  test("a death: its onKill scores, its delay counts down (null keeps a bot down), no onDeath flings nothing", () => {
    const sim = rangeSim({ mode: "test-toy" });
    const p = addAt(sim, 5.5, 3.5, { team: 0 });
    const bot = addAt(sim, 9.5, 3.5, { team: 1, isBot: true });
    kill(sim, p.id, bot.id);
    kill(sim, bot.id, p.id);
    expect([toy(sim).kills, p.kills, bot.kills, sim.state.teams[0]!.score]).toEqual([2, 0, 0, 0]);
    expect([p.respawnTimer, bot.respawnTimer]).toEqual([1.5, NO_RESPAWN]);
    expect(loose(sim)).toEqual([]);
    const log = runTicks(sim, Math.round(1.5 / TICK_DT) + 2);
    expect(of(log, "spawn").map((e) => e.soldierId)).toEqual([p.id]);
    expect([p.alive, bot.alive, bot.respawnTimer]).toEqual([true, false, NO_RESPAWN]);
    // Space does nothing for one the mode keeps down.
    runTicks(sim, 40, (i) => new Map([[bot.id, cmd({ buttons: i % 2 ? BUTTON.Respawn : 0 })]]));
    expect(bot.alive).toBe(false);
  });

  test("frozen: soldiers stand where they are, bots do not think, the dead wait; the world and the mode's tick go on", () => {
    const sim = rangeSim({ mode: "test-toy" });
    const p = addAt(sim, 5.5, 3.5, { team: 0 });
    const q = addAt(sim, 12.5, 3.5, { team: 0 });
    runTicks(sim, 20, () => new Map([[p.id, cmd({ moveX: 1 })]]));
    expect(p.vx).toBeGreaterThan(0);
    kill(sim, q.id);
    toy(sim).frozen = true;
    const x = p.x;
    const log = runTicks(sim, 200, () => new Map([[p.id, cmd({ moveX: 1, buttons: BUTTON.Fire })]]));
    expect([p.x, p.vx, p.vy]).toEqual([x, 0, 0]);
    expect(of(log, "melee")).toEqual([]);
    expect([q.alive, q.respawnTimer]).toEqual([false, 1.5]);
    expect(toy(sim).ticks).toBe(220);
    toy(sim).frozen = false;
    runTicks(sim, 100);
    expect(q.alive).toBe(true);
  });

  test("the state stays plain data: hashed the same after a JSON round trip", () => {
    const sim = rangeSim({ mode: "test-toy" });
    addAt(sim, 5.5, 3.5);
    runTicks(sim, 30);
    expect(hashValue(JSON.parse(JSON.stringify(sim.state)))).toBe(sim.stateHash());
  });
});

// ------------------------------------------------------------------ actors

const TALL: ActorDef = {
  ...SOLDIER_ACTOR,
  id: "test-tall",
  name: "Tall",
  radius: 0.4,
  hp: 150,
  speed: 1.25,
  stance: { eye: 1.9, chest: 1.4, top: 2.1, crouch: { ...SOLDIER_ACTOR.stance.crouch, eyeDrop: 0.8, spread: 0.5, stride: 0.7 } },
};
withTestDefs(ACTORS, TALL);
withTestDefs(TEAMS, { ...TEAMS.get("raiders"), id: "test-giants", name: "Giants", actor: TALL.id });

describe("actors", () => {
  test("the soldier: the crouch round's numbers, the body's size, hit points and profile", () => {
    const a = ACTORS.get("soldier");
    expect(a).toBe(SOLDIER_ACTOR);
    expect(a.stance).toEqual({
      eye: EYE_HEIGHT,
      chest: AIM_HEIGHT,
      top: 1.8,
      crouch: { time: 0.18, eyeDrop: 0.85, chestDrop: 0.55, topDrop: 0.9, speed: 0.34, stride: 0.55, spread: 0.6 },
    });
    expect(CROUCH).toBe(a.stance.crouch);
    expect(BODY_TOP).toBe(1.8);
    expect([a.radius, a.hp, a.profile, a.speed, a.brain]).toEqual([SOLDIER_RADIUS, MAX_HP, "soldier", 1, "soldier"]);
    expect(Object.isFrozen(a.stance.crouch)).toBe(true);
  });

  test("every soldier is its team's actor — a soldier, but for Nightfall's Hollow — and a plain {crouch} is one too", () => {
    const sim = rangeSim();
    const s = sim.addSoldier({ name: "a", team: 1 });
    expect(s.actor).toBe("soldier");
    expect(TEAMS.all.filter((t) => !t.id.startsWith("test-")).map((t) => t.actor)).toEqual(TEAMS.all.filter((t) => !t.id.startsWith("test-")).map((t) => (t.id === "hollow" ? "hollow" : "soldier")));
    expect(actorOf({})).toBe(SOLDIER_ACTOR);
    expect(eyeHeight({ crouch: 1 })).toBeCloseTo(0.75, 12);
    expect(chestHeight({ crouch: 1 })).toBeCloseTo(0.65, 12);
  });

  test("another actor moves its soldiers' heights, crouch, speed, hit points and radius", () => {
    const sim = rangeSim({ teams: ["raiders", "test-giants"] });
    const g = sim.addSoldier({ name: "g", team: 1 });
    expect([g.actor, g.hp, g.radius]).toEqual(["test-tall", 150, 0.4]);
    expect([eyeHeight(g), chestHeight(g)]).toEqual([1.9, 1.4]);
    g.crouch = 1;
    expect(eyeHeight(g)).toBeCloseTo(1.1, 12);
    expect(steadiness(g)).toBeCloseTo(0.5, 12);
    expect(strideOf(g, 0.78)).toBeCloseTo(0.7, 12);
    g.crouch = 0;
    const s = sim.addSoldier({ name: "s", team: 0 });
    s.x = 5.5;
    s.y = 3.5;
    g.x = 5.5;
    g.y = 6.5;
    runTicks(sim, 64, () => new Map([[s.id, cmd({ moveX: 1 })], [g.id, cmd({ moveX: 1 })]]));
    expect(Math.hypot(g.vx, g.vy) / Math.hypot(s.vx, s.vy)).toBeCloseTo(1.25, 9);
    // Healing tops up to its own hit points; a respawn gives them back.
    g.hp = 100;
    kill(sim, g.id);
    runTicks(sim, 64 * 5);
    expect([g.alive, g.hp]).toEqual([true, 150]);
  });
});
