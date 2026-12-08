/**
 * The page's session (client/session/session.ts; shell.md SH.3): matches
 * start, end and change inside the page, on one renderer, one input and one
 * audio engine. Checked here over real games on the fake renderer: the page
 * that opens its match by its address is as it was; the menu's loop — the
 * backdrop, Start, pause, the way back —; restart and another mode or map;
 * who has the input; nothing of a match that ended is drawn or stepped again.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createDebugApi } from "../src/client/debug";
import type { Game } from "../src/client/game";
import { MENU_STAGE } from "../src/client/looks/backdrops";
import { FENCE_PATIENCE, MATCH_FADE_IN } from "../src/client/session/session";
import { changedSpec, matchLabel, restartSpec, specOf, type MatchPlan } from "../src/client/session/spec";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { optionsFromQuery } from "../src/client/url-options";
import { DEFAULT_MAP_ID, mapById } from "../src/maps";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { endSessions, fakeFence, headlessSession, manualRaf, type ManualRaf } from "./session-fixtures";

const YARD: MatchPlan = { map: mapById("dust-yard"), mode: "tdm", spawnProtection: 0 };
let raf: ManualRaf | null = null;

afterEach(() => {
  // The worlds a test left running end with it: nothing of them is there for the next test file.
  endSessions();
  raf?.restore();
  raf = null;
});

/** Run frames of the live loop until the session is on `screen` (a level's distance field is built a few ms a frame). */
function until(h: { session: { screen: string } }, screen: string, max = 400): void {
  for (let i = 0; i < max && h.session.screen !== screen; i++) raf!.frames(1);
  expect(h.session.screen).toBe(screen);
}

/** Step the game that runs `seconds` at 30 frames a second (a manual page's clock is the test's). */
function step(game: Game, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) game.advance(1 / 30);
}

describe("a page that opens its match by its address", () => {
  test("boots straight into it, exactly the game its options make: no menu, no curtain, the input handed over as it shows", () => {
    const h = headlessSession({ first: optionsFromQuery(new URLSearchParams("map=dust-yard&bots=2v3&mode=tdm&difficulty=hard")) });
    expect([h.session.screen, h.session.menu, h.session.started, h.input.enabled]).toEqual(["boot", false, false, false]);
    h.session.boot();
    const game = h.session.game;
    expect(h.session.screen).toBe("playing");
    expect([h.ready, h.games.length, h.curtain.labels.length, h.curtain.opens]).toEqual([[true], 1, 0, 0]);
    expect([game.backdrop, game.sim.state.mode.id, game.sim.map.data.def.id, game.settings.botDifficulty]).toEqual([false, "tdm", "dust-yard", "hard"]);
    expect(game.sim.state.soldiers.filter((s) => s.isBot).map((s) => s.team).sort()).toEqual([0, 0, 1, 1, 1]);
    expect(game.sim.soldier(game.localId)?.name).toBe("Player");
    expect([h.input.enabled, game.controlsLive, game.host, game.audio]).toEqual([true, true, h.session, h.audio]);
    expect(h.renderer.required).toBe(1);
    // The first match shows as the loading screen goes: no fade of its own.
    expect(game.fade.active).toBe(false);
    // Booting again does nothing.
    h.session.boot();
    expect(h.games).toHaveLength(1);
    // And the way back to a menu it does not have is refused.
    h.session.leave();
    expect([h.session.screen, h.session.game]).toEqual(["playing", game]);
  });

  test("with no options it is the sandbox on its own map, as ever", () => {
    const h = headlessSession({ first: optionsFromQuery(new URLSearchParams("")) });
    h.session.boot();
    const game = h.session.game;
    expect([game.sim.state.mode.id, game.sim.map.data.def.id]).toEqual(["sandbox", DEFAULT_MAP_ID]);
    expect(game.sim.state.soldiers.map((s) => s.name)).toEqual(["Player", "Viper"]);
  });

  test("the debug API follows the match that runs; ready is false while another is being made", () => {
    const h = headlessSession({ first: YARD });
    h.session.boot();
    const api = createDebugApi(() => h.session.game, undefined, h.session);
    const first = api.game;
    expect([api.ready, api.screen]).toEqual([true, "playing"]);
    api.debugStep(0.5);
    expect(first.sim.state.tick).toBeGreaterThan(20);
    // Another match, its making held under the curtain.
    h.curtain.hold = true;
    h.session.restart();
    expect([api.screen, api.ready, api.game]).toEqual(["loading", false, first]);
    h.curtain.finish();
    expect([api.screen, api.ready]).toEqual(["playing", true]);
    expect(api.game).not.toBe(first);
    expect(api.game.sim.state.tick).toBe(0);
    api.debugStep(0.25);
    expect(api.soldier()?.alive).toBe(true);
    expect([api.game.sim.state.tick > 10, first.sim.state.tick]).toEqual([true, first.sim.state.tick]);
    // A game on its own is always "playing".
    expect(createDebugApi(first).screen).toBe("playing");
  });
});

describe("a page whose address names a match, with the menu behind it", () => {
  test("boots straight into the match — no curtain, no backdrop built — and Main menu is the way to the menu from it", () => {
    const h = headlessSession({ menu: true, menuFirst: false, first: YARD });
    const menu = h.menu!;
    expect([h.session.screen, h.session.menu]).toEqual(["boot", true]);
    h.session.boot();
    const match = h.session.game;
    expect([h.session.screen, match.backdrop, match.sim.state.mode.id, match.sim.map.data.def.id]).toEqual(["playing", false, "tdm", "dust-yard"]);
    // As a page without a menu opens its match: under the page's own loading screen, every program waited for.
    expect([h.ready, h.games.length, h.curtain.labels.length, menu.opened.length, h.renderer.required]).toEqual([[true], 1, 0, 0, 1]);
    expect([h.input.enabled, match.controlsLive, match.host?.menu]).toEqual([true, true, true]);
    step(match, 0.5);
    // Main menu, from its pause menu: the match ends behind the curtain and the menu opens on its backdrop.
    match.setPaused(true);
    step(match, 0.1);
    expect(h.session.screen).toBe("paused");
    h.session.leave();
    const backdrop = h.session.game;
    expect([match.disposed, backdrop.backdrop, backdrop.localId, h.session.screen]).toEqual([true, true, -1, "menu"]);
    expect([menu.opened, menu.entered, h.curtain.labels]).toEqual([[backdrop], 1, [{ title: "Main menu", note: "Scrim" }]]);
    // From there the loop is the menu's own: Start makes a match, and Main menu comes back.
    menu.start(YARD);
    expect([h.session.screen, h.session.game.backdrop, menu.left]).toEqual(["playing", false, 1]);
    h.session.leave();
    expect([h.session.screen, menu.opened.length]).toEqual(["menu", 2]);
    expect(h.fatal).toEqual([]);
  });

  test("with a menu and nothing said, the page opens on the menu", () => {
    const h = headlessSession({ menu: true });
    h.session.boot();
    expect([h.session.screen, h.session.game.backdrop]).toEqual(["menu", true]);
  });
});

describe("the menu's loop", () => {
  test("boot → menu over its backdrop → Start → the match → pause → Main menu → the backdrop again", () => {
    const h = headlessSession({ menu: true });
    const menu = h.menu!;
    h.session.boot();
    const backdrop = h.session.game;
    expect([h.session.screen, backdrop.backdrop, backdrop.localId, backdrop.sim.map.data.def.id]).toEqual(["menu", true, -1, MENU_STAGE.map]);
    expect([menu.opened, menu.entered, h.input.enabled, backdrop.controlsLive]).toEqual([[backdrop], 1, true, false]);
    // The menu's backdrop does not wait for the programs a match would (where builds block, they are built behind it).
    expect(h.renderer.required).toBe(0);
    step(backdrop, 0.5);

    // Start: the menu leaves, the curtain comes down saying where to; the backdrop runs on under it until it is down.
    h.curtain.hold = true;
    menu.start(YARD);
    expect([h.session.screen, menu.left, h.input.enabled, h.session.game]).toEqual(["loading", 1, false, backdrop]);
    expect(h.curtain.labels).toEqual([{ title: "Dust Yard", note: "Team Deathmatch", mode: "tdm" }]);
    expect(backdrop.disposed).toBe(false);
    h.curtain.finish();
    const match = h.session.game;
    expect([backdrop.disposed, match.backdrop, match.sim.state.mode.id, h.session.screen]).toEqual([true, false, "tdm", "playing"]);
    expect([h.curtain.opens, h.input.enabled, match.controlsLive, match.host]).toEqual([1, true, true, h.session]);
    expect(h.ready).toEqual([true, false]);
    // A match that is played waits for every program first: nothing builds during play.
    expect(h.renderer.required).toBe(1);
    step(match, 1);

    // The pause menu is the match's own; the machine follows it.
    match.setPaused(true);
    step(match, 0.1);
    expect(h.session.screen).toBe("paused");
    match.setPaused(false);
    step(match, 0.1);
    expect(h.session.screen).toBe("playing");
    match.setPaused(true);
    step(match, 0.1);

    // Main menu: the match ends behind the curtain, and the menu opens again on a new backdrop.
    h.curtain.hold = false;
    h.session.leave();
    const again = h.session.game;
    expect([match.disposed, again.backdrop, again !== backdrop, h.session.screen]).toEqual([true, true, true, "menu"]);
    expect([menu.opened.length, menu.entered, h.curtain.labels.at(-1)]).toEqual([2, 2, { title: "Main menu", note: "Scrim" }]);
    expect(h.games).toEqual([backdrop, match, again]);
    // The old worlds are never stepped or drawn again, whoever still holds them.
    const [tick, frames] = [match.sim.state.tick, h.renderer.frames.length];
    step(match, 0.5);
    step(backdrop, 0.5);
    expect([match.sim.state.tick, h.renderer.frames.length]).toEqual([tick, frames]);
    step(again, 0.2);
    expect(h.renderer.frames.length).toBeGreaterThan(frames);
    expect(h.fatal).toEqual([]);
  });

  test("a match that ends says so: results, the pause menu over them, the next beginning by itself, the way back from the results", () => {
    const h = headlessSession({ menu: true });
    h.session.boot();
    h.menu!.start({ ...YARD, modeOptions: { scoreLimit: 1, intermission: 1 }, bots: [0, 1], settings: { botsAi: false } });
    const match = h.session.game;
    const score = (): void => {
      const enemy = match.sim.state.soldiers.find((s) => s.team === 1 && s.alive)!;
      // (A blow dealt by hand: to the sim that is stepped, the server's.)
      applyDamage(match.authority, enemy.id, blow({ damage: 500, attackerId: match.localId }));
    };
    step(match, 0.2);
    expect([h.session.screen, match.matchOver]).toEqual(["playing", false]);
    // The player's side scores the one point it takes.
    score();
    step(match, 0.2);
    expect([match.matchOver, h.session.screen, h.input.enabled]).toEqual([true, "results", true]);
    // Esc over the results: the pause menu; back from it, the results again.
    match.setPaused(true);
    step(match, 0.1);
    expect(h.session.screen).toBe("paused");
    match.setPaused(false);
    step(match, 0.1);
    expect(h.session.screen).toBe("results");
    // The intermission over, the mode begins the next match by itself: play goes on.
    step(match, 1.2);
    expect([match.matchOver, h.session.screen, h.session.game]).toEqual([false, "playing", match]);
    // Over again; from the results, back to the menu.
    score();
    step(match, 0.2);
    expect(h.session.screen).toBe("results");
    h.session.leave();
    expect([h.session.screen, match.disposed, h.session.game.backdrop]).toEqual(["menu", true, true]);
  });
});

describe("the match again, and another in its place", () => {
  test("Restart is a new match of the same plan, with the roster and the settings as they stand", () => {
    const h = headlessSession({ first: { ...YARD, bots: [1, 1], settings: { botsAi: false } } });
    h.session.boot();
    const first = h.session.game;
    // What the player changed since: a rule, the hour, a bot more on the other side.
    Object.assign(first.settings, { godMode: true, timeOfDay: 3 });
    first.applySettings();
    first.dispatch({ type: "addSoldier", init: { name: "Extra", team: 1, isBot: true } });
    step(first, 1);
    expect(first.sim.state.tick).toBeGreaterThan(50);
    h.session.restart();
    const next = h.session.game;
    expect([next !== first, first.disposed, h.session.screen]).toEqual([true, true, "playing"]);
    expect([next.sim.state.tick, next.sim.state.mode.id, next.sim.map.data.def.id]).toEqual([0, "tdm", "dust-yard"]);
    expect(next.sim.state.soldiers.filter((s) => s.isBot).map((s) => s.team).sort()).toEqual([0, 1, 1]);
    expect([next.settings.godMode, next.settings.timeOfDay, next.sim.rules.godMode, next.sim.state.env?.hour]).toEqual([true, 3, true, 3]);
    expect(h.curtain.labels).toEqual([{ title: "Dust Yard", note: "Team Deathmatch", mode: "tdm" }]);
    // A fresh game: fresh controls, a player at home in its own body.
    expect([next.controlsLive, next.localId === next.homeId, next.sim.soldier(next.localId)?.name]).toEqual([true, true, "Player"]);
  });

  test("another mode brings its own roster and map; another map keeps the mode; neither keeps the last match's toggles", () => {
    const h = headlessSession({ first: optionsFromQuery(new URLSearchParams("bots=3v3&noreload=1")) });
    h.session.boot();
    const sandbox = h.session.game;
    expect([sandbox.sim.state.mode.id, sandbox.sim.map.data.def.id, sandbox.settings.noReloads]).toEqual(["sandbox", DEFAULT_MAP_ID, true]);
    Object.assign(sandbox.settings, { godMode: true });
    sandbox.applySettings();
    h.session.restart();
    expect(h.session.game.settings.godMode).toBe(true);

    h.session.change({ mode: "dm" });
    const dm = h.session.game;
    expect([dm.sim.state.mode.id, dm.sim.map.data.def.id, h.session.screen]).toEqual(["dm", "dust-yard", "playing"]);
    // The mode's own roster (the page's `?bots=3v3` was the sandbox's), the page's own options kept, the toggle gone.
    expect(dm.sim.state.soldiers.filter((s) => s.isBot)).toHaveLength(5);
    expect([dm.settings.noReloads, dm.settings.godMode]).toEqual([true, false]);

    h.session.change({ map: "dust-valley" });
    const valley = h.session.game;
    expect([valley.sim.state.mode.id, valley.sim.map.data.def.id]).toEqual(["dm", "dust-valley"]);
    // Back to the sandbox: the map picked stays picked.
    h.session.change({ mode: "sandbox" });
    expect([h.session.game.sim.state.mode.id, h.session.game.sim.map.data.def.id]).toEqual(["sandbox", "dust-valley"]);
    expect(h.games).toHaveLength(5);
    expect(h.games.slice(0, 4).every((g) => g.disposed)).toBe(true);
    // A mode or a map the game does not have changes nothing.
    const errors: unknown[] = [];
    const real = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      h.session.change({ mode: "no-such-mode" });
      h.session.change({ map: "no-such-map" });
    } finally {
      console.error = real;
    }
    expect([errors.length, h.games.length, h.session.screen]).toEqual([2, 5, "playing"]);
  });

  test("the plans are plain data: a restart leaves the plan as it was, a change drops the roster's options", () => {
    const plan: MatchPlan = { mode: "tdm", map: mapById("dust-yard"), bots: [2, 3], teams: ["raiders", "taskforce"], freeForAll: true, modeOptions: { scoreLimit: 9 }, settings: { botsAi: false } };
    const again = restartSpec(plan, { settings: { ...DEFAULT_SETTINGS, godMode: true }, bots: [1.9, 99, -3] });
    expect(again.plan).toBe(plan);
    // (Whole, none below 0, 63 bots in all: sim/recipe.ts capRoster.)
    expect(again.options).toMatchObject({ mode: "tdm", bots: [1, 62, 0], prefs: {}, modeOptions: { scoreLimit: 9 } });
    expect(again.options.settings).toMatchObject({ godMode: true });
    const dm = changedSpec(plan, { mode: "dm" });
    expect(dm.plan).toEqual({ mode: "dm", map: mapById("dust-yard"), settings: { botsAi: false } });
    expect(dm.options).toBe(dm.plan);
    // The same mode is no change of mode: its roster stays.
    expect(changedSpec(plan, { mode: "tdm" }).plan).toEqual(plan);
    expect(changedSpec(plan, { map: "dust-valley" }).plan).toEqual({ ...plan, map: mapById("dust-valley") });
    // A map the new mode is not played on goes with the roster (MapDef.modes): a heist opens on its own level, and a
    // fight after it on its own ground; a map that names no modes (a test's) stays.
    expect(changedSpec(plan, { mode: "heist" }).plan).toEqual({ mode: "heist", settings: { botsAi: false } });
    expect(changedSpec({ mode: "heist", map: mapById("depot") }, { mode: "tdm" }).plan).toEqual({ mode: "tdm" });
    expect(changedSpec({ mode: "tdm", map: mapById("test-yard") }, { mode: "heist" }).plan).toEqual({ mode: "heist", map: mapById("test-yard") });
    expect(() => changedSpec(plan, { mode: "no-such-mode" })).toThrow();
    expect(specOf(plan)).toEqual({ options: plan, plan });
    // What the curtain says: the plan's map, else its mode's own; the mode's name.
    expect(matchLabel(plan)).toEqual({ title: "Dust Yard", note: "Team Deathmatch", mode: "tdm" });
    expect(matchLabel({})).toEqual({ title: mapById(DEFAULT_MAP_ID).name, note: "Sandbox", mode: "sandbox" });
    expect(matchLabel({ mode: "dm" })).toEqual({ title: "Dust Yard", note: "Deathmatch", mode: "dm" });
  });
});

describe("on the live loop", () => {
  test("live solo matches draw a fresh seed on start and restart unless pinned", () => {
    raf = manualRaf();
    const h = headlessSession({ manual: false, menu: true });
    h.session.boot();
    until(h, "menu");
    h.menu!.start({ mode: "tdm", map: mapById("dust-yard") });
    until(h, "playing");
    const s1 = h.session.game.authority.seed;
    h.session.restart();
    until(h, "playing");
    const s2 = h.session.game.authority.seed;
    h.session.restart();
    until(h, "playing");
    const s3 = h.session.game.authority.seed;
    // Across three live runs, fresh draws vary (not stuck on one constant seed).
    expect(new Set([s1, s2, s3]).size).toBeGreaterThan(1);
    // Explicit seed is honored verbatim across restarts.
    h.session.play({ mode: "tdm", map: mapById("dust-yard"), seed: 123456 });
    until(h, "playing");
    expect(h.session.game.authority.seed).toBe(123456);
    h.session.restart();
    until(h, "playing");
    expect(h.session.game.authority.seed).toBe(123456);
  });

  test("a world is made behind the curtain: the old one runs until it is down, the new one loads, then plays from its first tick as the curtain lifts", () => {
    raf = manualRaf();
    const h = headlessSession({ menu: true, manual: false });
    h.session.boot();
    const backdrop = h.session.game;
    // Its own loop: the first whole frame takes it to the menu.
    expect(h.session.screen).toBe("boot");
    until(h, "menu");
    expect(h.ready).toEqual([true]);
    raf.frames(20);
    const ticks = backdrop.sim.state.tick;
    expect(ticks).toBeGreaterThan(10);

    h.curtain.hold = true;
    h.menu!.start(YARD);
    raf.frames(5);
    // Under the falling curtain the backdrop still runs; nobody has the input, and nothing is being made yet.
    expect(backdrop.sim.state.tick).toBeGreaterThan(ticks);
    expect([h.session.screen, h.input.enabled]).toEqual(["loading", false]);
    expect(h.session.progress()).toEqual({ step: "Loading", fraction: 0, detail: "" });
    h.curtain.finish();
    const match = h.session.game;
    expect([backdrop.disposed, h.session.screen, match.controlsLive]).toEqual([true, "loading", false]);
    // What the curtain prints is what is waited for: the level's textures first (a share of the rule), then the frame.
    // What the curtain prints is what is waited for: the programs a backend is still building, then the frame.
    const idle = h.renderer.buildProgress;
    h.renderer.buildProgress = () => ({ ready: 3, wanted: 12, total: 40, building: "water", pending: 9 });
    expect(h.session.progress()).toEqual({ step: "Preparing shaders 3/12", fraction: 0.625, detail: "water" });
    // (On a machine that prepares them for the first time, the session says so: tests/shader-history.test.ts.)
    h.renderer.buildProgress = idle;
    expect(h.session.progress()).toEqual({ step: "Drawing the first frame", fraction: 1, detail: "" });
    const drawn = h.renderer.frames.length;
    until(h, "playing");
    // Its first whole frame: the curtain lifts, the match comes up out of black from its first tick — black already
    // in the frame the curtain starts to lift over, before the match has drawn again.
    expect([match.sim.state.tick, match.fade.active, match.controlsLive, h.input.enabled]).toEqual([0, true, true, true]);
    expect([MATCH_FADE_IN.from, match.post.fade]).toEqual([1, 1]);
    raf.frames(30);
    expect(match.sim.state.tick).toBeGreaterThan(20);
    // Every frame since the swap was the match's; the backdrop's loop asked for none.
    expect(h.renderer.frames.length).toBeGreaterThan(drawn + 20);
    expect(backdrop.sim.state.tick).toBeLessThan(ticks + 30);
    const after = backdrop.sim.state.tick;
    raf.frames(10);
    expect(backdrop.sim.state.tick).toBe(after);
  });

  test("the curtain lifts over a frame the GPU has drawn, not one still in the driver: it waits for the GPU's word — and not for ever", () => {
    raf = manualRaf();
    const fence = fakeFence();
    const h = headlessSession({ menu: true, manual: false, fence });
    h.session.boot();
    // The page's first world shows as its loading screen goes, as ever: nothing is asked of the fence.
    until(h, "menu");
    expect([fence.marks, fence.asked]).toEqual([0, 0]);

    h.menu!.start(YARD);
    const match = h.session.game;
    for (let i = 0; i < 400 && fence.marks === 0; i++) raf.frames(1);
    // Its first whole frame is asked for: marked, and the curtain stays down — the match drawn under it, its clock held.
    expect([fence.marks, h.curtain.opens, h.session.screen]).toEqual([1, 0, "loading"]);
    const drawn = h.renderer.frames.length;
    raf.frames(30);
    expect([h.curtain.opens, h.session.screen, match.sim.state.tick, h.input.enabled]).toEqual([0, "loading", 0, false]);
    expect(h.renderer.frames.length).toBeGreaterThan(drawn + 20);
    expect(fence.asked).toBe(30);
    expect(h.session.progress()).toEqual({ step: "Drawing the first frame", fraction: 1, detail: "" });
    // The GPU's word: it lifts in that frame, and the match plays.
    fence.done = true;
    raf.frames(1);
    expect([h.curtain.opens, h.session.screen, match.fade.active]).toEqual([1, "playing", true]);
    raf.frames(10);
    expect([fence.marks, fence.asked, match.sim.state.tick > 3]).toEqual([1, 31, true]);

    // A GPU that never answers does not keep the player waiting for ever.
    fence.done = false;
    h.session.leave();
    for (let i = 0; i < 400 && fence.marks === 1; i++) raf.frames(1);
    expect([fence.marks, h.session.screen]).toEqual([2, "loading"]);
    raf.frames(FENCE_PATIENCE - 1);
    expect(h.session.screen).toBe("loading");
    raf.frames(1);
    expect([h.session.screen, h.curtain.opens, h.menu!.entered]).toEqual(["menu", 2, 2]);
  });

  test("a keypress made while the match loaded is not the match's first command", () => {
    raf = manualRaf();
    const h = headlessSession({ first: YARD, manual: false });
    h.session.boot();
    until(h, "playing");
    h.curtain.hold = true;
    h.session.restart();
    h.curtain.finish();
    // Pressed under the curtain (a real device would not even hear it: the session has its switch off).
    const match = h.session.game;
    let shots = 0;
    match.sim.events.on("shot", () => void shots++);
    h.input.pressedNow.add("respawn");
    h.input.pressedNow.add("fire");
    expect(match.controlsLive).toBe(false);
    until(h, "playing");
    expect(h.input.pressedNow.size).toBe(0);
    raf.frames(10);
    expect([match.sim.state.tick > 3, shots]).toEqual([true, 0]);
  });

  test("a frame that throws stops the page on its error screen: the machine is halted, the input off, nothing asked for after", () => {
    raf = manualRaf();
    const h = headlessSession({ first: YARD, manual: false });
    h.session.boot();
    until(h, "playing");
    raf.frames(5);
    h.renderer.failWith = new Error("shader exploded");
    raf.frames(1);
    expect([h.session.screen, h.fatal.length, h.input.enabled, h.session.game.halted]).toEqual(["halted", 1, false, true]);
    expect(h.fatal[0]).toContain("shader exploded");
    h.session.restart();
    h.session.change({ mode: "dm" });
    expect([h.games.length, raf.pending]).toEqual([1, 0]);
    // A loss of the context after that says nothing twice.
    h.session.haltOn(new Error("again"));
    expect(h.fatal).toHaveLength(1);
  });
});

describe("a world that cannot be made", () => {
  test("stops the page on its error screen, with what failed", () => {
    const h = headlessSession({ first: { ...YARD, teams: ["no-such-team"] } });
    h.session.boot();
    expect([h.session.screen, h.session.started, h.fatal.length]).toEqual(["halted", false, 1]);
    expect(h.fatal[0]).toContain("no-such-team");
    expect(() => h.session.game).toThrow("no game");
  });
});
