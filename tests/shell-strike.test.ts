/**
 * Strike in the main menu (ui/shell: games.ts, setup.ts, model.ts over client/looks/mode-huds.ts): one game in the
 * list, with the forms its setup offers — the match, the short match, practice — as its first row; what each form
 * starts (the address and the plan, which agree), and that practice — a mode of its own, with the sandbox's tools —
 * is a form of Strike and not a second game.
 */
import { describe, expect, test } from "bun:test";
import { rulesOf } from "../src/sim/match-rules";
import { backdropById, stageOf } from "../src/client/looks/backdrops";
import { MODE_HUDS, type ModeHud } from "../src/client/looks/mode-huds";
import { optionsFromQuery } from "../src/client/url-options";
import { STRIKE_OPTIONS, STRIKE_PRACTICE_OPTIONS, STRIKE_SHORT } from "../src/sim/content/strike";
import { Sim } from "../src/sim/sim";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { modeHasTools } from "../src/sim/teams/modes";
import { gameSources, menuGames, type GameEntry } from "../src/ui/shell/games";
import { focusOf, initialState, reduce, rowsOf, shellData, type ShellAction, type ShellState } from "../src/ui/shell/model";
import { adjustSetup, defaultSetup, mapsOf, matchUrl, setupChoices, setupPlan, setupRows, variantOf, withoutSetup, type MatchSetup } from "../src/ui/shell/setup";
import { STRIKE_YARD } from "./strike-fixtures";

const game = (): GameEntry => menuGames().find((g) => g.id === STRIKE_MODE)!;
const HERE = "http://localhost:4433/?menu=1";

describe("Strike in the list of games", () => {
  test("one game: its title, its words, its camera, its sides — and practice a form of it, not a game of its own", () => {
    const g = game();
    expect(g).toMatchObject({ id: "strike", title: "Strike", backdrop: "yard-east", facts: ["5 v 5", "First to 13", "Rounds · money", "Dust Strike"], map: "dust-strike", bots: [4, 5], link: true });
    expect(g.teams.map((t) => t.name)).toEqual(["Raiders", "Task Force"]);
    expect(g.blurb.length).toBeGreaterThan(20);
    expect(g.blurb.length).toBeLessThan(110);
    // Its camera is one of the yard's, where it is played until its own map lands: the menu's stage shows it.
    expect([backdropById(g.backdrop)?.map, stageOf(g.backdrop) !== undefined]).toEqual(["dust-yard", true]);
    // The player and four bots against five.
    expect(g.bots[0]! + 1).toBe(g.bots[1]!);
    expect(menuGames().some((x) => x.id === STRIKE_PRACTICE_MODE)).toBe(false);
    expect(g.variants!.map((f) => [f.id, f.name, f.mode, f.options])).toEqual([
      ["match", "Competitive · first to 13", undefined, undefined],
      ["short", "Short · first to 7", undefined, STRIKE_SHORT],
      ["practice", "Practice · tools, free money, no clock", STRIKE_PRACTICE_MODE, undefined],
    ]);
    // What the forms say is what the modes are: the limits, and whose the sandbox's tools are.
    expect([STRIKE_OPTIONS.scoreLimit, STRIKE_SHORT.scoreLimit]).toEqual([13, 7]);
    expect([modeHasTools(STRIKE_MODE), modeHasTools(STRIKE_PRACTICE_MODE)]).toEqual([false, true]);
    expect([STRIKE_PRACTICE_OPTIONS.freeMoney, STRIKE_PRACTICE_OPTIONS.roundTime]).toEqual([1, 0]);
  });

  test("a form that names a mode the sim does not have is not offered", () => {
    const src = gameSources();
    const { [STRIKE_PRACTICE_MODE]: _gone, ...modes } = src.modes;
    const g = menuGames({ ...src, modes }).find((x) => x.id === STRIKE_MODE)!;
    expect(g.variants!.map((f) => f.id)).toEqual(["match", "short"]);
    // A game that names no forms has none, and its setup no such row.
    const tdm = menuGames().find((x) => x.id === "tdm")!;
    expect([tdm.variants, setupRows(defaultSetup(tdm), tdm).some((r) => r.field === "variant"), defaultSetup(tdm).variant]).toEqual([undefined, false, undefined]);
    const one: ModeHud = { ...MODE_HUDS[STRIKE_MODE]!, menu: { ...MODE_HUDS[STRIKE_MODE]!.menu!, variants: [{ id: "only", name: "Only" }] } };
    const single = menuGames({ ...src, huds: { ...src.huds, [STRIKE_MODE]: one } }).find((x) => x.id === STRIKE_MODE)!;
    expect(setupRows(defaultSetup(single), single).some((r) => r.field === "variant")).toBe(false);
  });
});

describe("Strike's setup", () => {
  test("opens on the match; its first row is the form, which goes round the three", () => {
    const g = game();
    const setup = defaultSetup(g);
    expect(setup).toMatchObject({ mode: "strike", map: "dust-strike", bots: [4, 5], variant: "match" });
    expect(setupRows(setup, g).map((r) => [r.field, r.label, r.value])).toEqual([
      ["variant", "Match", "Competitive · first to 13"],
      ["map", "Map", "Dust Strike"],
      ["bots:0", "Raiders", "4 bots"],
      ["bots:1", "Task Force", "5 bots"],
      ["difficulty", "Difficulty", "Normal"],
      ["hour", "Time", "18:00 · Golden hour"],
      ["weather", "Weather", "Clear"],
      ["rules", "Rules", `${rulesOf("strike").length} rules`],
    ]);
    expect(setupRows(setup, g)[0]).toMatchObject({ less: true, more: true });
    const c = setupChoices();
    const short = adjustSetup(setup, "variant", 1, c, g);
    const practice = adjustSetup(short, "variant", 1, c, g);
    expect([short.variant, practice.variant, adjustSetup(practice, "variant", 1, c, g).variant, adjustSetup(setup, "variant", -1, c, g).variant]).toEqual(["short", "practice", "match", "practice"]);
    expect(setupRows(practice, g)[0]!.value).toBe("Practice · tools, free money, no clock");
    // Nothing is changed in place; without the game (whose forms they are) the row stays.
    expect([setup.variant, adjustSetup(setup, "variant", 1, c)]).toEqual(["match", setup]);
    // A form it does not know is the game's own.
    expect(variantOf({ variant: "no-such" }, g)!.id).toBe("match");
    // Strike is played where its zones are marked: the yard, and its own map.
    expect(mapsOf(c, STRIKE_MODE).map((m) => m.id)).toEqual(["dust-yard", "dust-strike", "harbor-strike"]);
  });

  test("what each form starts: the address and the plan agree — the match as it is, the short one by its limit, practice as its own mode", () => {
    const g = game();
    const c = setupChoices();
    const match = defaultSetup(g);
    const short = adjustSetup(match, "variant", 1, c, g);
    const practice = adjustSetup(short, "variant", 1, c, g);
    expect(matchUrl(HERE, match, g)).toBe("http://localhost:4433/?mode=strike");
    expect(matchUrl(HERE, short, g)).toBe("http://localhost:4433/?mode=strike&limit=7");
    expect(matchUrl(HERE, practice, g)).toBe("http://localhost:4433/?mode=strike-practice");
    expect(matchUrl(HERE, { ...practice, bots: [0, 1], weather: "rain" }, g)).toBe("http://localhost:4433/?mode=strike-practice&bots=0v1&weather=rain");
    expect([setupPlan(match, g), setupPlan(short, g), setupPlan(practice, g)]).toEqual([
      { mode: "strike", settings: {} },
      { mode: "strike", modeOptions: { scoreLimit: 7 }, settings: {} },
      { mode: "strike-practice", settings: {} },
    ]);
    const page = optionsFromQuery(withoutSetup(new URLSearchParams("menu=1&limit=3&ai=1")));
    for (const setup of [match, short, practice, { ...short, bots: [2, 2], difficulty: "hard" }] as MatchSetup[]) {
      const byAddress = optionsFromQuery(new URL(matchUrl(`${HERE}&limit=3&ai=1`, setup, g)).searchParams);
      expect({ variant: setup.variant, plan: setupPlan(setup, g, undefined, page) }).toEqual({ variant: setup.variant, plan: byAddress });
    }
    // The plan's knobs are its own copy.
    expect(setupPlan(short, g).modeOptions).not.toBe(STRIKE_SHORT);
  });

  test("the sim made of each: thirteen of twenty-four, seven of twelve, and practice with its tools and its endless money", () => {
    const made = (plan: ReturnType<typeof setupPlan>) => {
      const sim = new Sim(STRIKE_YARD, { mode: plan.mode!, modeOptions: plan.modeOptions ?? {} });
      const st = strikeOf(sim.state)!;
      return [sim.state.mode.id, st.scoreLimit, st.rounds, st.freeMoney, st.buyAnywhere, st.startMoney];
    };
    const g = game();
    const c = setupChoices();
    const short = adjustSetup(defaultSetup(g), "variant", 1, c, g);
    expect(made(setupPlan(defaultSetup(g), g))).toEqual(["strike", 13, 24, 0, 0, 800]);
    expect(made(setupPlan(short, g))).toEqual(["strike", 7, 12, 0, 0, 800]);
    expect(made(setupPlan(adjustSetup(short, "variant", 1, c, g), g))).toEqual(["strike-practice", 13, 24, 1, 1, 16000]);
  });

  test("in the menu: Strike's setup opens with Start in focus; left and right on its first row turn the form, and Start starts it", () => {
    const data = shellData(true);
    const nav = (action: "up" | "down" | "left" | "right" | "accept" | "back"): ShellAction => ({ type: "nav", action });
    const run = (state: ShellState, actions: readonly ShellAction[]) => {
      const effects = [];
      for (const a of actions) {
        const step = reduce(state, a, data);
        state = step.state;
        effects.push(...step.effects);
      }
      return { state, effects };
    };
    const modes = data.games.filter((x) => x.category === "mode");
    const at = modes.findIndex((x) => x.id === STRIKE_MODE);
    expect(at).toBeGreaterThanOrEqual(0);
    const setup = run(initialState(), [nav("accept"), ...Array.from({ length: at }, () => nav("down")), nav("accept")]).state;
    const rows = rowsOf(setup, data);
    expect([setup.level, rows[0]!.field, focusOf(setup)]).toEqual(["setup", "variant", rows.length]);
    const turned = run(setup, [{ type: "point", row: 0 }, nav("right")]);
    expect([turned.state.setup?.variant, turned.effects.at(-1)]).toEqual(["short", { type: "sound", sound: "adjust" }]);
    expect(run(turned.state, [nav("left"), nav("left")]).state.setup?.variant).toBe("practice");
    expect(run(turned.state, [{ type: "step", row: 0, dir: 1 }]).state.setup?.variant).toBe("practice");
    const started = run(turned.state, [{ type: "press", row: rows.length }]);
    expect(started.effects.at(-1)).toMatchObject({ type: "start", setup: { mode: "strike", variant: "short" }, game: { id: "strike" } });
  });
});
