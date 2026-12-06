/**
 * Field groups (sim/field-groups.ts; docs/plan principle 6): every field of
 * a soldier, of every kind of entity, of an item and of the state itself is
 * public, presence, team, owner or server — none without a group — and a
 * state can be projected down to what a set of groups may know.
 *
 * The tables are typed by the records they class, so a field added to a type
 * without a group does not compile. This holds them against live records
 * too: what a factory writes that no type declares, a kind nobody classed.
 */
import { describe, expect, test } from "bun:test";
import { DUST_VALLEY } from "../src/maps/dust-valley";
import { DUST_YARD } from "../src/maps/dust-yard";
import { HEIST_TEST } from "../src/maps/heist-test";
import { TEST_ANNEX } from "../src/maps/test-annex";
import { BUTTON } from "../src/sim/command";
import { debugAction } from "../src/sim/debug-ops";
import {
  ALL_GROUPS,
  ENTITY_EXTRA_GROUPS,
  ENTITY_GROUPS,
  entityFieldGroup,
  GROUPS,
  ITEM_GROUPS,
  KIND_GROUPS,
  LYING_ITEM_GROUPS,
  projectEntity,
  projectSoldier,
  projectState,
  SOLDIER_GROUPS,
  STATE_GROUPS,
  type FieldGroup,
} from "../src/sim/field-groups";
import { ITEMS } from "../src/sim/content";
import { hashValue } from "../src/sim/hash";
import { newItem } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { createMatch } from "../src/sim/recipe";
import { Sim, type CommandSet } from "../src/sim/sim";
import { createSoldier, createState, type SimState, type Soldier } from "../src/sim/state";
import type { Entity } from "../src/sim/world/entity";
import { entityKinds } from "../src/sim/world/kinds";
import { SCRIPTS } from "./golden";
import { addAt, cmd, rangeSim } from "./sim-fixtures";

const NONE: CommandSet = new Map();
const { public: PUBLIC, presence: PRESENCE, owner: OWNER, team: TEAM } = GROUPS;
const VALID = new Set<string>(["public", "presence", "team", "owner", "server"]);
const sorted = (keys: Iterable<string>): string[] => [...keys].sort();
/** The fields of a table in one group. */
const of = (table: Readonly<Record<string, FieldGroup>>, group: FieldGroup): string[] => sorted(Object.keys(table).filter((k) => table[k] === group));

/** States with something of everything the game can put in one: every golden script's last, and matches the scripts do not play. */
function zoo(): SimState[] {
  const out: SimState[] = [];
  for (const script of SCRIPTS) {
    const scene = script.build((map, opts) => new Sim(map, opts));
    const ticks = Math.min(script.ticks, 384);
    for (let t = 1; t <= ticks; t++) scene.sim.step(scene.commands(t));
    out.push(scene.sim.state);
  }
  const valley = createMatch({ mode: "tdm", map: DUST_VALLEY, bots: [6, 6], seed: 0xd18 }).sim;
  const annex = new Sim(parseMap(TEST_ANNEX), { seed: 3 });
  for (const name of ["a", "b"]) annex.addSoldier({ name, team: 1, isBot: true });
  const heist = createMatch({ mode: "heist", map: HEIST_TEST, seed: 7, options: { players: [{ name: "thief", team: 0 }] } }).sim;
  // What no map places and no bot does in ten seconds, put down by hand: a mine, a fire, a rocket in the air.
  const range = rangeSim();
  const me = addAt(range, 5.5, 4.5);
  range.dispatch(debugAction("mines.plant", "ap-mine", me.id, 9.5, 4.5, 0));
  range.dispatch(debugAction("areas.start", "fire", 14.5, 4.5, me.id));
  range.dispatch(debugAction("projectiles.launch", { def: "he", item: "he", owner: me.id, team: 0, x: 20.5, y: 4.5, z: 1.5, vx: 1, vy: 0, vz: 2, soldierId: me.id }));
  for (const sim of [valley, annex, heist, range]) {
    for (let t = 0; t < 96; t++) sim.step(NONE);
    out.push(sim.state);
  }
  return out;
}

const ZOO = zoo();

describe("every field has a group", () => {
  /** The fields of `record` no table of `table` classes. (That a table names no field its record lacks is the compiler's check.) */
  const unclassed = (record: object, table: Readonly<Record<string, FieldGroup>>): string[] => sorted(Object.keys(record).filter((k) => !Object.hasOwn(table, k)));

  test("a soldier's: every field a soldier is made with is in the table, each with one of the five groups", () => {
    const bare = createSoldier(1, { name: "s", team: 0, x: 2, y: 2 });
    const bot = createSoldier(2, { name: "b", team: 1, isBot: true, x: 2, y: 2 });
    expect(Object.keys(bare).length).toBeGreaterThan(60);
    expect([unclassed(bare, SOLDIER_GROUPS), unclassed(bot, SOLDIER_GROUPS)]).toEqual([[], []]);
    for (const g of Object.values(SOLDIER_GROUPS)) expect(VALID.has(g)).toBe(true);
    // And in play: nothing the sim writes on a soldier is outside the table.
    const table: Readonly<Record<string, FieldGroup>> = SOLDIER_GROUPS;
    const unknown = new Set<string>();
    for (const state of ZOO) for (const s of state.soldiers) for (const k of Object.keys(s)) if (!Object.hasOwn(table, k)) unknown.add(k);
    expect(sorted(unknown)).toEqual([]);
  });

  test("the state's own: every field a state is made with is in the table", () => {
    expect(unclassed(createState(1), STATE_GROUPS)).toEqual([]);
    const table: Readonly<Record<string, FieldGroup>> = STATE_GROUPS;
    const unknown = new Set<string>();
    for (const state of ZOO) for (const k of Object.keys(state)) if (!Object.hasOwn(table, k)) unknown.add(k);
    expect(sorted(unknown)).toEqual([]);
  });

  test("an item's: every field an item is made with is in the table", () => {
    expect(unclassed(newItem({ nextItemUid: 1 }, "carbine"), ITEM_GROUPS)).toEqual([]);
    const table: Readonly<Record<string, FieldGroup>> = ITEM_GROUPS;
    const unknown = new Set<string>();
    for (const state of ZOO) for (const s of state.soldiers) for (const it of s.items) for (const k of Object.keys(it)) if (!Object.hasOwn(table, k)) unknown.add(k);
    expect(sorted(unknown)).toEqual([]);
  });

  test("every kind of entity has its table; no table is left of a kind that is gone", () => {
    const kinds = Object.keys(entityKinds()).filter((id) => !id.startsWith("test-"));
    expect(sorted(Object.keys(KIND_GROUPS))).toEqual(sorted(kinds));
    for (const table of [ENTITY_GROUPS, ENTITY_EXTRA_GROUPS, ...Object.values(KIND_GROUPS)]) {
      for (const g of Object.values(table)) expect(VALID.has(g)).toBe(true);
    }
    // No kind classes a header's field a second time.
    for (const [kind, table] of Object.entries(KIND_GROUPS)) expect({ kind, twice: Object.keys(table).filter((k) => Object.hasOwn(ENTITY_GROUPS, k)) }).toEqual({ kind, twice: [] });
  });

  test("every field of every entity in play is classed by its header or its kind", () => {
    const seen = new Set<string>();
    const unknown = new Set<string>();
    for (const state of ZOO) {
      for (const e of state.entities) {
        seen.add(e.kind);
        for (const k of Object.keys(e)) {
          const classed = Object.hasOwn(ENTITY_GROUPS, k) || Object.hasOwn(KIND_GROUPS[e.kind] ?? {}, k) || Object.hasOwn(ENTITY_EXTRA_GROUPS, k);
          if (!classed) unknown.add(`${e.kind}.${k}`);
        }
      }
    }
    expect(sorted(unknown)).toEqual([]);
    // The zoo holds most kinds (the rest are held to their types by the compiler alone, as every table is: a field a
    // record's type does not have cannot be named in its table, one it has cannot be left out).
    const expected = ["area", "door", "dummy", "emplacement", "mine", "pickup", "projectile", "rack", "safe", "switch", "vehicle"];
    expect(expected.filter((k) => !seen.has(k))).toEqual([]);
    // An unknown field is the server's: what is not classed is not sent.
    expect(entityFieldGroup("pickup", "no-such-field")).toBe("server");
    expect(entityFieldGroup("no-such-kind", "x")).toBe("presence");
    expect(entityFieldGroup("no-such-kind", "hp")).toBe("server");
  });

  test("the groups are what the plan says: a name, a team and a score are public; where it is, how it aims, how hurt it is and what is in hand are presence; armour, sightings and pings its side's; ammunition, timers and inventory its owner's; a bot's mind, the dice and the shot counter the server's", () => {
    const group = SOLDIER_GROUPS;
    expect([group.name, group.team, group.kills, group.deaths, group.assists]).toEqual(["public", "public", "public", "public", "public"]);
    expect([group.x, group.y, group.aim, group.hand, group.crouch]).toEqual(["presence", "presence", "presence", "presence", "presence"]);
    expect([group.exposure, group.alert, group.notice]).toEqual(["presence", "presence", "presence"]);
    // The bar over a seen body shows its hit points to friend and foe; its armour is its side's to know.
    expect([group.hp, group.armour]).toEqual(["presence", "team"]);
    expect([group.reloadTimer, group.fireCooldown, group.picks, group.lastHand]).toEqual(["owner", "owner", "owner", "owner"]);
    expect([ITEM_GROUPS.def, ITEM_GROUPS.mag, ITEM_GROUPS.reserve]).toEqual(["presence", "owner", "owner"]);
    expect([group.bot, group.shotCount, group.ledger, group.lastCommand]).toEqual(["server", "server", "server", "server"]);
    expect([STATE_GROUPS.rng, STATE_GROUPS.rngBots, STATE_GROUPS.rngCosmetic]).toEqual(["server", "server", "server"]);
    expect([STATE_GROUPS.sightings, STATE_GROUPS.pings]).toEqual(["team", "team"]);
    expect([STATE_GROUPS.rules, STATE_GROUPS.teams, STATE_GROUPS.tick]).toEqual(["public", "public", "public"]);
    // What changes in the world is known where it is seen (and remembered): the tiles, the lamps, the things.
    expect([STATE_GROUPS.tiles, STATE_GROUPS.lamps, STATE_GROUPS.entities]).toEqual(["presence", "presence", "presence"]);
    // A mine's `seen` is each team's own bit; a dropped gun shows whether it is loaded.
    expect([KIND_GROUPS.mine!.seen, LYING_ITEM_GROUPS.mag, LYING_ITEM_GROUPS.reserve]).toEqual(["team", "presence", "presence"]);
  });
});

/** A fight with everything in it: bots with minds, a player with a rifle half fired, things on the floor. */
function fight(): { sim: Sim; me: Soldier } {
  const { sim, players } = createMatch({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 21, options: { players: [{ name: "Player", team: 0 }] } });
  const me = sim.soldier(players[0]!)!;
  for (let t = 0; t < 300; t++) sim.step(new Map([[me.id, cmd({ buttons: t % 9 < 5 ? BUTTON.Fire : 0, moveX: 1, aimAngle: 0.3, aimDist: 12 })]]));
  return { sim, me };
}

describe("a state projected to what a set of groups may know", () => {
  const { sim, me } = fight();
  const state = sim.state;

  test("every group: the whole state, in a copy that shares nothing with it", () => {
    const all = projectState(state, ALL_GROUPS) as SimState;
    expect(hashValue(all)).toBe(sim.stateHash());
    expect(all.soldiers).not.toBe(state.soldiers);
    expect(all.soldiers[0]!.items[0]).not.toBe(state.soldiers[0]!.items[0]);
    all.soldiers[0]!.x += 1;
    all.rules.godMode = !all.rules.godMode;
    expect(hashValue(projectState(state, ALL_GROUPS))).toBe(sim.stateHash());
  });

  test("public alone: the roster — names, teams, scores — the rules and the clock; nobody's place, no entity, no dice", () => {
    const pub = projectState(state, PUBLIC);
    // (Every public field the state has: a sim's own has no `roster` — its soldiers are it.)
    expect(sorted(Object.keys(pub))).toEqual(of(STATE_GROUPS, "public").filter((k) => k in state));
    // (And no `watchers` until somebody watches: sim/presence.ts; no `scripts` until a script is attached: sim/scripts/.)
    expect(of(STATE_GROUPS, "public").filter((k) => !(k in state))).toEqual(["roster", "scripts", "watchers"]);
    expect(pub.soldiers).toHaveLength(state.soldiers.length);
    // (A soldier's public fields, but for the mark of one whose player is away: there only while it is.)
    for (const s of pub.soldiers!) expect(sorted(Object.keys(s))).toEqual(of(SOLDIER_GROUPS, "public").filter((k) => k !== "away" && k !== "tune" && k !== "offField"));
    expect(pub.soldiers!.map((s) => [s.id, s.name, s.team, s.kills])).toEqual(state.soldiers.map((s) => [s.id, s.name, s.team, s.kills]));
    expect([pub.entities, pub.rng, pub.sightings]).toEqual([undefined, undefined, undefined]);
    expect(pub.rules).toEqual(state.rules);
  });

  test("with presence: where a body is, how it aims, how hurt it is and what it carries — each item by what it is, the one in hand by how it is set, none by what is in it", () => {
    const seen = projectSoldier(me, PUBLIC | PRESENCE);
    expect(sorted(Object.keys(seen))).toEqual(sorted([...of(SOLDIER_GROUPS, "public"), ...of(SOLDIER_GROUPS, "presence")]).filter((k) => k !== "away" && k !== "tune" && k !== "offField" && k !== "water"));
    expect([seen.x, seen.y, seen.aim, seen.hand, seen.hp]).toEqual([me.x, me.y, me.aim, me.hand, me.hp]);
    expect([seen.armour, seen.bot, seen.shotCount, seen.reloadTimer]).toEqual([undefined, undefined, undefined, undefined]);
    // It carries a rifle, a sidearm, a knife and grenades: its kit shows on it, and how the one in its hand is set.
    expect(me.items.length).toBeGreaterThan(2);
    const held = me.items.find((it) => it.uid === me.hand)!;
    // (What is worn shows how it is set too: the flashlight on its shoulder.)
    const set = (it: (typeof me.items)[number]): boolean => it === held || ITEMS.get(it.def).worn !== undefined;
    expect(seen.items).toEqual(me.items.map((it) => (set(it) ? { uid: it.uid, def: it.def, mode: it.mode, heat: it.heat, spin: it.spin, on: it.on } : { uid: it.uid, def: it.def })) as never);
    for (const it of seen.items!) expect([it.mag, it.reserve, it.count]).toEqual([undefined, undefined, undefined] as never);
    // The world's things come with it, each by its kind's groups: a weapon on the floor shows what it is, not its rounds.
    const world = projectState(state, PUBLIC | PRESENCE);
    expect(world.entities!.length).toBe(state.entities.length);
    const drop = state.entities.find((e) => e.kind === "pickup")!;
    const shown = world.entities!.find((e) => e.id === drop.id) as unknown as Record<string, unknown>;
    expect(Object.keys(shown.item as object).sort()).toEqual(of(LYING_ITEM_GROUPS, "presence"));
    expect(shown.age).toBeUndefined();
    expect([shown.x, shown.y, shown.kind]).toEqual([drop.x, drop.y, "pickup"]);
  });

  test("with team: its armour, and its side's sightings and pings", () => {
    const mate = projectSoldier(me, PUBLIC | PRESENCE | TEAM);
    expect([mate.hp, mate.armour, mate.fireCooldown]).toEqual([me.hp, me.armour, undefined]);
    const view = projectState(state, PUBLIC | PRESENCE | TEAM);
    expect(view.sightings).toEqual(state.sightings);
    expect(view.pings).toEqual(state.pings);
    expect(projectState(state, PUBLIC | PRESENCE).sightings).toBeUndefined();
  });

  test("with owner: its timers, its whole inventory with its rounds — still no bot's mind, no dice, no shot counter", () => {
    const own = projectSoldier(me, PUBLIC | PRESENCE | TEAM | OWNER);
    expect([own.hp, own.armour, own.fireCooldown, own.picks]).toEqual([me.hp, me.armour, me.fireCooldown, me.picks]);
    expect(own.items).toHaveLength(me.items.length);
    expect(own.items!.map((it) => [it.def, it.mag, it.reserve])).toEqual(me.items.map((it) => [it.def, it.mag, it.reserve]));
    expect(me.shotCount).toBeGreaterThan(0);
    expect([own.shotCount, own.ledger, own.lastCommand, own.bot]).toEqual([undefined, undefined, undefined, undefined]);
    const bot = state.soldiers.find((s) => s.bot)!;
    expect(projectSoldier(bot, PUBLIC | PRESENCE | TEAM | OWNER).bot).toBeUndefined();
    expect(projectSoldier(bot, ALL_GROUPS).bot).toEqual(bot.bot);
    const view = projectState(state, PUBLIC | PRESENCE | TEAM | OWNER);
    expect([view.rng, view.rngBots, view.rngCosmetic, view.nextId]).toEqual([undefined, undefined, undefined, undefined]);
  });

  test("an entity of which a set may know nothing is left out; what the server alone knows of one goes with the server's group", () => {
    const e = state.entities[0]! as Entity;
    expect(projectEntity(e, PUBLIC)).toBeNull();
    expect(projectEntity(e, GROUPS.owner)).toBeNull();
    expect(projectEntity(e, PRESENCE)).toMatchObject({ id: e.id, kind: e.kind, x: e.x, y: e.y });
    expect(projectEntity(e, PRESENCE)!.dead).toBeUndefined();
    expect(projectEntity(e, ALL_GROUPS)).toEqual(e);
  });

  test("a projection is plain data: the same hash after a JSON round trip", () => {
    for (const groups of [PUBLIC, PUBLIC | PRESENCE, PUBLIC | PRESENCE | TEAM, PUBLIC | PRESENCE | TEAM | OWNER, ALL_GROUPS]) {
      const view = projectState(state, groups);
      expect(hashValue(JSON.parse(JSON.stringify(view)))).toBe(hashValue(view));
    }
  });
});
