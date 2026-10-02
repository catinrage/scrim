/**
 * The read-only sim of the client (sim/view.ts; docs/plan M3.4): client
 * systems, the UI and the audio get a `SimView` — state and queries — and
 * change the sim only by `ctx.dispatch(action)`.
 *
 * Three checks:
 *
 * 1. the type itself (the block of `@ts-expect-error` lines: `bunx tsc`
 *    fails if one of them compiles) — no mutator on the view, no write into
 *    the state at any depth, no spawn or removal through the world;
 * 2. a lint over src/client, src/ui and src/audio: only the modules that
 *    drive the sim name its mutable types;
 * 3. a tripwire for the hole the types leave (a frozen value still passes as
 *    its plain type): none of the sim's functions that write a soldier or an
 *    entity handed to them is imported on the client side.
 *
 * What the view shows is what a client may know — nothing of the server's
 * (a bot's mind, the dice): tests/boundary-known.test.ts.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import type { ClientContext } from "../src/client/system";
import { DUST_YARD } from "../src/maps/dust-yard";
import { PICKUP } from "../src/sim/drops";
import { held } from "../src/sim/items/inventory";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import type { KnownSoldier, KnownState } from "../src/sim/known";
import { friendly } from "../src/sim/teams/teams";
import type { SimContext, SimRead } from "../src/sim/context";
import { ownSoldier, type SimView } from "../src/sim/view";
import { interactable } from "../src/sim/world/interact";
import type { World } from "../src/sim/world/world";
import { headlessGame } from "./game-fixtures";

const ROOT = `${import.meta.dir}/..`;

// ------------------------------------------------------------------ 1. the type

/** Never called: its body is what the type checker reads. Each `@ts-expect-error` line must be an error. */
export function typeChecks(view: SimView, ctx: ClientContext, sim: Sim): void {
  // A sim is a view of itself, and the game is a client context: no cast anywhere.
  const asView: SimView = sim;
  const viaCtx: SimView = ctx.sim;
  void asView;
  void viaCtx;

  // No mutator is on the view.
  // @ts-expect-error — a view cannot be stepped
  view.step(new Map());
  // @ts-expect-error — nor handed an action (ctx.dispatch is the way)
  view.dispatch({ type: "reset" });
  // @ts-expect-error
  view.addSoldier({ name: "x", team: 0 });
  // @ts-expect-error
  view.removeSoldier(1);
  // @ts-expect-error
  view.reset();
  // @ts-expect-error
  view.give(1, "carbine");
  // @ts-expect-error
  view.takeControl(1, 2);
  // @ts-expect-error
  view.setSkin(1, 0);
  // @ts-expect-error
  view.spawnVehicle("pickup", 1, 1, 0);
  // @ts-expect-error — events are subscribed to, never emitted
  view.emit("reset", { seed: 1 });
  // @ts-expect-error
  view.events.emit("reset", { seed: 1 });
  // @ts-expect-error — the hooks are the sim's
  view.hooks.damage.add(() => 0, 0);
  // @ts-expect-error — the rules are set by an action
  view.rules = view.rules;

  // No write into the state, at any depth.
  const s = view.soldier(1)!;
  // @ts-expect-error
  view.state.tick = 5;
  // @ts-expect-error
  view.state.rules.godMode = true;
  // @ts-expect-error
  view.rules.fogOfWar = false;
  // @ts-expect-error
  s.hp = 0;
  // @ts-expect-error
  s.items[0] = s.items[1]!;
  // @ts-expect-error
  s.items[0]!.mag = 30;
  // @ts-expect-error
  s.items.push(s.items[0]!);
  // @ts-expect-error
  s.items.length = 0;
  // @ts-expect-error
  s.status.splice(0, 1);
  // @ts-expect-error
  s.status[0]!.amount = 3;
  // @ts-expect-error
  s.busy!.left = 3;
  // @ts-expect-error
  view.state.soldiers[0]!.x = 1;
  // @ts-expect-error
  view.state.soldiers.sort();
  // @ts-expect-error
  view.state.entities[0]!.x = 1;
  // @ts-expect-error
  view.state.teams[0]!.score = 9;
  // @ts-expect-error
  view.state.env!.hour = 3;
  // @ts-expect-error
  view.state.env!.mix.rain = 1;
  // @ts-expect-error
  view.log.length = 0;
  // @ts-expect-error
  view.actionLog.push({ tick: 1, action: { type: "reset" } });

  // The world answers; it does not spawn, remove or re-index, and what it finds is frozen.
  const e = view.world.get(1)!;
  // @ts-expect-error
  e.x = 1;
  // @ts-expect-error
  view.world.remove(e, "gone");
  // @ts-expect-error
  view.world.spawn(PICKUP, {} as never);
  // @ts-expect-error
  view.world.rebuild();
  // @ts-expect-error
  view.world.all(PICKUP)[0]!.x = 2;
  // @ts-expect-error
  view.world.all(PICKUP)[0]!.item.mag = 2;
  // @ts-expect-error
  view.world.soldier(1)!.hp = 1;
  // @ts-expect-error
  view.world.sightBlockers()[0]!.radius = 9;
  // @ts-expect-error — the view's store is no World: nothing that takes the store can be handed it
  const store: World = view.world;
  void store;

  // The map answers; its tiles are the sim's to change.
  // @ts-expect-error
  view.map.setTile({} as never);
  // @ts-expect-error
  view.map.applyTiles([]);
  // @ts-expect-error
  view.map.version = 3;

  // A function that may change the sim takes its whole context: a view is not one.
  // @ts-expect-error
  const context: SimContext = view;
  void context;

  // What reads is called as before: the view is all a query asks for, and a frozen value passes as its plain type —
  // the plain type of what a client may know (sim/known.ts), which the sim's own record passes as too.
  const read: SimRead = view;
  const plain: KnownSoldier = s;
  const state: KnownState = view.state;
  const truth: KnownSoldier = sim.soldier(1)!;
  const whole: KnownState = sim.state;
  void read;
  void plain;
  void state;
  void truth;
  void whole;
  void friendly(view.state, s, s);
  void held(s);
  void interactable(view, ownSoldier(view, 1)!);
  for (const it of s.items) void it.def;
  void view.state.soldiers.filter((x) => x.alive).map((x) => x.id);
  void view.world.all(PICKUP).map((p) => p.item.def);
  view.events.on("reset", () => {});

  // The context changes the sim by action only.
  ctx.dispatch({ type: "give", id: 1, item: "carbine" });
  // @ts-expect-error — not an action
  ctx.dispatch({ type: "nope" });
}

describe("the client's sim is read-only", () => {
  test("the type checks are part of the type check (this file is in tsconfig's include)", async () => {
    const config = (await Bun.file(`${ROOT}/tsconfig.json`).json()) as { include: string[] };
    expect(config.include).toContain("tests");
    expect(typeof typeChecks).toBe("function");
  });

  test("a system handed the game's context reads the game's sim — a replica of the one its server steps — and what it asks by action shows there at once", () => {
    const { game } = headlessGame({ map: DUST_YARD });
    const ctx: ClientContext = game;
    expect(ctx.sim.state).toBe(game.sim.state);
    // The sim a system reads is not the one that is stepped: it shares nothing with it, and is its equal.
    expect(ctx.sim).not.toBe(game.authority);
    expect(ctx.sim.state.soldiers[0]).not.toBe(game.authority.state.soldiers[0]);
    expect(ctx.sim.stateHash()).toBe(game.authority.stateHash());
    expect(ctx.sim.soldier(game.localId)?.name).toBe("Player");
    const before = ctx.sim.state.soldiers.length;
    expect(ctx.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } })).toBeGreaterThan(0);
    expect(ctx.sim.state.soldiers.length).toBe(before + 1);
    expect(game.authority.state.soldiers.length).toBe(before + 1);
    // The action was the server's to take: its sim logged it.
    expect(game.authority.actionLog.at(-1)?.action.type).toBe("addSoldier");
    expect(ctx.sim.actionLog).toEqual([]);
  });

  test("stepped in the page (the local fallback), the sim a system reads is the very sim that is stepped", () => {
    const { game } = headlessGame({ map: DUST_YARD, local: true });
    const ctx: ClientContext = game;
    expect(ctx.sim).toBe(game.authority);
    expect(ctx.dispatch({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } })).toBeGreaterThan(0);
    expect(ctx.sim.actionLog.at(-1)?.action.type).toBe("addSoldier");
  });

  test("the view is the sim itself, not a copy: nothing is allocated to read it", () => {
    const sim = new Sim(parseMap(DUST_YARD), { seed: 1 });
    const view: SimView = sim;
    expect(view.state).toBe(sim.state);
    expect(view.world.all(PICKUP)).toBe(sim.world.all(PICKUP));
  });
});

// ------------------------------------------------------------------ 2. and 3. the lint

/**
 * The client-side modules that drive the sim: they hold the mutable `Sim` (the game; its drivers — a replica's, the
 * local one, a replay's; where a match is opened; the debug channel — the operator's way to the sim that is
 * stepped — and the debug API that reads through it).
 */
const DRIVERS = new Set(["src/client/game.ts", "src/client/driver.ts", "src/client/replica-driver.ts", "src/client/listen.ts", "src/client/replay-driver.ts", "src/client/debug.ts", "src/client/debug-channel.ts"]);

/** The source with its comments blanked (a name in a comment is not a use). */
const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

async function clientSide(): Promise<{ path: string; text: string }[]> {
  const out: { path: string; text: string }[] = [];
  for (const pattern of ["src/client/**/*.ts", "src/ui/**/*.ts", "src/audio/**/*.ts"]) {
    for await (const path of new Glob(pattern).scan({ cwd: ROOT })) out.push({ path, text: code(await Bun.file(`${ROOT}/${path}`).text()) });
  }
  return out;
}

/** What a module imports from the sim: [module, names]. */
function simImports(text: string): { from: string; names: string[] }[] {
  return [...text.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"((?:\.\.\/)+sim\/[^"]*)"/g)].map((m) => ({
    from: m[2]!.replace(/^(\.\.\/)+/, ""),
    names: m[1]!.split(",").map((n) => n.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!).filter((n) => n !== ""),
  }));
}

/**
 * The sim's functions that write what they are handed (a soldier, an item, an entity, the state) without asking for
 * the sim's context — the ones a frozen value would slip into. Tests and the sim's own debug operations call them;
 * the client side never does.
 */
const WRITERS = new Set([
  "restock", "putIn", "holdNow", "armWith", "resetLoadout", "fillKit", "fillLoadout", "stow", "unstow", "newItem", "setFields",
  "applyStatus", "clearStatus", "applyDamage", "heal", "give", "dropHeld", "pickUp",
  "spawnArea", "startArea", "endArea", "launchProjectile", "spawnProjectile", "spawnVehicle", "createDummies", "createRacks",
  "moveSoldier", "placeAtSpawn", "stepStance", "stepHands", "createState", "createSoldier", "leaveSeat", "takeSeat",
  "setTimeOfDay", "setWeatherTarget", "settleWeather", "stepEnv", "applyEnvRules", "createMatch", "runDebugOp",
]);

describe("client systems, the UI and the audio cannot mutate the sim", () => {
  test("only the modules that drive the sim name its mutable types (Sim, SimContext, World)", async () => {
    const files = await clientSide();
    expect(files.length).toBeGreaterThan(300);
    const offenders: string[] = [];
    for (const { path, text } of files) {
      if (DRIVERS.has(path)) continue;
      for (const { from, names } of simImports(text)) {
        if (from === "sim/sim" && names.includes("Sim")) offenders.push(`${path} imports Sim: take a SimView (sim/view.ts) and ask by ctx.dispatch`);
        if (from === "sim/context" && names.includes("SimContext")) offenders.push(`${path} imports SimContext: a query takes SimRead (sim/context.ts)`);
        if (from === "sim/world/world" && names.includes("World")) offenders.push(`${path} imports World: a query takes WorldRead (sim/context.ts)`);
      }
    }
    expect(offenders).toEqual([]);
  });

  test("the context's sim is typed as the read-only view", async () => {
    const system = code(await Bun.file(`${ROOT}/src/client/system.ts`).text());
    expect(system).toMatch(/readonly sim: SimView;/);
    expect(system).toMatch(/dispatch: Dispatch;/);
  });

  test("none of the sim's writers is imported on the client side (the debug API dispatches the sim's own operations)", async () => {
    const offenders: string[] = [];
    for (const { path, text } of await clientSide()) {
      // Where a match is opened (client/listen.ts), a match stepped in the page is made in the page: the local fallback's.
      for (const { from, names } of simImports(text)) for (const n of names) if (WRITERS.has(n) && !(path === "src/client/listen.ts" && n === "createMatch")) offenders.push(`${path} imports ${n} from ${from}`);
    }
    expect(offenders).toEqual([]);
  });

  test("no client-side module casts its way to a mutable sim", async () => {
    const offenders: string[] = [];
    for (const { path, text } of await clientSide()) {
      if (DRIVERS.has(path)) continue;
      if (/\bas\s+(unknown\s+as\s+)?(Sim|SimContext|World)\b/.test(text)) offenders.push(path);
    }
    expect(offenders).toEqual([]);
  });
});
