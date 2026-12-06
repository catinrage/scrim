/**
 * A game's own scene behind its menu entry (docs/plan/milestones/shell.md:
 * "Heist's own backdrop in the menu"): a view of another ground than the one
 * behind the menu is another stage's (client/looks/backdrops.ts `STAGES`),
 * and the session makes that stage in the place of the one that runs — the
 * menu staying up, the scene dark while it is made, and never while the
 * player is still running down the list.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { backdropOptions } from "../src/client/backdrop/director";
import type { PageRoot } from "../src/client/config/apply";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { BACKDROPS, DEPOT_STAGE, MENU_STAGE, stageOf, STAGES } from "../src/client/looks/backdrops";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { Session, STAGE_FADE_IN, type MenuPort } from "../src/client/session/session";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { Input } from "../src/core/input";
import { mapById, mapSuits } from "../src/maps";
import { HEIST_NIGHT } from "../src/sim/teams/mode-heist";
import { modeById } from "../src/sim/teams/modes";
import { Curtain } from "../src/ui/shell/curtain";
import { FEED_REST, FeedSwitch, STAGE_REST } from "../src/ui/shell/feed";
import { menuGames } from "../src/ui/shell/games";
import { prepareShell } from "../src/ui/shell/open";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { fakeRenderer, pumpToIdle } from "./fake-gl";
import { endSessions, headlessSession, manualRaf, type ManualRaf } from "./session-fixtures";

let raf: ManualRaf | null = null;
let dom: FakeDom | null = null;
/** The session of a test's own page (the real menu on the fake page): its world ends with the test. */
let paged: Session | null = null;
afterEach(() => {
  endSessions();
  if (paged?.started) paged.game.dispose();
  paged = null;
  raf?.restore();
  raf = null;
  dom?.restore();
  dom = null;
});

describe("the stages", () => {
  test("every backdrop is a view of a map that has a stage, and every stage's own view is of its map", () => {
    for (const b of Object.values(BACKDROPS)) expect({ id: b.id, staged: stageOf(b.id)?.map }).toEqual({ id: b.id, staged: b.map });
    for (const [map, stage] of Object.entries(STAGES)) {
      expect([stage.map, BACKDROPS[stage.backdrop]?.map, mapById(map).id]).toEqual([map, map, map]);
      if (stage.mode !== undefined) expect({ map, mode: stage.mode, suits: mapSuits(mapById(map), modeById(stage.mode).id) }).toEqual({ map, mode: stage.mode, suits: true });
    }
    // Every game the menu lists has its scene on a stage.
    for (const hud of Object.values(MODE_HUDS)) if (hud.menu) expect({ mode: hud.id, staged: stageOf(hud.menu.backdrop) !== undefined }).toEqual({ mode: hud.id, staged: true });
    expect(stageOf(MODE_HUDS.heist!.menu!.backdrop)).toBe(DEPOT_STAGE);
  });

  test("Heist's stage is a match of Heist with nobody playing: the game's own night, its guards thinking for themselves", () => {
    const depot = backdropOptions(DEPOT_STAGE, DEFAULT_SETTINGS);
    expect([depot.backdrop, depot.mode, depot.map?.id, depot.bots, depot.settings?.botsAi, depot.settings?.timeOfDay]).toEqual([true, "heist", "depot", undefined, true, HEIST_NIGHT.hour]);
    // The menu's own stage is as it was: the sandbox, no roster, its guards the director's.
    const yard = backdropOptions(MENU_STAGE, DEFAULT_SETTINGS);
    expect([yard.mode, yard.map?.id, yard.bots, yard.settings?.botsAi]).toEqual(["sandbox", "dust-yard", [], false]);
  });
});

describe("the feed", () => {
  test("a view of another ground never comes at once, and waits longer than a camera's cut", () => {
    const feed = new FeedSwitch("yard-court");
    // A level entered: a camera of this ground cuts at once — one of another does not.
    expect(feed.want("yard-east", "yard-court", true)).toBe("yard-east");
    expect(feed.want("depot-yard", "yard-east", true, true)).toBeNull();
    expect(feed.tick(FEED_REST + 0.01, "yard-east")).toBeNull();
    expect(STAGE_REST).toBeGreaterThan(FEED_REST * 2);
    expect(feed.tick(STAGE_REST - FEED_REST, "yard-east")).toBe("depot-yard");
    // Running on down the list before it has rested drops it.
    feed.want("depot-yard", "yard-east", false, true);
    feed.tick(STAGE_REST / 2, "yard-east");
    expect(feed.want("yard-arcade", "yard-east", false)).toBeNull();
    expect(feed.tick(STAGE_REST / 2, "yard-east")).toBe("yard-arcade");
    expect(feed.tick(STAGE_REST, "yard-arcade")).toBeNull();
    expect(feed.asked).toBe("yard-arcade");
  });
});

describe("the session changes the menu's stage", () => {
  test("the backdrop ends and the other stage's match is made in its place: the menu is told, and never reopened", () => {
    const h = headlessSession({ menu: true });
    h.session.boot();
    const yard = h.session.game;
    expect([h.session.screen, yard.sim.map.data.def.id, h.menu!.opened.length]).toEqual(["menu", "dust-yard", 1]);
    expect(h.menu!.restage("depot")).toBe(true);
    const depot = h.session.game;
    expect([yard.disposed, depot === yard, depot.backdrop, depot.sim.map.data.def.id, depot.sim.state.mode.id, h.session.screen]).toEqual([true, false, true, "depot", "heist", "menu"]);
    // Nobody plays it; its nine guards are the game's own, at the level's posts.
    expect([depot.localId, depot.sim.state.soldiers.length, depot.sim.state.soldiers.every((s) => s.isBot && s.team === 1)]).toEqual([-1, 9, true]);
    expect([depot.settings.timeOfDay, depot.settings.botsAi, depot.sim.state.env!.moonlight]).toEqual([HEIST_NIGHT.hour, true, HEIST_NIGHT.moonlight]);
    // The menu was left standing: told once that its stage went, handed the next — not opened again, never left.
    expect([h.menu!.opened.length, h.menu!.unstaged, h.menu!.staged, h.menu!.left, h.menu!.entered]).toEqual([1, 1, [depot], 0, 1]);
    expect(h.games).toEqual([yard, depot]);
    // The guards walk their rounds: the game plays itself behind the menu.
    const at = depot.sim.state.soldiers.map((s) => `${s.x.toFixed(1)},${s.y.toFixed(1)}`);
    for (let i = 0; i < 240; i++) depot.advance(1 / 30, false);
    expect(depot.sim.state.soldiers.filter((s, i) => `${s.x.toFixed(1)},${s.y.toFixed(1)}` !== at[i]).length).toBeGreaterThan(0);
    expect(depot.matchOver).toBe(false);
    // And back; a match started from the menu takes the stage's place as it took the first's.
    expect(h.menu!.restage("dust-yard")).toBe(true);
    expect([depot.disposed, h.session.game.sim.map.data.def.id, h.session.game.sim.state.mode.id, h.menu!.staged.length]).toEqual([true, "dust-yard", "sandbox", 2]);
    h.menu!.start({ map: mapById("dust-yard"), mode: "tdm" });
    expect([h.session.screen, h.menu!.left, h.session.game.backdrop]).toEqual(["playing", 1, false]);
    // While a match is played there is no stage to change.
    expect(h.session.restage("depot")).toBe(false);
    expect(h.session.game.sim.map.data.def.id).toBe("dust-yard");
  });

  test("on the live loop the old scene goes dark first, the stage is changed in the dark, and the new one comes up out of black once it has drawn", () => {
    raf = manualRaf();
    const h = headlessSession({ menu: true, manual: false });
    h.session.boot();
    for (let i = 0; i < 400 && h.session.screen !== "menu"; i++) raf.frames(1);
    const yard = h.session.game;
    raf.frames(10);
    expect([h.session.screen, yard.post.fade]).toEqual(["menu", 0]);
    expect(h.session.restage("depot")).toBe(true);
    // Asked: nothing is changed yet — the scene goes black with the next frame.
    expect([h.session.game === yard, yard.disposed]).toEqual([true, false]);
    raf.frames(1);
    expect([yard.post.fade, h.session.game === yard]).toEqual([1, true]);
    // Asked again meanwhile, it is the last stage asked for that is made.
    expect(h.session.restage("dust-yard")).toBe(true);
    expect(h.session.restage("depot")).toBe(true);
    raf.frames(3);
    const depot = h.session.game;
    expect([yard.disposed, depot.sim.map.data.def.id, h.menu!.unstaged, h.menu!.staged.length, h.games.length]).toEqual([true, "depot", 1, 1, 2]);
    // Dark while it loads; then up out of black, as a camera's cut comes up.
    expect(depot.post.fade).toBe(1);
    let frames = 0;
    while (depot.post.fade === 1 && frames++ < 400) raf.frames(1);
    expect([depot.fade.active, depot.post.fade < 1, depot.post.fade > 0.5]).toEqual([true, true, true]);
    raf.frames(Math.ceil((STAGE_FADE_IN.seconds * 1000) / 16) + 4);
    expect([depot.post.fade, depot.fade.active, depot.sim.state.tick > 10]).toEqual([0, false, true]);
    // A match started while a stage is asked for and not yet made: the match wins, and no stage is made under it.
    expect(h.session.restage("dust-yard")).toBe(true);
    h.menu!.start({ map: mapById("dust-yard"), mode: "tdm" });
    for (let i = 0; i < 600 && h.session.screen !== "playing"; i++) raf.frames(1);
    expect([h.session.screen, h.session.game.backdrop, h.games.length, h.menu!.staged.length]).toEqual(["playing", false, 3, 1]);
  });
});

describe("the menu asks for its stage", () => {
  test("a stage asked for and never made — the change given up on its way — is asked for again, each time the focus has rested as long", () => {
    // The real menu on the fake page, as main.ts makes it — its session's `restage` behind a hand that may withhold it.
    const d = (dom = installFakeDom("?manual&menu=1"));
    const { renderer } = fakeRenderer({ eager: true });
    pumpToIdle(renderer);
    const input = new Input(d.document.getElementById("view") as unknown as HTMLElement);
    const profile = new SettingsHost(new SettingsStore(null), { input, root: d.document.documentElement as unknown as PageRoot });
    profile.start();
    const shell = prepareShell(new URLSearchParams("menu=1&manual"), profile);
    const asked: string[] = [];
    let made = false;
    const menu: MenuPort = {
      backdrop: (stage) => shell.backdrop(stage),
      // (Taken — the scene goes dark for it — and, while `made` is off, never made: a server was asked in the dark.)
      open: (game, play, restage) => shell.open(game, play, (stage) => (asked.push(stage), made ? restage!(stage) : true)),
    };
    const fatal: string[] = [];
    const session: Session = (paged = new Session({
      renderer,
      input,
      audio: new AudioCore(),
      menu,
      first: {},
      curtain: new Curtain(d.document.body as unknown as HTMLElement, { progress: () => session.progress(), still: true }),
      manual: true,
      profile,
      onFatal: (message) => void fatal.push(message),
    }));
    session.boot();
    const menuDebug = DEBUG_EXT.shell!;
    const act = menuDebug.act as (action: string) => void;
    const state = (): { stage: string; focus: number } => (menuDebug.state as () => { stage: string; focus: number })();
    const frames = (n: number): void => {
      for (let i = 0; i < n; i++) session.game.advance(1 / 30);
    };
    const rest = Math.ceil(STAGE_REST * 30) + 2;
    const scenarios = menuGames().filter((g) => g.category === "scenario");
    const heist = scenarios.findIndex((g) => g.id === "heist");
    act("accept");
    act("right");
    for (let i = 0; i < scenarios.length && state().focus !== heist; i++) act("down");
    frames(rest);
    expect([asked, state().stage]).toEqual([["depot"], "dust-yard"]);
    frames(rest);
    expect([asked, state().stage]).toEqual([["depot", "depot"], "dust-yard"]);
    // Made at last, it is the scene behind Heist's entry — and is asked for no more.
    made = true;
    frames(rest);
    expect([asked.length, state().stage, session.game.sim.map.data.def.id, fatal]).toEqual([3, "depot", "depot", []]);
    frames(rest * 2);
    expect(asked.length).toBe(3);
  });
});
