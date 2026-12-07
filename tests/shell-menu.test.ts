/**
 * The main menu's model (ui/shell: gate.ts, games.ts, setup.ts, model.ts):
 * the gate, the list of games read from the mode registry, a match's setup
 * and the address it starts by, and the navigation between the levels. No
 * DOM: the view only prints a state.
 */
import { describe, expect, test } from "bun:test";
import { MENU_STAGE } from "../src/client/looks/backdrops";
import { MODE_HUDS, modeChoices, modeHudOf, type ModeHud } from "../src/client/looks/mode-huds";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { GAME_OPTIONS, optionsFromQuery } from "../src/client/url-options";
import { PRESET_WIND } from "../src/client/weather";
import { DEFAULT_MAP_ID, MAPS } from "../src/maps";
import { BOT_DIFFICULTIES, TEAMS } from "../src/sim/content";
import { rulesOf } from "../src/sim/match-rules";
import { modeById, modes } from "../src/sim/teams/modes";
import { parseAddonMeta } from "../src/client/addon-meta";
import { FEED_REST, FeedSwitch } from "../src/ui/shell/feed";
import { customGames, gameSources, goalFacts, mainPlay, menuGames, modeOf, tutorialGame, type GameSources } from "../src/ui/shell/games";
import { menuRequested } from "../src/ui/shell/gate";
import { hostSetup, defaultHost } from "../src/ui/shell/host";
import { blurbOf, CUSTOM_PAGE_SIZE, customPageInfo, focusOf, gameOf, hostTabOf, initialState, mainEntries, playTabOf, reduce, rowCount, rowsOf, sectionOf, shellData, visibleGames, visibleHosts, type ShellAction, type ShellData, type ShellEffect, type ShellState } from "../src/ui/shell/model";
import { prepareShell, userSettings } from "../src/ui/shell/open";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore, V1_KEY } from "../src/client/config/store";
import { localHour } from "../src/client/backdrop/clock";
import { backdropOptions } from "../src/client/backdrop/director";
import { hoursBetween } from "../src/sim/daylight";
import { adjustSetup, baselineOf, defaultSetup, mapsOf, matchUrl, setupChoices, setupPlan, setupRows, withoutSetup, type MatchSetup } from "../src/ui/shell/setup";
import { versionLine } from "../src/ui/shell/shell";
import { withTestDefs } from "./test-defs";
import { withTestMode } from "./test-kinds";

const params = (q: string): URLSearchParams => new URLSearchParams(q);

describe("the gate", () => {
  test("the menu is the first screen: a page opened without game options opens on it", () => {
    // No option at all, or only ones that look at the page: the menu.
    expect(["", "boot=1", "gldebug=1&glprobe=0", "fxc=0", "unknown=1"].map((q) => menuRequested(params(q)))).toEqual([true, true, true, true, true]);
    // An address that names a match — a mode, a map, bots, any other game option — opens that match, as ever …
    const named = ["map=dust-yard", "mode=tdm", "bots=2v3", "map=dust-yard&bots=2v3&mode=heist", "ai=0", "teams=raiders,taskforce", "ffa", "difficulty=hard", "solid=0", "noreload=1", "limit=10", "minutes=5", "time=21", "weather=rain", "record=1", "replay=match.json"];
    expect(named.filter((q) => menuRequested(params(q)))).toEqual([]);
    // … and so do the shot harness's pages and a tool's (the scenarios open `?manual&map=…`, `?live&map=…`).
    expect(["manual", "manual&map=dust-yard&glprobe=0", "live", "live&ai=1", "manual&testdefs"].map((q) => menuRequested(params(q)))).toEqual([false, false, false, false, false]);
    for (const option of GAME_OPTIONS) expect({ option, menu: menuRequested(params(option)) }).toEqual({ option, menu: false });
  });

  test("the address may say which itself: menu=1 is the menu whatever else it names, menu=0 the match", () => {
    expect(["menu=1", "menu", "menu=true", "map=dust-yard&menu=1", "manual&menu=1", "mode=tdm&bots=4v4&menu"].map((q) => menuRequested(params(q)))).toEqual([true, true, true, true, true, true]);
    expect(["menu=0", "menu=off", "menu=false", "boot=1&menu=0", "map=dust-yard&menu=0"].map((q) => menuRequested(params(q)))).toEqual([false, false, false, false, false]);
  });

  test("every page has the menu — the way back from a match its address opened —, with the backdrop's game to build: nobody playing", () => {
    for (const q of ["", "manual", "map=dust-yard&bots=2v3&mode=tdm", "menu=0", "menu=1", "menu=1&manual", "menu=1&map=dust-valley&bots=4v4&mode=dm", "time=6&mode=tdm", "menu=1&time=6"]) {
      const before = localHour(new Date());
      const options = prepareShell(params(q)).backdrop();
      // The menu's own stage, whatever else the address says: a match's options are for a match.
      expect(options).toMatchObject({ backdrop: true, bots: [], mode: "sandbox", settings: { weather: MENU_STAGE.weather, botsAi: false } });
      expect(options.map?.id).toBe(MENU_STAGE.map);
      // At the computer's hour — the stage's own on the shot harness's page; the address's on a page that opens on the menu.
      const hour = options.settings!.timeOfDay!;
      if (q === "menu=1&time=6") expect(hour).toBe(6);
      else if (params(q).has("manual")) expect(hour).toBe(MENU_STAGE.hour);
      else expect(Math.abs(hoursBetween(before, hour))).toBeLessThan(0.01);
    }
  });

  test("the player's own settings are the defaults under what the page remembers, and the backdrop's scene never becomes theirs", () => {
    // (As an older page saved them, by the settings' field names: read once and moved.)
    const kept: Record<string, string> = { [V1_KEY]: JSON.stringify({ volumeMaster: 0.25, weather: "snow", graphicsQuality: "low" }) };
    const store = { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v) };
    const user = userSettings(new SettingsHost(new SettingsStore(store)));
    expect([user.volumeMaster, user.weather, user.graphicsQuality, user.timeOfDay]).toEqual([0.25, "snow", "low", DEFAULT_SETTINGS.timeOfDay]);
    // The shot harness's page remembers nothing (no storage at all): the defaults.
    expect(userSettings(new SettingsHost(new SettingsStore(null)))).toEqual(DEFAULT_SETTINGS);
    // The game behind the menu takes the player's volumes and quality, and the stage's own hour and weather; the
    // player's settings are left as they were (what the settings page saves is theirs, not the scene's).
    const before = { ...user };
    const options = backdropOptions(MENU_STAGE, user);
    expect(options.settings).toMatchObject({ volumeMaster: 0.25, graphicsQuality: "low", weather: MENU_STAGE.weather, timeOfDay: MENU_STAGE.hour });
    expect(user).toEqual(before);
    expect(user.weather).toBe("snow");
  });

  test("the version line says where the page runs: the desktop app (its bridge is there: tests/desktop-page.test.ts), or the web", () => {
    expect([versionLine(true).endsWith("· Desktop"), versionLine(false).endsWith("· Web")]).toEqual([true, true]);
    expect(versionLine(true)).toMatch(/^Scrim dev · Dev · Content [0-9A-F]{8} · Desktop$/);
  });

  test("the menu's option changes nothing of a match's options: an address without it reads as before", () => {
    const plain = optionsFromQuery(params("map=dust-yard&bots=2v3&difficulty=hard&mode=tdm&limit=10"));
    expect(optionsFromQuery(params("map=dust-yard&bots=2v3&difficulty=hard&mode=tdm&limit=10&menu=0"))).toEqual(plain);
    expect(plain.backdrop).toBeUndefined();
    expect(optionsFromQuery(params("")).settings).toEqual({ botsAi: true });
  });
});

/** The game's own modes listed inside Play (`ModeHud.menu`, excluding main-menu-only entries like Tutorial), in registry order. */
const listed = (): string[] => modeChoices().map((m) => m.id).filter((id) => MODE_HUDS[id]!.menu !== undefined && !MODE_HUDS[id]!.menu!.mainMenu);

describe("the games", () => {
  test("the list is the mode registry's: every mode a page can play that says how the menu lists it, in its order, with its own title, blurb and backdrop", () => {
    const games = menuGames();
    expect(games.map((g) => g.id)).toEqual(listed());
    // Every mode a page can play is in the menu now (Heist joined once it had its level and its guards' brain): as a
    // game of its own, on the main menu (Tutorial), or as a form of one (Strike's practice is offered in Strike's setup,
    // not as a second card; so is Shardfall's demo in Shardfall's).
    const forms = games.flatMap((g) => (g.variants ?? []).map((f) => f.mode ?? g.id));
    const onMain = modeChoices().map((m) => m.id).filter((id) => MODE_HUDS[id]!.menu?.mainMenu);
    expect(onMain).toEqual(["tutorial"]);
    expect(modeChoices().map((m) => m.id).filter((id) => !listed().includes(id) && !forms.includes(id) && !onMain.includes(id))).toEqual([]);
    expect(forms.filter((id) => !listed().includes(id))).toEqual(["strike-practice", "shardfall-demo"]);
    for (const g of games) {
      const menu = MODE_HUDS[g.id]!.menu!;
      expect([g.title, g.blurb, g.backdrop]).toEqual([menu.title, menu.blurb, menu.backdrop]);
      expect(g.blurb.length).toBeGreaterThan(20);
      expect(g.blurb.length).toBeLessThan(110);
      // Read off the mode, not written here: its teams, its map, its bots.
      expect(g.teams.map((t) => t.id)).toEqual([...modeById(g.id).teams]);
      expect(g.map).toBe(modeHudOf(g.id).map ?? DEFAULT_MAP_ID);
      expect(g.bots).toHaveLength(g.teams.length);
    }
    const limit = (id: string): string => `First to ${modeById(id).options!.scoreLimit}`;
    expect(games.find((g) => g.id === "tdm")).toMatchObject({ title: "Team Deathmatch", category: "mode", facts: ["2 teams", limit("tdm"), "10 min", "Dust Yard"], teams: [{ name: "Raiders" }, { name: "Task Force" }], bots: [2, 3] });
    expect(games.find((g) => g.id === "dm")).toMatchObject({ category: "mode", facts: ["Free-for-all", limit("dm"), "10 min", "Dust Yard"], bots: [5] });
    expect(games.find((g) => g.id === "sandbox")).toMatchObject({ category: "mode", facts: ["2 teams", "Open-ended", "Dust Valley"], bots: [0, 1], map: DEFAULT_MAP_ID });
    // Heist: its own facts (it is not two sides playing to a score), its level, its roster, its night's hour.
    const heist = games.find((g) => g.id === "heist")!;
    expect(heist).toMatchObject({ title: "Heist", category: "scenario", backdrop: "depot-yard", facts: ["Stealth", "Takedowns", "Depot"], teams: [{ name: "Thieves" }, { name: "Guards" }], bots: [0, 9], map: "depot", hour: modeById("heist").env!.hour });
    // Only a mode with an hour of its own names one.
    expect(games.filter((g) => g.hour !== undefined).map((g) => g.id)).toEqual(["heist", "beacon", "nightfall", "deadwatch"]);
    // Tutorial is exposed separately via `tutorialGame()` for the Main Menu.
    expect(tutorialGame()).toMatchObject({ id: "tutorial", mark: "Start here", direct: true, map: "dust-yard", scriptedRoster: true });
  });

  describe("a new mode", () => {
    const mode = withTestMode({ ...modeById("tdm"), id: "test-shell-raid", name: "Raid", teams: ["raiders", "taskforce", "test-shell-third"], options: { timeLimit: 300 } });
    withTestDefs(TEAMS, { ...TEAMS.get("raiders"), id: "test-shell-third", name: "Thirds" });
    const hud: ModeHud = { id: mode.id, bots: [1, 2], menu: { title: "Raid", blurb: "A test's own game, listed because it says how.", backdrop: "yard-court" }, model: () => null };

    test("is listed as soon as its presentation data says how, after the game's own; one that does not say is not", () => {
      const src: GameSources = { ...gameSources(), huds: { ...MODE_HUDS, [mode.id]: hud, "test-shell-silent": { id: "test-shell-silent", bots: [], model: () => null }, "test-shell-unknown": { ...hud, id: "test-shell-unknown" } } };
      const games = menuGames(src);
      expect(games.map((g) => g.id)).toEqual([...listed(), mode.id]);
      expect(games.at(-1)).toMatchObject({ title: "Raid", facts: ["3 teams", "5 min", "Dust Valley"], bots: [1, 2, 0], teams: [{ name: "Raiders" }, { name: "Task Force" }, { name: "Thirds" }] });
      // The game's own list does not have it: it is in the registry only for this block.
      expect(menuGames().some((g) => g.id === mode.id)).toBe(false);
      expect(modes()[mode.id]).toBe(mode);
    });
  });

  test("what a mode plays to is read from its own knobs", () => {
    expect(goalFacts({ options: { scoreLimit: 25, timeLimit: 600 } })).toEqual(["First to 25", "10 min"]);
    expect(goalFacts({ options: { scoreLimit: 0, timeLimit: 90 } })).toEqual(["2 min"]);
    expect(goalFacts({})).toEqual(["Open-ended"]);
  });
});

const tdm = () => menuGames().find((g) => g.id === "tdm")!;
const sandbox = () => menuGames().find((g) => g.id === "sandbox")!;
const heist = () => menuGames().find((g) => g.id === "heist")!;

describe("a match's setup", () => {
  test("starts as the page would open the game by itself; its rows come from the registries", () => {
    const setup = defaultSetup(tdm());
    expect(setup).toEqual({ mode: "tdm", map: "dust-yard", bots: [2, 3], difficulty: "normal", hour: 18, weather: "clear" });
    const c = setupChoices();
    expect(c.maps.map((m) => m.id)).toEqual(MAPS.filter((m) => !m.id.startsWith("test-") && m.modes?.length !== 0).map((m) => m.id));
    // Sealed-cell maps need their server's script; an ordinary Play setup must not offer them alone.
    expect(c.maps.some((m) => m.id === "doghouse")).toBe(false);
    expect(c.maps.some((m) => m.id === "test-yard")).toBe(false);
    expect(c.difficulties.map((d) => d.id)).toEqual(BOT_DIFFICULTIES.all.map((d) => d.id));
    expect(c.weathers.map((w) => w.name)).toEqual(["Clear", "Windy", "Mist", "Rain", "Storm", "Snow", "Blizzard"]);
    expect(setupRows(setup, tdm()).map((r) => [r.field, r.label, r.note, r.value])).toEqual([
      ["map", "Map", "", "Dust Yard"],
      ["bots:0", "Raiders", "your side", "2 bots"],
      ["bots:1", "Task Force", "against you", "3 bots"],
      ["difficulty", "Difficulty", "", "Normal"],
      ["hour", "Time", "", "18:00 · Golden hour"],
      ["weather", "Weather", "", "Clear"],
      // The match rules it offers, closed (ui/shell/rules.ts).
      ["rules", "Rules", "", `${rulesOf("tdm").length} rules`],
    ]);
    // A free-for-all has one row of bots, plainly named.
    const dm = menuGames().find((g) => g.id === "dm")!;
    expect(setupRows(defaultSetup(dm), dm).filter((r) => r.field.startsWith("bots")).map((r) => [r.label, r.note, r.value])).toEqual([["Bots", "", "5 bots"]]);
    // The player's own remembered weather is where a setup starts.
    expect(defaultSetup(tdm(), baselineOf({ ...DEFAULT_SETTINGS, weather: "snow" })).weather).toBe("snow");
  });

  test("a row steps: lists go round, counts and the difficulty stop at their ends, the hour goes round the clock by half hours", () => {
    const s = defaultSetup(tdm());
    // Round the maps the game is played on: the yards, Dust Strike, Old Town, Night Harbor, Frostpeak and Harbor Strike — not the Depot, which is a heist's.
    expect(adjustSetup(s, "map", 1).map).toBe("dust-valley");
    expect(adjustSetup(adjustSetup(s, "map", 1), "map", 1).map).toBe("dust-strike");
    expect(adjustSetup(adjustSetup(adjustSetup(s, "map", 1), "map", 1), "map", 1).map).toBe("old-town");
    expect(adjustSetup(adjustSetup(adjustSetup(adjustSetup(s, "map", 1), "map", 1), "map", 1), "map", 1).map).toBe("harbor");
    expect(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(s, "map", 1), "map", 1), "map", 1), "map", 1), "map", 1).map).toBe("frostpeak");
    expect(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(s, "map", 1), "map", 1), "map", 1), "map", 1), "map", 1), "map", 1).map).toBe("harbor-strike");
    expect(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(adjustSetup(s, "map", 1), "map", 1), "map", 1), "map", 1), "map", 1), "map", 1), "map", 1).map).toBe("dust-yard");
    expect(adjustSetup(s, "map", -1).map).toBe("harbor-strike");
    expect(adjustSetup(s, "weather", -1).weather).toBe("blizzard");
    expect(adjustSetup(s, "difficulty", -1).difficulty).toBe("easy");
    const easy = adjustSetup(s, "difficulty", -1);
    expect(adjustSetup(easy, "difficulty", -1)).toBe(easy);
    expect(setupRows(easy, tdm()).find((r) => r.field === "difficulty")).toMatchObject({ less: false, more: true });
    expect(adjustSetup(s, "bots:1", 1).bots).toEqual([2, 4]);
    let none: MatchSetup = s;
    for (let i = 0; i < 5; i++) none = adjustSetup(none, "bots:0", -1);
    expect(none.bots).toEqual([0, 3]);
    expect(setupRows(none, tdm()).find((r) => r.field === "bots:0")).toMatchObject({ value: "No bots", less: false, more: true });
    // A side takes bots up to the most a match takes in all (one player and 63 bots: sim/recipe.ts MAX_BOTS).
    let full: MatchSetup = s;
    for (let i = 0; i < 80; i++) full = adjustSetup(full, "bots:1", 1);
    expect(full.bots).toEqual([2, setupChoices().maxTotal! - 2]);
    expect(adjustSetup(full, "bots:1", 1)).toBe(full);
    expect(adjustSetup(full, "bots:0", 1)).toBe(full);
    expect(setupRows(full, tdm()).filter((r) => r.field.startsWith("bots:")).map((r) => [r.less, r.more])).toEqual([[true, false], [true, false]]);
    expect(adjustSetup(full, "bots:1", -1).bots).toEqual([2, setupChoices().maxTotal! - 3]);
    // A free-for-all's one side: all 63.
    let crowd = defaultSetup(menuGames().find((g) => g.id === "dm")!);
    for (let i = 0; i < 80; i++) crowd = adjustSetup(crowd, "bots:0", 1);
    expect(crowd.bots).toEqual([63]);
    expect(adjustSetup(s, "bots:7", 1)).toBe(s);
    expect(adjustSetup(s, "hour", 1).hour).toBe(18.5);
    expect(adjustSetup({ ...s, hour: 23.5 }, "hour", 1).hour).toBe(0);
    expect(adjustSetup({ ...s, hour: 0 }, "hour", -1).hour).toBe(23.5);
    // Nothing is changed in place.
    expect(s).toEqual(defaultSetup(tdm()));
  });

  test("a game is offered the maps that suit it: the yards for a fight, the Depot for a heist — one map alone has nothing to step to", () => {
    const c = setupChoices();
    expect(mapsOf(c, "tdm").map((m) => m.id)).toEqual(["dust-yard", "dust-valley", "dust-strike", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(mapsOf(c, "dm").map((m) => m.id)).toEqual(["dust-yard", "dust-valley", "dust-strike", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(mapsOf(c, "sandbox").map((m) => m.id)).toEqual(["dust-yard", "dust-valley", "old-town", "harbor", "frostpeak", "harbor-strike"]);
    expect(mapsOf(c, "heist").map((m) => m.id)).toEqual(["depot"]);
    // Every game the menu lists opens on a map it is offered, and no map is left without a game.
    for (const g of menuGames()) expect({ game: g.id, own: mapsOf(c, g.id).some((m) => m.id === g.map) }).toEqual({ game: g.id, own: true });
    for (const m of c.maps) expect({ map: m.id, played: menuGames().some((g) => mapsOf(c, g.id).includes(m)) }).toEqual({ map: m.id, played: true });
    expect(setupRows(defaultSetup(tdm()), tdm()).find((r) => r.field === "map")).toMatchObject({ value: "Dust Yard", less: true, more: true });
    const job = defaultSetup(heist());
    expect(setupRows(job, heist()).find((r) => r.field === "map")).toMatchObject({ value: "Depot", less: false, more: false });
    expect([adjustSetup(job, "map", 1), adjustSetup(job, "map", -1)]).toEqual([job, job]);
    // Choices that name no modes (a test's own lists) are every game's.
    const plain = { ...c, maps: [{ id: "a", name: "A" }, { id: "b", name: "B" }] };
    expect(mapsOf(plain, "heist").map((m) => m.id)).toEqual(["a", "b"]);
    expect(adjustSetup({ ...job, map: "a" }, "map", 1, plain).map).toBe("b");
  });

  test("a game with an hour of its own starts its setup there: a heist's row reads night, and only moving it says another hour", () => {
    const job = defaultSetup(heist());
    const night = modeById("heist").env!.hour!;
    expect(job).toEqual({ mode: "heist", map: "depot", bots: [0, 9], difficulty: "normal", hour: night, weather: "clear" });
    expect(setupRows(job, heist()).map((r) => [r.field, r.label, r.note, r.value])).toEqual([
      ["map", "Map", "", "Depot"],
      ["bots:0", "Thieves", "your side", "No bots"],
      ["bots:1", "Guards", "against you", "9 bots"],
      ["difficulty", "Difficulty", "", "Normal"],
      ["hour", "Time", "", "01:00 · Night"],
      ["weather", "Weather", "", "Clear"],
      ["rules", "Rules", "", `${rulesOf("heist").length} rules`],
    ]);
    // As the page opens it by itself: the mode alone, in the address and in the plan — its night is the mode's own.
    expect(matchUrl("http://localhost:4433/?menu=1", job, heist())).toBe("http://localhost:4433/?mode=heist");
    expect(setupPlan(job, heist())).toEqual({ mode: "heist", settings: {} });
    // Moved, the hour is the player's — the page's own hour included.
    expect(matchUrl("http://localhost:4433/?menu=1", { ...job, hour: 18 }, heist())).toBe("http://localhost:4433/?mode=heist&time=18");
    expect(setupPlan({ ...job, hour: 18 }, heist()).settings).toEqual({ timeOfDay: 18 });
    // The other games start at the page's own hour, as ever.
    expect(defaultSetup(tdm()).hour).toBe(baselineOf().hour);
  });

  test("the address that starts it: always the mode, and only what differs from what the page opens by itself", () => {
    const here = "http://localhost:4433/?menu=1";
    expect(matchUrl(here, defaultSetup(tdm()), tdm())).toBe("http://localhost:4433/?mode=tdm");
    expect(matchUrl(here, defaultSetup(sandbox()), sandbox())).toBe("http://localhost:4433/?mode=sandbox");
    const custom: MatchSetup = { mode: "tdm", map: "dust-valley", bots: [4, 6], difficulty: "expert", hour: 21.5, weather: "storm" };
    expect(matchUrl(here, custom, tdm())).toBe("http://localhost:4433/?mode=tdm&map=dust-valley&bots=4v6&difficulty=expert&time=21.5&weather=storm");
    // The page's other options stay; a match's left over from before go.
    expect(matchUrl("app://scrim/?live&menu=1&map=test-yard&bots=1v1&teams=a,b&ffa&limit=3&minutes=2&boot=1", defaultSetup(tdm()), tdm())).toBe("app://scrim/?live=&boot=1&mode=tdm");
    // The remembered weather is the page's own: only another one is written.
    const snowy = baselineOf({ ...DEFAULT_SETTINGS, weather: "snow" });
    expect(matchUrl(here, defaultSetup(tdm(), snowy), tdm(), snowy)).toBe("http://localhost:4433/?mode=tdm");
    expect(matchUrl(here, { ...defaultSetup(tdm(), snowy), weather: "clear" }, tdm(), snowy)).toBe("http://localhost:4433/?mode=tdm&weather=clear");
  });

  test("Start makes the match in the page: the plan it hands the session is the very match its address would open", () => {
    const dm = menuGames().find((g) => g.id === "dm")!;
    const snowy = baselineOf({ ...DEFAULT_SETTINGS, weather: "snow" });
    const cases: readonly { page: string; setup: MatchSetup; game: typeof dm; base?: ReturnType<typeof baselineOf> }[] = [
      { page: "menu=1", setup: defaultSetup(tdm()), game: tdm() },
      { page: "menu=1", setup: defaultSetup(sandbox()), game: sandbox() },
      { page: "menu=1", setup: { mode: "tdm", map: "dust-valley", bots: [4, 6], difficulty: "expert", hour: 21.5, weather: "storm" }, game: tdm() },
      { page: "menu=1", setup: { ...defaultSetup(dm), bots: [8], hour: 0 }, game: dm },
      // The page's own options stay a match's; a match's left over in the address do not.
      { page: "menu=1&manual&ai=1&solid=0&noreload=1&map=test-yard&bots=1v1&teams=a,b&ffa&limit=3&minutes=2", setup: { ...defaultSetup(tdm()), weather: "mist" }, game: tdm() },
      { page: "live&menu=1&manual", setup: defaultSetup(sandbox()), game: sandbox() },
      // The remembered weather is the page's own: only another one is the plan's.
      { page: "menu=1", setup: defaultSetup(tdm(), snowy), game: tdm(), base: snowy },
      { page: "menu=1", setup: { ...defaultSetup(tdm(), snowy), weather: "clear" }, game: tdm(), base: snowy },
    ];
    for (const c of cases) {
      const base = c.base ?? baselineOf();
      const page = optionsFromQuery(withoutSetup(params(c.page)));
      const plan = setupPlan(c.setup, c.game, base, page);
      const byAddress = optionsFromQuery(new URL(matchUrl(`http://x/?${c.page}`, c.setup, c.game, base)).searchParams);
      expect({ page: c.page, plan }).toEqual({ page: c.page, plan: byAddress });
      // Never the menu's own game: a plan is a match to play.
      expect([plan.mode, (plan as { backdrop?: boolean }).backdrop]).toEqual([c.setup.mode, undefined]);
    }
    // What the page's address keeps for a match: everything that is not a setup's to say.
    expect(withoutSetup(params("menu=1&mode=dm&map=x&bots=1v1&teams=a&ffa&limit=1&minutes=2&difficulty=hard&time=3&weather=rain&ai=0&solid=0&boot=1")).toString()).toBe("ai=0&solid=0&boot=1");
    // A mode with an hour of its own keeps it unless the player moved the row (a heist is at night) — also an entry
    // that does not say so (a test's): the page's own hour is then where its setup starts.
    const job = { ...tdm(), id: "heist", map: "heist-test", bots: [0, 2] };
    const plain = setupPlan(defaultSetup(job), job);
    expect([plain.mode, plain.settings, plain.map, plain.bots]).toEqual(["heist", {}, undefined, undefined]);
    expect(setupPlan({ ...defaultSetup(job), hour: 12 }, job).settings).toEqual({ timeOfDay: 12 });
    // Nothing of the setup is changed in place, and the plan's roster is its own list.
    const setup = defaultSetup(tdm());
    const made = setupPlan({ ...setup, bots: [3, 3.9, 99] as number[] }, tdm());
    expect([made.bots, setup.bots]).toEqual([[3, 3, 57], [2, 3]]);
  });

  test("the page opens what the address says: the mode, the map, the bots, the difficulty, the hour and the weather with its wind", () => {
    const custom: MatchSetup = { mode: "tdm", map: "dust-valley", bots: [4, 6], difficulty: "expert", hour: 21.5, weather: "storm" };
    const o = optionsFromQuery(new URL(matchUrl("http://localhost/?menu=1", custom, tdm())).searchParams);
    expect(o.mode).toBe("tdm");
    expect(o.map?.id).toBe("dust-valley");
    expect(o.bots).toEqual([4, 6]);
    expect(o.settings).toEqual({ botsAi: true, botDifficulty: "expert", timeOfDay: 21.5, weather: "storm", windStrength: PRESET_WIND.storm });
    expect(optionsFromQuery(params("mode=sandbox")).mode).toBe("sandbox");
    // Bad values are ignored, as every option's are.
    expect(optionsFromQuery(params("time=25&weather=sunny")).settings).toEqual({ botsAi: true });
    expect(optionsFromQuery(params("time=&weather=")).settings).toEqual({ botsAi: true });
    expect(optionsFromQuery(params("time=0&weather=MIST")).settings).toEqual({ botsAi: true, timeOfDay: 0, weather: "mist", windStrength: PRESET_WIND.mist });
  });
});

describe("the menu's navigation", () => {
  const data: ShellData = shellData(true);
  const nav = (action: "up" | "down" | "left" | "right" | "prev" | "next" | "accept" | "back"): ShellAction => ({ type: "nav", action });
  /** Run actions in turn; the last state and every effect. */
  function run(state: ShellState, actions: readonly ShellAction[], d: ShellData = data): { state: ShellState; effects: ShellEffect[] } {
    const effects: ShellEffect[] = [];
    for (const a of actions) {
      const step = reduce(state, a, d);
      state = step.state;
      effects.push(...step.effects);
    }
    return { state, effects };
  }
  const sounds = (effects: readonly ShellEffect[]): string[] => effects.flatMap((e) => (e.type === "sound" ? [e.sound] : []));

  test("the main list: Play, Tutorial, Join a server, Settings, and Quit only inside the desktop app", () => {
    expect(mainEntries(true).map((e) => e.label)).toEqual(["Play", "Tutorial", "Join a server", "Settings", "Quit"]);
    expect(mainEntries(false).map((e) => e.label)).toEqual(["Play", "Tutorial", "Join a server", "Settings"]);
    expect(rowCount(initialState(), shellData(false))).toBe(4);
    expect(rowCount(initialState(), data)).toBe(5);
    expect(sectionOf(initialState(), data)).toEqual({ mark: "00", title: "Main", trail: [] });
    expect(blurbOf(initialState(), data)).toBe(data.main[0]!.blurb);
  });

  test("up and down move the focus round the list with a tick; left and right do nothing there", () => {
    const s0 = initialState();
    const down = run(s0, [nav("down")]);
    expect(focusOf(down.state)).toBe(1);
    expect(sounds(down.effects)).toEqual(["move"]);
    expect(focusOf(run(s0, [nav("up")]).state)).toBe(4);
    expect(focusOf(run(s0, [nav("down"), nav("down"), nav("down"), nav("down"), nav("down")]).state)).toBe(0);
    expect(run(s0, [nav("left"), nav("right"), nav("back")])).toEqual({ state: s0, effects: [] });
    expect(s0).toEqual(initialState());
  });

  test("Settings and Quit are effects for the shell to carry out", () => {
    const settingsIdx = data.main.findIndex((e) => e.id === "settings");
    expect(run(initialState(), [...Array.from({ length: settingsIdx }, () => nav("down")), nav("accept")]).effects.slice(settingsIdx)).toEqual([{ type: "sound", sound: "confirm" }, { type: "settings" }]);
    expect(run(initialState(), [nav("up"), nav("accept")]).effects.slice(1)).toEqual([{ type: "sound", sound: "confirm" }, { type: "quit" }]);
  });

  test("Replays is listed where the page keeps the player's replays — after the ways into a match, before Settings — and opening it is the shell's to carry out", () => {
    expect(mainEntries(true, false, true).map((e) => e.label)).toEqual(["Play", "Tutorial", "Join a server", "Replays", "Settings", "Quit"]);
    expect(mainEntries(true, true, true).map((e) => e.label)).toEqual(["Play", "Tutorial", "Join a server", "Host a game", "Replays", "Settings", "Quit"]);
    expect(mainEntries(false, false, true).map((e) => e.id)).toEqual(["play", "tutorial", "join", "replays", "settings"]);
    // (A page that keeps none has no such entry, and the list is what it was.)
    expect(mainEntries(true).some((e) => e.id === "replays")).toBe(false);
    const kept = shellData(true, undefined, undefined, false, true);
    const replaysIdx = kept.main.findIndex((e) => e.id === "replays");
    expect([kept.main.map((e) => e.id), kept.main[replaysIdx]!.blurb]).toEqual([["play", "tutorial", "join", "replays", "settings", "quit"], "Watch a match again: every one you play is kept."]);
    const opened = run(initialState(), [...Array.from({ length: replaysIdx }, () => nav("down")), nav("accept")], kept);
    expect([opened.effects.slice(replaysIdx), opened.state.level]).toEqual([[{ type: "sound", sound: "confirm" }, { type: "replays" }], "main"]);
  });

  test("Play → the games (Modes tab) → a game's setup with Start in focus → Start; back goes the way it came and keeps each level's focus", () => {
    const games = run(initialState(), [nav("accept")]);
    expect(games.state.level).toBe("games");
    expect(playTabOf(games.state)).toBe("mode");
    expect(sounds(games.effects)).toEqual(["confirm"]);
    expect(sectionOf(games.state, data)).toEqual({ mark: "01", title: "Play", trail: ["Main"] });
    const modeList = visibleGames(games.state, data);
    expect(rowCount(games.state, data)).toBe(modeList.length);
    const at = modeList.findIndex((g) => g.id === "tdm");
    const picked = run(games.state, [...Array.from({ length: at }, () => nav("down")), nav("accept")]);
    expect(picked.state.level).toBe("setup");
    expect(picked.state.setup).toEqual(defaultSetup(tdm()));
    expect(gameOf(picked.state, data)?.id).toBe("tdm");
    expect(sectionOf(picked.state, data)).toEqual({ mark: "02", title: "Team Deathmatch", trail: ["Main", "Play"] });
    const rows = rowsOf(picked.state, data);
    expect(rowCount(picked.state, data)).toBe(rows.length + 1);
    // Start has the focus: Enter again plays.
    expect(focusOf(picked.state)).toBe(rows.length);
    const started = run(picked.state, [nav("accept")]);
    expect(started.effects).toEqual([{ type: "sound", sound: "start" }, { type: "start", setup: defaultSetup(tdm()), game: tdm() }]);
    // Back, twice: the games with Team Deathmatch still in focus, then the main list with Play.
    const back = run(picked.state, [nav("back")]);
    expect([back.state.level, focusOf(back.state), sounds(back.effects)]).toEqual(["games", at, ["back"]]);
    const home = run(back.state, [nav("back")]);
    expect([home.state.level, focusOf(home.state)]).toEqual(["main", 0]);
    expect(run(home.state, [nav("back")]).effects).toEqual([]);
  });

  test("the Tutorial lives on the Main Menu and starts at once: it has nothing to set up", () => {
    const game = data.tutorial!;
    expect([game.mark, game.direct, game.map, game.scriptedRoster]).toEqual(["Start here", true, "dust-yard", true]);
    expect(data.games.some((g) => g.id === "tutorial")).toBe(false);
    const at = data.main.findIndex((e) => e.id === "tutorial");
    const started = run(initialState(), [...Array.from({ length: at }, () => nav("down")), nav("accept")]);
    expect(started.state.level).toBe("main");
    expect(started.effects.slice(-2)).toEqual([{ type: "sound", sound: "start" }, { type: "start", setup: defaultSetup(game), game }]);
  });

  test("in a setup, left and right step the row in focus; Enter steps it on; at an end there is a knock, not a change", () => {
    const modeList = visibleGames(initialState(), data);
    const at = modeList.findIndex((g) => g.id === "tdm");
    const setup = run(initialState(), [nav("accept"), ...Array.from({ length: at }, () => nav("down")), nav("accept")]).state;
    const rows = rowsOf(setup, data);
    const row = (field: string): number => rows.findIndex((r) => r.field === field);
    // Up from Start: the Rules (closed), then the weather; round the top: Start again.
    const weather = run(setup, [nav("up"), nav("up")]);
    expect(focusOf(weather.state)).toBe(row("weather"));
    const rain = run(weather.state, [nav("right"), nav("right"), nav("right")]);
    expect(rain.state.setup?.weather).toBe("rain");
    expect(sounds(rain.effects)).toEqual(["adjust", "adjust", "adjust"]);
    expect(run(rain.state, [nav("accept")]).state.setup?.weather).toBe("storm");
    const easy = run(setup, [{ type: "point", row: row("difficulty") }, nav("left"), nav("left")]);
    expect(easy.state.setup?.difficulty).toBe("easy");
    expect(sounds(easy.effects)).toEqual(["move", "adjust", "deny"]);
    // Left and right on Start change nothing.
    expect(run(setup, [nav("left"), nav("right")])).toEqual({ state: setup, effects: [] });
    // Leaving and coming back to the same game keeps what was set; another game starts from its own.
    const again = run(rain.state, [nav("back"), nav("accept")]);
    expect(again.state.setup?.weather).toBe("rain");
    expect(focusOf(again.state)).toBe(row("weather"));
    const other = run(rain.state, [nav("back"), nav("up"), nav("accept")]);
    expect(other.state.setup).toEqual(defaultSetup(modeList[(at - 1 + modeList.length) % modeList.length]!));
  });

  test("the pointer: a row under it takes the focus, a click acts on it, a click on a row's arrow steps it", () => {
    const s0 = initialState();
    const pointed = run(s0, [{ type: "point", row: 1 }]);
    expect([focusOf(pointed.state), sounds(pointed.effects)]).toEqual([1, ["move"]]);
    // The row already in focus, or one that is not there: nothing.
    expect(run(pointed.state, [{ type: "point", row: 1 }, { type: "point", row: 9 }, { type: "point", row: -1 }, { type: "press", row: 9 }]).effects).toEqual([]);
    const games = run(s0, [{ type: "press", row: 0 }]);
    expect(games.state.level).toBe("games");
    const modeList = visibleGames(games.state, data);
    const setup = run(games.state, [{ type: "press", row: modeList.findIndex((g) => g.id === "tdm") }]).state;
    const map = rowsOf(setup, data).findIndex((r) => r.field === "map");
    const stepped = run(setup, [{ type: "step", row: map, dir: 1 }]);
    expect([focusOf(stepped.state), stepped.state.setup?.map, sounds(stepped.effects)]).toEqual([map, "dust-valley", ["adjust"]]);
    expect(run(stepped.state, [{ type: "step", row: map, dir: -1 }]).state.setup?.map).toBe("dust-yard");
    const start = run(setup, [{ type: "press", row: rowsOf(setup, data).length }]);
    expect(start.effects.at(-1)).toMatchObject({ type: "start" });
  });

  test("with no game to play, Play knocks", () => {
    const empty: ShellData = { ...data, games: [] };
    expect(run(initialState(), [nav("accept")], empty)).toEqual({ state: initialState(), effects: [{ type: "sound", sound: "deny" }] });
  });
});

describe("the feed's camera", () => {
  test("a level entered cuts at once; running down the games waits for the focus to rest, and only the last one is cut to", () => {
    const feed = new FeedSwitch("court");
    // Into the games: the first game's camera, now.
    expect(feed.want("square", "court", true)).toBe("square");
    // Down the list, quickly: nothing yet.
    expect(feed.want("east", "square", false)).toBeNull();
    expect(feed.tick(FEED_REST / 2, "square")).toBeNull();
    expect(feed.want("arcade", "square", false)).toBeNull();
    expect(feed.tick(FEED_REST / 2, "square")).toBeNull();
    // Rested: the cut, once.
    expect(feed.tick(FEED_REST / 2 + 0.01, "square")).toBe("arcade");
    expect(feed.tick(1, "arcade")).toBeNull();
  });

  test("back on the camera already shown, nothing waits; into a level whose camera still waited, the cut is at once", () => {
    const feed = new FeedSwitch("court");
    expect(feed.want("east", "court", false)).toBeNull();
    expect(feed.want("court", "court", false)).toBeNull();
    expect(feed.tick(1, "court")).toBeNull();
    // The focus moved to a game and Enter came before it had rested: its setup shows its camera at once.
    expect(feed.want("east", "court", false)).toBeNull();
    expect(feed.want("east", "court", true)).toBe("east");
    expect(feed.tick(1, "east")).toBeNull();
    // A frame slower than the rest still cuts, once.
    expect(feed.want("arcade", "east", false)).toBeNull();
    expect(feed.tick(0.25, "east")).toBeNull();
    expect(feed.tick(0.25, "east")).toBe("arcade");
  });
});

describe("Main vs Dev (core/dev-gate.ts) and the 3-tab Play / Host structure", () => {
  test("Main hides devOnly experimental modes (Base War, Shardfall) while keeping all Modes, polished Scenarios, and multiplayer", () => {
    const main = menuGames(gameSources(), false);
    const dev = menuGames(gameSources(), true);
    expect(main.filter((g) => g.category === "mode").map((g) => g.id)).toEqual(["sandbox", "tdm", "dm", "elimination", "strike", "ctf", "battle-royale"]);
    expect(main.filter((g) => g.category === "scenario").map((g) => g.id)).toEqual(["heist", "beacon", "nightfall", "deadwatch", "wildcard"]);
    expect(dev.filter((g) => g.category === "scenario").map((g) => g.id)).toEqual(["heist", "beacon", "nightfall", "deadwatch", "wildcard", "shardfall", "basewar"]);
    const play = mainPlay();
    expect(play.modes.has("tdm")).toBe(true);
    expect(play.modes.has("deadwatch")).toBe(true);
    expect(play.modes.has("basewar")).toBe(false);
    expect(play.modes.has("shardfall")).toBe(false);
    expect(play.modes.has("shardfall-demo")).toBe(false);
    expect(mainEntries(true, true, true).map((e) => e.id)).toEqual(["play", "tutorial", "join", "host", "replays", "settings", "quit"]);
  });

  test("versionLine marks Dev builds and stays clean on Main releases", () => {
    const build = { version: "0.1.0", commit: "4a1f0aa", built: "2026-10-24T11:14:00Z" };
    expect(versionLine(true, build, false)).toBe("Scrim 0.1.0 (4a1f0aa, 2026-10-24) · Desktop");
    expect(versionLine(false, build, false)).toBe("Scrim 0.1.0 (4a1f0aa, 2026-10-24) · Web");
    expect(versionLine(true, build, true)).toBe("Scrim 0.1.0 (4a1f0aa, 2026-10-24) · Dev · Desktop");
  });

  test("Play and Host switch between Modes, Scenarios, and Custom tabs with clicks, Left/Right, and Q/E", () => {
    const data = shellData(true, undefined, undefined, true, false, ["my-mode.ts"], [{ file: "my-mode.ts", title: "My Mode", blurb: "Custom test script.", mode: "tdm", map: "old-town" }], true);
    const games = reduce(initialState(), { type: "nav", action: "accept" }, data).state;
    expect(playTabOf(games)).toBe("mode");
    expect(visibleGames(games, data).map((g) => g.id)).toEqual(["sandbox", "tdm", "dm", "elimination", "strike", "ctf", "battle-royale"]);
    // Right / E switches to Scenarios, then Custom (which triggers refreshAddons).
    const scen = reduce(games, { type: "nav", action: "right" }, data);
    expect(playTabOf(scen.state)).toBe("scenario");
    expect(visibleGames(scen.state, data).map((g) => g.id)).toContain("deadwatch");
    const custom = reduce(scen.state, { type: "nav", action: "next" }, data);
    expect(playTabOf(custom.state)).toBe("custom");
    expect(custom.effects).toContainEqual({ type: "refreshAddons" });
    expect(visibleGames(custom.state, data).map((g) => g.id)).toEqual([
      "custom:my-mode.ts",
      "custom:gun-game.ts",
      "custom:one-in-the-chamber.ts",
      "custom:knife-arena.ts",
      "custom:zombie-infection.ts",
      "custom:vip-escort.ts",
      "custom:low-gravity.ts",
    ]);
    // Open addons folder effect.
    const opened = reduce(custom.state, { type: "openAddons" }, data);
    expect(opened.effects).toContainEqual({ type: "openAddons" });
    // Host a game uses the same 3 tabs filtered to linkable games.
    const hostIdx = data.main.findIndex((e) => e.id === "host");
    let st = initialState();
    for (let i = 0; i < hostIdx; i++) st = reduce(st, { type: "nav", action: "down" }, data).state;
    const hosts = reduce(st, { type: "nav", action: "accept" }, data).state;
    expect(hosts.level).toBe("hosts");
    expect(hostTabOf(hosts)).toBe("mode");
    const hostCustom = reduce(hosts, { type: "tab", tab: "custom" }, data);
    expect(hostTabOf(hostCustom.state)).toBe("custom");
    expect(hostCustom.effects).toContainEqual({ type: "refreshAddons" });
    expect(visibleHosts(hostCustom.state, data).map((g) => g.id)).toContain("custom:gun-game.ts");
  });

  test("Custom tab paginates 10 games per page and filters live by search query in both Play and Host", () => {
    const addons = Array.from({ length: 14 }, (_, i) => ({
      file: `pack-${i + 1}`,
      title: i === 11 ? "PRISM Visual Showcase" : `Custom Pack ${i + 1}`,
      blurb: i === 11 ? "Neon shaders and Surface HUD." : `Addon pack number ${i + 1}.`,
      mode: "tdm",
      map: "dust-yard",
      isPackage: true,
    }));
    const data = shellData(true, undefined, undefined, true, false, addons.map((a) => a.file), addons, true);
    const games = reduce(initialState(), { type: "nav", action: "accept" }, data).state;
    const custom = reduce(games, { type: "tab", tab: "custom" }, data).state;

    // 14 packages + 6 shipped starter examples = 20 total -> 2 pages of 10.
    expect(CUSTOM_PAGE_SIZE).toBe(10);
    const p0 = customPageInfo(custom, data, "games");
    expect(p0.total).toBe(20);
    expect(p0.pageCount).toBe(2);
    expect(p0.page).toBe(0);
    expect(p0.items.length).toBe(10);
    expect(p0.startIndex).toBe(0);

    // Stepping backward on page 0 is denied; stepping forward goes to page 1 (items 11..20).
    expect(reduce(custom, { type: "page", dir: -1 }, data).effects).toContainEqual({ type: "sound", sound: "deny" });
    const next = reduce(custom, { type: "page", dir: 1 }, data);
    expect(next.effects).toContainEqual({ type: "sound", sound: "move" });
    const p1 = customPageInfo(next.state, data, "games");
    expect(p1.page).toBe(1);
    expect(p1.startIndex).toBe(10);
    expect(p1.items.length).toBe(10);
    expect(p1.items.map((g) => g.title)).toContain("PRISM Visual Showcase");

    // Searching resets back to page 0 and matches title/blurb/mark case-insensitively.
    const searched = reduce(next.state, { type: "search", text: "prism" }, data).state;
    const ps = customPageInfo(searched, data, "games");
    expect(ps.page).toBe(0);
    expect(ps.pageCount).toBe(1);
    expect(ps.items.map((g) => g.title)).toEqual(["PRISM Visual Showcase"]);

    // No-match search shows a clear empty-state blurb.
    const none = reduce(searched, { type: "search", text: "nonexistent-xyz" }, data).state;
    expect(visibleGames(none, data)).toEqual([]);
    expect(blurbOf(none, data)).toContain('No custom games match "nonexistent-xyz"');

    // Host → Custom shares the same search & pagination behavior.
    const hostIdx = data.main.findIndex((e) => e.id === "host");
    let st = initialState();
    for (let i = 0; i < hostIdx; i++) st = reduce(st, { type: "nav", action: "down" }, data).state;
    const hosts = reduce(st, { type: "nav", action: "accept" }, data).state;
    const hCustom = reduce(hosts, { type: "tab", tab: "custom" }, data).state;
    expect(customPageInfo(hCustom, data, "hosts").items.length).toBe(10);
    const hSearch = reduce(hCustom, { type: "search", text: "knife arena" }, data).state;
    expect(visibleHosts(hSearch, data).map((g) => g.title)).toEqual(["Knife Arena"]);
  });

  test("parseAddonMeta reads optional header tags and customGames wires starter & user scripts into Play and Host plans", () => {
    const parsed = parseAddonMeta("zombie-tag.ts", [
      "/**",
      " * @title Zombie Tag",
      " * @blurb Infected players spread the plague on every elimination.",
      " * @mode tdm",
      " * @map old-town",
      " */",
      "export default {};",
    ].join("\n"));
    expect(parsed).toEqual({
      file: "zombie-tag.ts",
      title: "Zombie Tag",
      blurb: "Infected players spread the plague on every elimination.",
      mode: "tdm",
      map: "old-town",
    });
    const fallback = parseAddonMeta("low_gravity_arena.ts", "export default {};");
    expect(fallback).toMatchObject({ file: "low_gravity_arena.ts", title: "Low Gravity Arena", mode: "dm" });
    // User addon with same filename overrides the shipped starter example rather than duplicating it.
    const list = customGames([{ file: "gun-game.ts", title: "My Gun Game", blurb: "Edited locally.", mode: "dm", map: "dust-yard" }]);
    expect(list.map((g) => [g.id, g.title, g.mark])).toEqual([
      ["custom:gun-game.ts", "My Gun Game", "Addon"],
      ["custom:one-in-the-chamber.ts", "One in the Chamber", "Example"],
      ["custom:knife-arena.ts", "Knife Arena", "Example"],
      ["custom:zombie-infection.ts", "Infection", "Example"],
      ["custom:vip-escort.ts", "VIP Escort", "Example"],
      ["custom:low-gravity.ts", "Hyper Arena", "Example"],
    ]);
    const gg = list[0]!;
    expect(modeOf(gg)).toBe("dm");
    const soloSetup = defaultSetup(gg);
    expect(soloSetup).toMatchObject({ mode: "custom:gun-game.ts", map: "dust-yard", scripts: ["gun-game.ts"] });
    const soloPlan = setupPlan(soloSetup, gg);
    expect(soloPlan).toMatchObject({ mode: "dm", scripts: ["gun-game.ts"] });
    const hosted = hostSetup(defaultHost(gg), "Player", gg);
    expect(hosted.setup).toMatchObject({ mode: "dm", map: "dust-yard", scripts: ["gun-game.ts"] });
  });
});
