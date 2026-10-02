/**
 * The client can only read what a client is sent (docs/plan principle 6; sim/known.ts, sim/view.ts): the view every
 * client system, the UI and the audio get shows the state as a client may know it — the field groups' own cut
 * (sim/field-groups.ts), so the type and the wire cannot drift.
 *
 * 1. **The type** (the block of `@ts-expect-error` lines: `bunx tsc` fails if one of them compiles): a server field —
 *    a bot's mind, the dice, the shot counter, a decoy's script — is not on the view at all; a side's and an owner's
 *    field is there perhaps absent, and there for one's own soldier and one's own thing; what a client knows passes
 *    as no whole record, so nothing that reads the whole can be handed it.
 * 2. **The tables behind the type**: every server field of the tables is one the checks above name, or is checked
 *    here to be cut (a field added to the server's group is hidden by construction: the type reads the table).
 */
import { describe, expect, test } from "bun:test";
import type { ClientContext } from "../src/client/system";
import type { SimRead, SimWhole } from "../src/sim/context";
import { ownedAt } from "../src/sim/damage/owned-tiles";
import { DECOY_KIND } from "../src/sim/decoys/decoy";
import type { DecoyEntity } from "../src/sim/decoys/types";
import { MINE } from "../src/sim/deployables/mine";
import { DRONE } from "../src/sim/drone/drone";
import type { DroneEntity } from "../src/sim/drone/types";
import { PICKUP } from "../src/sim/drops";
import { ENTITY_GROUPS, ITEM_GROUPS, KIND_TABLES, SOLDIER_GROUPS, STATE_GROUPS, type FieldGroup } from "../src/sim/field-groups";
import type { ItemInstance } from "../src/sim/items/inventory";
import type { Known, KnownSoldier, KnownState, Own, OwnSoldier } from "../src/sim/known";
import { PROJECTILE } from "../src/sim/projectiles/projectile";
import type { Sim } from "../src/sim/sim";
import type { SimState, Soldier } from "../src/sim/state";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { isOwn, ownSoldier, ownThing, type SimView } from "../src/sim/view";

// ------------------------------------------------------------------ 1. the type

/** Never called: its body is what the type checker reads. Each `@ts-expect-error` line must be an error. */
export function typeChecks(view: SimView, ctx: ClientContext, sim: Sim): void {
  const s = view.soldier(1)!;

  // A soldier's server fields are not there: its mind, its shot counter, who is owed its death, its dice of a spawn,
  // its pings' rate, the command held for it.
  // @ts-expect-error — a bot's mind
  void s.bot;
  // @ts-expect-error — the shot counter that seeds a spread
  void s.shotCount;
  // @ts-expect-error
  void s.ledger;
  // @ts-expect-error
  void s.spawnIndex;
  // @ts-expect-error
  void s.pinged;
  // @ts-expect-error
  void s.lastCommand;
  // @ts-expect-error
  void s.missed;
  // … through every way to a soldier: the state's list, the store, the context.
  // @ts-expect-error
  void view.state.soldiers[0]!.bot;
  // @ts-expect-error
  void view.world.soldier(1)!.bot;
  // @ts-expect-error
  void ctx.sim.soldier(1)!.bot?.guard;
  // @ts-expect-error
  for (const o of view.state.soldiers) void o.shotCount;

  // The state's: the dice, the id counters, whose a raised tile is.
  // @ts-expect-error — the RNG
  void view.state.rng;
  // @ts-expect-error
  void view.state.rngBots;
  // @ts-expect-error
  void view.state.rngCosmetic;
  // @ts-expect-error
  void view.state.nextId;
  // @ts-expect-error
  void view.state.nextMapId;
  // @ts-expect-error
  void view.state.nextItemUid;
  // @ts-expect-error
  void view.state.nextPingId;
  // @ts-expect-error
  void view.state.owned;
  // @ts-expect-error — nor where the dice start from
  void view.seed;

  // An item's: a beam's contact.
  // @ts-expect-error
  void s.items[0]!.beam;

  // A thing's: the store's own mark, and each kind's — a decoy's script, a grenade's fuse, who set a mine off.
  const e = view.world.get(1)!;
  // @ts-expect-error
  void e.dead;
  // @ts-expect-error
  void view.state.entities[0]!.dead;
  const decoy = view.world.all(DECOY_KIND)[0]!;
  void decoy.item;
  // @ts-expect-error — a decoy's script
  void decoy.script;
  // @ts-expect-error
  void decoy.gun;
  // @ts-expect-error
  void decoy.at;
  const grenade = view.world.all(PROJECTILE)[0]!;
  void [grenade.age, grenade.armed, grenade.bounces];
  // @ts-expect-error
  void grenade.fuse;
  // @ts-expect-error
  void grenade.strike;
  const mine = view.world.all(MINE)[0]!;
  // @ts-expect-error
  void mine.by;
  // @ts-expect-error
  void mine.hp;
  // A cast to what a client knows of a kind hides them as well.
  // @ts-expect-error
  void (e as Known<DecoyEntity>).script;

  // A side's and an owner's fields are there, perhaps absent: what reads one says what it does without it.
  const armour: number | undefined = s.armour;
  const cooldown: number | undefined = s.fireCooldown;
  const rounds: number | undefined = s.items[0]!.mag;
  const watchers = s.noticedBy?.length ?? 0;
  void [armour, cooldown, rounds, watchers];
  // @ts-expect-error — not known to be there
  const a: number = s.armour;
  // @ts-expect-error
  const c: number = s.fireCooldown;
  // @ts-expect-error
  const r: number = s.items[0]!.mag;
  // @ts-expect-error
  void s.noticedBy.length;
  void [a, c, r];
  const drone = view.world.all(DRONE)[0]!;
  // @ts-expect-error — its battery is its pilot's
  const charge: number = drone.battery;
  const hull = view.world.all(VEHICLE)[0]!;
  // @ts-expect-error — its hit points are its crew's
  const hp: number = hull.hp;
  const seen: number | undefined = mine.seen;
  void [charge, hp, seen];
  // What lies on the floor shows whether it is loaded, and no more of what is in it.
  const lying = view.world.all(PICKUP)[0]!;
  const loaded: number = lying.item.mag;
  // @ts-expect-error
  const spare: number = lying.item.reserve;
  void [loaded, spare];

  // One's own soldier, and one's own thing, are known with them — and still with nothing of the server's.
  const me = ownSoldier(view, ctx.localId)!;
  const mine1: number = me.armour + me.fireCooldown + me.items[0]!.mag + me.noticedBy.length;
  void mine1;
  // @ts-expect-error
  void me.bot;
  // @ts-expect-error
  void me.shotCount;
  if (isOwn(s, ctx.localId)) void (s.reloadTimer + s.items[0]!.reserve);
  const flown = ownThing<DroneEntity>(drone, ctx.localId)!;
  const battery: number = flown.battery + flown.signal + flown.dropIn;
  void battery;
  // @ts-expect-error
  void flown.spotIn;
  // … read-only, as everything on the view.
  // @ts-expect-error
  me.armour = 100;
  // @ts-expect-error
  flown.battery = 9;

  // What a client knows passes as no whole record: nothing that reads the whole can be handed it.
  // @ts-expect-error
  const whole: Soldier = s;
  // @ts-expect-error
  const mineWhole: Soldier = me;
  // @ts-expect-error
  const state: SimState = view.state;
  // @ts-expect-error
  const item: ItemInstance = s.items[0]!;
  // @ts-expect-error
  const script: DecoyEntity = decoy;
  // @ts-expect-error
  const all: SimWhole = view;
  // @ts-expect-error — a question of the whole (whose a raised tile is)
  void ownedAt(view, 0);
  void [whole, mineWhole, state, item, script, all];

  // The sim's own records pass as what a client may know: one rule is asked with either.
  const known: KnownSoldier = sim.soldier(1)!;
  const own: OwnSoldier = sim.soldier(1)!;
  const knownState: KnownState = sim.state;
  const read: SimRead = sim;
  const asView: SimView = sim;
  const truth: SimWhole = sim;
  const thing: Own<DroneEntity> = sim.world.all(DRONE)[0]!;
  void [known, own, knownState, read, asView, truth, thing];

  // The debug views are handed facts by type alone: never the sim that is stepped.
  void ctx.debug?.bodies();
  // @ts-expect-error
  void ctx.debug?.sim();
}

// ------------------------------------------------------------------ 2. the tables behind the type

const serverOf = (table: Readonly<Record<string, FieldGroup>>): string[] =>
  Object.keys(table)
    .filter((k) => table[k] === "server")
    .sort();

describe("what the client's view hides is the field groups' own word", () => {
  test("the type checks are part of the type check (this file is in tsconfig's include)", async () => {
    const config = (await Bun.file(`${import.meta.dir}/../tsconfig.json`).json()) as { include: string[] };
    expect(config.include).toContain("tests");
    expect(typeof typeChecks).toBe("function");
  });

  test("the server's fields are the ones the type checks name: a soldier's, the state's, an item's, a thing's header", () => {
    expect(serverOf(SOLDIER_GROUPS)).toEqual(["bot", "lastCommand", "ledger", "missed", "pinged", "shotCount", "spawnIndex"]);
    expect(serverOf(STATE_GROUPS)).toEqual(["nextId", "nextItemUid", "nextMapId", "nextPingId", "owned", "rng", "rngBots", "rngCosmetic"]);
    expect(serverOf(ITEM_GROUPS)).toEqual(["beam"]);
    expect(serverOf(ENTITY_GROUPS)).toEqual(["dead"]);
  });

  test("a decoy shows what it is and nothing of what it plays; the fields a client's own rules read are sent to it", () => {
    const decoy: Readonly<Record<string, FieldGroup>> = KIND_TABLES.decoy;
    expect(Object.keys(decoy).filter((k) => decoy[k] !== "server")).toEqual(["item"]);
    // What client code and the rules it asks read (tests/interest-readers.test.ts plays each behind a filter).
    expect([KIND_TABLES.projectile.armed, KIND_TABLES.projectile.bounces, KIND_TABLES.pickup.age, KIND_TABLES.drone.dropIn, KIND_TABLES["drone-station"].restock]).toEqual(["presence", "presence", "owner", "owner", "presence"]);
    expect(SOLDIER_GROUPS.noticedBy).toBe("owner");
    // … and what stays the server's: when a grenade goes off, who set a mine off, a soldier's mind.
    expect([KIND_TABLES.projectile.fuse, KIND_TABLES.mine.by, SOLDIER_GROUPS.bot, SOLDIER_GROUPS.shotCount]).toEqual(["server", "server", "server", "server"]);
  });
});
