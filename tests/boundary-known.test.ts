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
 * 3. **The lints** over src/client, src/ui and src/audio — the client's module graph —, but for the modules that
 *    drive the sim (the game, its drivers, the debug channel and the debug API: `DRIVERS`):
 *    - none names a whole record of the sim (`Soldier`, `SimState`, `ItemInstance`, a kind's record unwrapped): what
 *      it cannot name it cannot cast to;
 *    - none imports a **server-group reader**: a function of the sim written against the whole — one whose
 *      parameters name a whole record, the sim's context or its store, and so may read what a client is not sent.
 *      Every function it imports is written against what a client may know, which the compiler holds its body to;
 *    - "mine" is said of the local player's soldier only (`ownSoldier(…, localId)`, `isOwn`);
 *    - the debug channel is reached by type alone: nothing but the game and the debug API imports it.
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
import { clientSide, code, DRIVERS, ROOT, simImports } from "./boundary-fixtures";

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
  // @ts-expect-error — where it stood a few ticks ago (lag compensation's: sim/rewind.ts)
  void s.trail;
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
  // @ts-expect-error
  void view.state.trailsFrom;
  // @ts-expect-error — who was taken out of the match while its player is away (sim/presence.ts)
  void view.state.bench;
  // @ts-expect-error — nor where the dice start from
  void view.seed;
  // @ts-expect-error — nor the spread's key (sim/random.ts spreadJitter)
  void view.state.salt;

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
  const flown = ownThing<DroneEntity>(drone, me)!;
  // @ts-expect-error — "mine" is said of one's own soldier: what `ownSoldier` and `isOwn` answer
  void ownThing<DroneEntity>(drone, s);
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
    expect(serverOf(SOLDIER_GROUPS)).toEqual(["bot", "lastCommand", "ledger", "missed", "pinged", "shotCount", "spawnIndex", "trail"]);
    expect(serverOf(STATE_GROUPS)).toEqual(["bench", "nextId", "nextItemUid", "nextMapId", "nextPingId", "owned", "rng", "rngBots", "rngCosmetic", "salt", "trailsFrom"]);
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

// ------------------------------------------------------------------ 3. the lints

/** The sim's whole records and what reads them whole, by name: no client-side module names one. */
const WHOLE_TYPES = ["Soldier", "SimState", "ItemInstance", "SimWhole", "WorldWhole", "BotBrain", "GuardMind"];
/** … and what a function of the sim takes when it is written against the whole (the sim's context and store with them). */
const WHOLE_PARAMS = [...WHOLE_TYPES, "SimContext", "World", "Sim", "Carrier"];

/** The whole records `text` names: a name from `names`, or a kind's record that is not wrapped as what a client knows of it. */
function wholeNamed(text: string, names: readonly string[]): string[] {
  const out: string[] = [];
  for (const w of names) if (new RegExp(`(?<![\\w."'\`])${w}\\b(?!["'\`])`).test(text)) out.push(w);
  for (const m of text.matchAll(/(?<![\w."'`])([A-Z]\w*Entity)\b/g)) {
    if (m[1] === "KnownEntity" || /(?:Known|Own|Sided|ownThing)<$/.test(text.slice(Math.max(0, m.index - 9), m.index))) continue;
    out.push(m[1]!);
  }
  return out;
}

/** The index of the `close` that matches the `open` at `i` (an arrow's `=>` is no close). */
function matching(text: string, i: number, open: string, close: string): number {
  let depth = 0;
  for (let k = i; k < text.length; k++) {
    if (text[k] === open) depth++;
    else if (text[k] === close && text[k - 1] !== "=" && --depth === 0) return k;
  }
  return -1;
}

/**
 * The signature — type parameters and parameters — of the implementation of function `name` in `text` (of several
 * overloads: the last, the one the body is written against); where `name` is handed on from another module
 * (`export { name } from "./x"`), where to; null: no function of that name here (a constant, a class, a registry).
 */
function signatureOf(text: string, name: string): string | { from: string; name: string } | null {
  const handed = new RegExp(`export\\s*\\{[^}]*?\\b(?:(\\w+)\\s+as\\s+)?${name}\\b[^}]*\\}\\s*from\\s*"([^"]+)"`).exec(text);
  if (handed) return { from: handed[2]!, name: handed[1] ?? name };
  const declared = [...text.matchAll(new RegExp(`(?:export\\s+)?function\\s+${name}\\s*(?=[<(])`, "g"))];
  const last = declared.at(-1);
  const arrow = last ? null : new RegExp(`export\\s+const\\s+${name}\\s*(?::[^=]+)?=\\s*(?=[<(])`).exec(text);
  if (!last && !arrow) return null;
  let at = last ? last.index + last[0].length : arrow!.index + arrow![0].length;
  let signature = "";
  if (text[at] === "<") {
    const end = matching(text, at, "<", ">");
    if (end < 0) return null;
    signature = text.slice(at, end + 1);
    at = end + 1;
    while (/\s/.test(text[at] ?? "")) at++;
  }
  const end = text[at] === "(" ? matching(text, at, "(", ")") : -1;
  return end < 0 ? null : signature + text.slice(at, end + 1);
}

/** A sim module's code by its path from src ("sim/items/inventory"; a directory: its index), or null. */
async function simModule(from: string): Promise<{ path: string; text: string } | null> {
  for (const path of [`${from}.ts`, `${from}/index.ts`]) {
    const file = Bun.file(`${ROOT}/src/${path}`);
    if (await file.exists()) return { path, text: code(await file.text()) };
  }
  return null;
}

/** The whole records the parameters of sim function `name` (of module `from`) name, following where it is handed on from; [] for what is no function. */
async function wholeTaken(from: string, name: string): Promise<{ checked: boolean; whole: string[] }> {
  for (let hop = 0; hop < 4; hop++) {
    const mod = await simModule(from);
    if (!mod) return { checked: false, whole: [] };
    const sig = signatureOf(mod.text, name);
    if (sig === null) return { checked: false, whole: [] };
    if (typeof sig === "string") {
      // What a client may know of a record names it without taking the whole; so does a pick of a record's fields
      // (the compiler holds the caller to them: a client has no server field to hand in). A pick of the sim's
      // context or store is the whole still: its state is.
      const bare = sig.replace(/\b(?:Known|Own|Sided)<[^<>]*>/g, "").replace(/\bPick<\s*(?!(?:SimWhole|SimContext|WorldWhole|World|Sim)\b)\w+\s*,[^<>]*>/g, "");
      return { checked: true, whole: wholeNamed(bare, WHOLE_PARAMS) };
    }
    from = new URL(sig.from, `file:///${mod.path}`).pathname.slice(1).replace(/\.ts$/, "");
    name = sig.name;
  }
  return { checked: false, whole: [] };
}

describe("the client's module graph holds no way to what a client is not sent", () => {
  test("no client-side module names a whole record of the sim (but the modules that drive it)", async () => {
    const files = await clientSide();
    expect(files.length).toBeGreaterThan(300);
    const offenders: string[] = [];
    for (const { path, text } of files) {
      if (DRIVERS.has(path)) continue;
      // (An import may name a kind's record: what it is wrapped from. Nothing else may.)
      const body = text.replace(/import\s+(?:type\s+)?\{[^}]*\}\s+from\s+"[^"]*";/g, "");
      for (const w of wholeNamed(text, WHOLE_TYPES).filter((n) => !n.endsWith("Entity"))) offenders.push(`${path} names ${w}: a client knows a KnownSoldier, a KnownState, a KnownItem (sim/known.ts)`);
      for (const w of wholeNamed(body, [])) offenders.push(`${path} names the record ${w} outside Known<…>: what a client knows of a thing is Known<${w}>`);
    }
    expect(offenders).toEqual([]);
  });

  test("the lint finds a whole record where there is one (it is not blind)", async () => {
    expect(wholeNamed("function f(s: Soldier, e: DecoyEntity): void {}", WHOLE_TYPES)).toEqual(["Soldier", "DecoyEntity"]);
    expect(wholeNamed("function f(s: KnownSoldier, e: Known<DecoyEntity>, o: OwnSoldier, k: KnownEntity): void {}", WHOLE_TYPES)).toEqual([]);
    expect(wholeNamed(`const label = "Soldier"; const x = ownThing<DroneEntity>(e, me);`, WHOLE_TYPES)).toEqual([]);
    // The debug channel names the sim: it is the one module of the client side that reads the whole.
    const channel = code(await Bun.file(`${ROOT}/src/client/debug-channel.ts`).text());
    expect(/\bbot\b/.test(channel)).toBe(true);
    expect(DRIVERS.has("src/client/debug-channel.ts")).toBe(true);
  });

  test("no client-side module imports a server-group reader: every function it takes from the sim is written against what a client may know", async () => {
    const offenders: string[] = [];
    let checked = 0;
    const seen = new Map<string, string[]>();
    for (const { path, text } of await clientSide()) {
      if (DRIVERS.has(path)) continue;
      for (const { from, values } of simImports(text)) {
        for (const name of values) {
          const key = `${from}#${name}`;
          let whole = seen.get(key);
          if (!whole) {
            const found = await wholeTaken(from, name);
            if (found.checked) checked++;
            seen.set(key, (whole = found.whole));
          }
          if (whole.length > 0) offenders.push(`${path} imports ${name} from ${from}, which takes ${whole.join(", ")}: it may read what a client is not sent`);
        }
      }
    }
    expect(offenders).toEqual([]);
    // (It read the functions' signatures: a couple of hundred of them.)
    expect(checked).toBeGreaterThan(150);
  });

  test("the lint knows a reader when it sees one: the sim's functions that take the whole are found so", async () => {
    // A bot's mind, whose a raised tile is, a blow dealt, the filter itself: each takes the whole.
    for (const [from, name] of [
      ["sim/bot-doors", "keysOf"],
      ["sim/damage/owned-tiles", "ownedAt"],
      ["sim/damage/damage", "applyDamage"],
      ["sim/interest/state-for", "stateFor"],
      ["sim/interest", "stateFor"],
      ["sim/guards/noticed", "stepNoticed"],
    ] as const) {
      const found = await wholeTaken(from, name);
      expect({ name, checked: found.checked, reads: found.whole.length > 0 }).toEqual({ name, checked: true, reads: true });
    }
    // What a client may ask: its overload for the whole is not the one its body is written against.
    for (const [from, name] of [
      ["sim/world/interact", "interactable"],
      ["sim/build/building", "buildings"],
      ["sim/items/inventory", "held"],
      ["sim/perception/player", "playerView"],
      ["sim/interest/roster", "rosterOf"],
      ["sim/teams/teams", "friendly"],
    ] as const) {
      const found = await wholeTaken(from, name);
      expect({ name, checked: found.checked, whole: found.whole }).toEqual({ name, checked: true, whole: [] });
    }
  });

  test('"mine" is said of the local player\'s soldier: every `ownSoldier` and `isOwn` is asked with its id', async () => {
    const offenders: string[] = [];
    let calls = 0;
    for (const { path, text } of await clientSide()) {
      for (const m of text.matchAll(/\b(ownSoldier|isOwn)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
        calls++;
        const id = m[2]!.split(",").at(-1)!.trim();
        if (!/^(?:[\w!]+\.)*localId$/.test(id)) offenders.push(`${path}: ${m[0]} — ask it with the local player's id (ClientContext.localId)`);
      }
    }
    expect(offenders).toEqual([]);
    expect(calls).toBeGreaterThan(60);
  });

  test("the debug channel is reached by type alone: only the game and the debug API import it", async () => {
    const importers: string[] = [];
    for (const { path, text } of await clientSide()) {
      for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+"[^"]*debug-channel"/g)) {
        const values = m[1] ? [] : m[2]!.split(",").map((n) => n.trim()).filter((n) => n !== "" && !n.startsWith("type "));
        if (values.length > 0) importers.push(path);
      }
      // Nothing else calls for the sim that is stepped: the driver's `authority` is the channel's to ask.
      if (!DRIVERS.has(path) && /\.authority\b/.test(text)) importers.push(`${path} (authority)`);
    }
    expect(importers.sort()).toEqual(["src/client/game.ts"]);
  });
});
