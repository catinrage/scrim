/**
 * A match ends cleanly (client/game.ts `dispose`; docs/plan/milestones/shell.md
 * SH.3): everything it made is let go — its frame loop, its sim's listeners,
 * every system and what each holds, the debug helpers registered for it, what
 * its systems published for one another — and nothing it was given: the
 * renderer and its level textures go on to the next match. A system gets its
 * disposal by construction: its sim subscriptions go with the sim, what its
 * `attach` returns is released, what it takes through the match's scope too.
 */
import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { barrelOf } from "../src/client/barrels";
import { DEBUG_EXT, registerDebug } from "../src/client/debug-ext";
import { Game } from "../src/client/game";
import { livePose } from "../src/client/rig/anchors";
import type { ClientSystem } from "../src/client/system";
import { SYSTEM_FACTORIES } from "../src/client/systems";
import { feedOf } from "../src/client/systems/drone-view";
import { shownPings } from "../src/client/systems/pings";
import type { ListenTarget } from "../src/core/scope";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { WALLDIST_RES, type LevelTextures } from "../src/render/level-textures";
import { fakeRenderer, pumpToIdle, withWindow } from "./fake-gl";
import { headlessGame, ScriptedInput } from "./game-fixtures";

const ROOT = `${import.meta.dir}/..`;
const YARD = { map: mapById("dust-yard"), bots: [1, 2] as const, settings: { botsAi: true } };

/** A few seconds of a fight at 30 frames a second: shots, hits, deaths — what the systems hold is not empty. */
function fight(game: Game, seconds = 2): void {
  game.forced = { buttons: BUTTON.Fire };
  for (let i = 0; i < seconds * 30; i++) game.advance(1 / 30);
}

/**
 * What `make` makes, and the debug tracks registered for it (a world another test in this process left running
 * may have its own still up: those are not this game's to take out).
 */
function withTracks<T>(make: () => T): { made: T; tracks: string[] } {
  const before = { ...DEBUG_EXT };
  const made = make();
  return { made, tracks: Object.keys(DEBUG_EXT).filter((t) => DEBUG_EXT[t] !== before[t]) };
}

/** The game's systems (its own list: private, read here to watch each one's end). */
const systemsOf = (game: Game): ClientSystem[] => (game as unknown as { systems: ClientSystem[] }).systems;

describe("a match that ends", () => {
  test("every system is released once, the last attached first; the sim's listeners, the debug helpers and what the systems published go", () => {
    const {
      made: { game, renderer },
      tracks,
    } = withTracks(() => headlessGame(YARD));
    fight(game);
    const names = systemsOf(game).map((s) => s.name);
    expect(names).toHaveLength(SYSTEM_FACTORIES.length);
    // Each system's own dispose, counted (the game calls it as it stands at the end).
    const order: string[] = [];
    for (const s of systemsOf(game)) {
      const own = s.dispose?.bind(s);
      if (!own) continue;
      s.dispose = () => {
        order.push(s.name);
        own();
      };
    }
    const withDispose = systemsOf(game).filter((s) => s.dispose).map((s) => s.name);
    expect(game.sim.events.listeners).toBeGreaterThan(100);
    expect(tracks).toEqual(expect.arrayContaining(["ui", "soldier", "effects", "audio", "entities"]));
    expect(livePose(game.localId)).toBeDefined();
    expect(barrelOf(game.localId)).toBeDefined();
    const ticks = game.sim.state.tick;
    const frames = renderer.frames.length;

    expect(game.dispose()).toEqual([]);

    expect(game.disposed).toBe(true);
    expect(game.halted).toBe(false);
    expect(order).toEqual([...withDispose].reverse());
    expect(game.sim.events.listeners).toBe(0);
    expect(game.scope.size).toBe(0);
    expect(systemsOf(game)).toHaveLength(0);
    for (const track of tracks) expect({ track, left: track in DEBUG_EXT }).toEqual({ track, left: false });
    expect(livePose(game.localId)).toBeUndefined();
    expect(barrelOf(game.localId)).toBeUndefined();
    expect(shownPings()).toHaveLength(0);
    expect(feedOf()).toBeNull();
    expect([game.glow.count, game.lit.count]).toEqual([0, 0]);
    // It ticks and draws no more, and ending it again does nothing.
    game.advance(1);
    game.render();
    expect(game.sim.state.tick).toBe(ticks);
    expect(renderer.frames.length).toBe(frames);
    expect(game.dispose()).toEqual([]);
    expect(order).toHaveLength(withDispose.length);
  });

  test("its frame loop stops: the frame already asked for does nothing, and none is asked for after it", () => {
    const g = globalThis as unknown as { requestAnimationFrame?: (cb: (now: number) => void) => number };
    const real = g.requestAnimationFrame;
    let queue: ((now: number) => void)[] = [];
    g.requestAnimationFrame = (cb) => queue.push(cb);
    try {
      const { game, renderer } = headlessGame(YARD);
      let ready = 0;
      game.onReady = () => void ready++;
      game.start();
      let now = 0;
      const pump = (): void => {
        const run = queue;
        queue = [];
        for (const cb of run) cb((now += 16));
      };
      for (let i = 0; i < 20; i++) pump();
      expect(ready).toBe(1);
      const drawn = renderer.frames.length;
      expect(drawn).toBeGreaterThan(10);
      game.dispose();
      expect(queue).toHaveLength(1);
      pump();
      expect(queue).toHaveLength(0);
      expect(renderer.frames.length).toBe(drawn);
    } finally {
      if (real === undefined) delete g.requestAnimationFrame;
      else g.requestAnimationFrame = real;
    }
  });

  test("a system's disposal is by construction: what attach returns, what it takes through the scope, its listeners on the sim", () => {
    const { game } = headlessGame(YARD);
    const released: string[] = [];
    const page = { listeners: 0 } as { listeners: number } & ListenTarget;
    page.addEventListener = () => void page.listeners++;
    page.removeEventListener = () => void page.listeners--;
    let heard = 0;
    game.addSystem({
      name: "test-returns",
      attach(ctx) {
        // Never unsubscribed by hand: it goes with the match's sim.
        ctx.sim.events.on("shot", () => void heard++);
        ctx.scope?.listen(page, "keydown", () => {});
        ctx.scope?.add(() => released.push("scope"));
        registerDebug("test-returns", { n: () => heard });
        return [() => released.push("release"), { dispose: () => released.push("object") }];
      },
      dispose: () => released.push("dispose"),
    });
    game.addSystem({ name: "test-one", attach: () => () => released.push("one") });
    game.addSystem({ name: "test-none", attach: () => {} });
    fight(game, 1);
    expect(heard).toBeGreaterThan(0);
    expect(page.listeners).toBe(1);
    expect(DEBUG_EXT["test-returns"]).toBeDefined();
    const shots = heard;
    expect(game.dispose()).toEqual([]);
    // The last attached first; of one system, what its attach returned (the last of it first), then what it took
    // through the scope while attaching, then its dispose.
    expect(released).toEqual(["one", "object", "release", "scope", "dispose"]);
    expect(page.listeners).toBe(0);
    expect(DEBUG_EXT["test-returns"]).toBeUndefined();
    // Nothing reaches a listener of the sim after the end, even if someone stepped it (the server's: the replica is never stepped).
    game.authority.step(new Map());
    expect(heard).toBe(shots);
    // A system added to a match that has ended is not attached.
    let late = 0;
    game.addSystem({ name: "test-late", attach: () => void late++ });
    expect(late).toBe(0);
  });

  test("a system that fails to let go does not keep the others: the failures are named, and a halt reports them", () => {
    const { game } = headlessGame(YARD);
    let after = 0;
    game.addSystem({ name: "test-first", dispose: () => void after++ });
    game.addSystem({
      name: "test-broken",
      attach: () => () => {
        throw new Error("no such node");
      },
      dispose: () => {
        throw new Error("already gone");
      },
    });
    expect(game.dispose()).toEqual(["test-broken release: no such node", "test-broken dispose: already gone"]);
    expect(after).toBe(1);
    expect(game.sim.events.listeners).toBe(0);

    const { game: halting } = headlessGame(YARD);
    halting.addSystem({
      name: "test-broken",
      dispose: () => {
        throw new Error("already gone");
      },
    });
    const fatal: string[] = [];
    halting.onFatal = (m) => fatal.push(m);
    halting.halt("stopped");
    expect(fatal).toEqual(["stopped\n(test-broken dispose: already gone)"]);
    expect([halting.halted, halting.disposed]).toEqual([true, true]);
  });

  test("what one match's systems published is not taken away by an older match ending after it started", () => {
    const { game: old } = headlessGame(YARD);
    fight(old, 1);
    const {
      made: { game: next },
      tracks,
    } = withTracks(() => headlessGame(YARD));
    fight(next, 1);
    const helpers = tracks.map((t) => DEBUG_EXT[t]);
    expect(tracks).toEqual(expect.arrayContaining(["ui", "soldier", "effects", "audio", "entities"]));
    old.dispose();
    // The newer match's helpers and its soldiers' barrels are still the ones read.
    expect(tracks.map((t) => DEBUG_EXT[t])).toEqual(helpers);
    next.advance(1 / 30);
    expect(barrelOf(next.localId)).toBeDefined();
    expect(livePose(next.localId)).toBeDefined();
    next.dispose();
    expect(Object.keys(DEBUG_EXT).filter((t) => tracks.includes(t))).toEqual([]);
  });

  test("helpers registered outside a game are their owner's: the release registerDebug returns takes them out", () => {
    const off = registerDebug("test-page", { n: () => 1 });
    const { game } = headlessGame(YARD);
    game.dispose();
    expect(DEBUG_EXT["test-page"]).toBeDefined();
    // Registered again by another owner since: the first owner's release leaves it alone.
    const second = registerDebug("test-page", { n: () => 2 });
    off();
    expect((DEBUG_EXT["test-page"]!.n as () => number)()).toBe(2);
    second();
    expect(DEBUG_EXT["test-page"]).toBeUndefined();
  });
});

describe("what a match was given goes on to the next", () => {
  /** A game on the real renderer over the recording fake GL. */
  function onFakeGl() {
    const { renderer, fake } = fakeRenderer({ eager: true });
    pumpToIdle(renderer);
    const make = (map: string): Game => new Game(renderer, new ScriptedInput(), { map: mapById(map), bots: [0, 1], spawnProtection: 0 });
    const count = (name: string): number => fake.named(name).length;
    /** The level the renderer draws (its own, private: read here to see whether it was kept). */
    const level = (): LevelTextures => (renderer as unknown as { level: LevelTextures }).level;
    /** Textures made and not freed. */
    const textures = (): number => count("createTexture") - count("deleteTexture");
    return { renderer, fake, make, count, level, textures };
  }

  test("the level's textures are the renderer's: kept for the same map, replaced when the next match's map differs", () => {
    const { fake, make, count, level, textures } = onFakeGl();
    const first = make("dust-yard");
    withWindow(() => first.render());
    const yard = level();
    const live = textures();
    const programs = count("createProgram");
    const freed = count("deleteTexture");
    first.dispose();
    // The match's end frees nothing of the renderer's.
    expect(count("deleteTexture")).toBe(freed);
    // The same map again: the same textures, none made, its distance field neither built nor sent again — and no
    // program built.
    const fields = (): number => fake.named("texSubImage2D").filter((c) => c.args[4] === yard.w * WALLDIST_RES).length;
    const sent = fields();
    expect(sent).toBe(1);
    const again = make("dust-yard");
    withWindow(() => again.render());
    expect(level()).toBe(yard);
    expect([textures(), fields()]).toEqual([live, sent]);
    // A tile that changes in the new match is marked on them (they are its sim's now): a patch of the field is sent.
    // (The textures send only what moved: a tile that is floor where a wall stood, its texel and the field round it.)
    again.sim.map.tiles.solid[5] = 0;
    again.sim.map.tiles.height[5] = 0;
    again.sim.events.emit("tile", { tx: 5, ty: 0 } as never);
    const uploads = count("texSubImage2D");
    withWindow(() => again.render());
    expect(count("texSubImage2D") - uploads).toBe(2);
    again.dispose();
    // Another map: its textures replace the last one's, and none is left behind.
    const other = make("test-yard");
    withWindow(() => other.render());
    expect(level()).not.toBe(yard);
    expect([level().w, level().h]).toEqual([other.sim.map.tiles.w, other.sim.map.tiles.h]);
    expect(textures()).toBe(live);
    other.dispose();
    // And back.
    const back = make("dust-yard");
    withWindow(() => back.render());
    expect(textures()).toBe(live);
    expect(count("createProgram")).toBe(programs);
    back.dispose();
  });

  test("a map whose tiles the last match changed is not taken for the same map", () => {
    const { make, level } = onFakeGl();
    const first = make("dust-yard");
    const was = level();
    // Something of the map changes while it is played (a tile: a door swung, a wall broke).
    const tiles = first.sim.map.tiles;
    tiles.solid[tiles.solid.findIndex((s) => s !== 0)] = 0;
    first.dispose();
    const next = make("dust-yard");
    expect(level()).not.toBe(was);
    next.dispose();
    // Left as it was made, it serves the next match.
    const kept = level();
    make("dust-yard").dispose();
    expect(level()).toBe(kept);
  });
});

describe("the rule for match-scoped code", () => {
  /** A file may add a listener to the window or the document only if it also takes it off, or goes through a scope. */
  test("no client system or UI of a match listens on the window or the document without taking the listener off again", async () => {
    const offenders: string[] = [];
    for (const pattern of ["src/client/systems/**/*.ts", "src/client/renderers/**/*.ts", "src/ui/*.ts"]) {
      for await (const raw of new Glob(pattern).scan({ cwd: ROOT })) {
        const path = raw.replaceAll("\\", "/");
        const code = (await Bun.file(`${ROOT}/${path}`).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
        for (const target of ["window", "document", "document.body"]) {
          const added = code.split(`${target}.addEventListener(`).length - 1;
          const removed = code.split(`${target}.removeEventListener(`).length - 1;
          if (added > removed) offenders.push(`${path}: ${added} listener(s) added to ${target}, ${removed} taken off — use ctx.scope.listen, or return the release from attach`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
