/**
 * The shell's state machine (client/session/machine.ts; shell.md SH.3):
 * boot → menu → loading → playing ⇄ paused → results → menu. Pure: every
 * transition, what each one asks the session to carry out, and what each
 * screen has no use for.
 */
import { describe, expect, test } from "bun:test";
import { initialSession, inputOf, reduce, worldOf, type Screen, type SessionEffect, type SessionEvent, type SessionState } from "../src/client/session/machine";

type Spec = string;
type Event = SessionEvent<Spec>;

/** Run events in turn: the last state, the screens passed through and every effect. */
function run(state: SessionState, events: readonly Event[]): { state: SessionState; screens: Screen[]; effects: SessionEffect<Spec>[] } {
  const screens: Screen[] = [];
  const effects: SessionEffect<Spec>[] = [];
  for (const e of events) {
    const step = reduce(state, e);
    state = step.state;
    screens.push(state.screen);
    effects.push(...step.effects);
  }
  return { state, screens, effects };
}

const play = (spec: Spec): Event => ({ type: "play", spec });
const join = (spec: Spec): Event => ({ type: "join", spec });
const joined = (spec: Spec): Event => ({ type: "joined", spec });
const EVENTS: readonly Event[] = [{ type: "ready" }, play("x"), { type: "leave" }, { type: "pause" }, { type: "resume" }, { type: "over" }, { type: "again" }, join("s"), joined("s"), { type: "lost" }];

/** A state on `screen`, as the machine reaches it. */
function at(screen: Screen, menu = true): SessionState {
  const boot = initialSession(menu);
  const path: Record<Screen, Event[]> = {
    boot: [],
    menu: [{ type: "ready" }],
    loading: [{ type: "ready" }, play("a")],
    playing: menu ? [{ type: "ready" }, play("a"), { type: "ready" }] : [{ type: "ready" }],
    paused: menu ? [{ type: "ready" }, play("a"), { type: "ready" }, { type: "pause" }] : [{ type: "ready" }, { type: "pause" }],
    results: menu ? [{ type: "ready" }, play("a"), { type: "ready" }, { type: "over" }] : [{ type: "ready" }, { type: "over" }],
    connecting: [{ type: "ready" }, join("server")],
    failed: [{ type: "ready" }, join("server"), { type: "lost" }],
    halted: [{ type: "halt" }],
  };
  const reached = run(boot, path[screen]).state;
  expect(reached.screen).toBe(screen);
  return reached;
}

describe("the shell's state machine", () => {
  test("the whole loop: boot → menu → loading → playing ⇄ paused → results → loading → menu", () => {
    const loop = run(initialSession(true), [
      { type: "ready" },
      play("tdm on the yard"),
      { type: "ready" },
      { type: "pause" },
      { type: "resume" },
      { type: "over" },
      { type: "leave" },
      { type: "ready" },
    ]);
    expect(loop.screens).toEqual(["menu", "loading", "playing", "paused", "playing", "results", "loading", "menu"]);
    expect(loop.effects).toEqual([
      { type: "show", screen: "menu" },
      { type: "open", world: "match", spec: "tdm on the yard" },
      { type: "show", screen: "playing" },
      { type: "open", world: "backdrop" },
      { type: "show", screen: "menu" },
    ]);
    expect(loop.state).toEqual({ screen: "menu", to: null, menu: true });
  });

  test("a page without a menu boots straight into its match, and has no menu to go back to", () => {
    const boot = initialSession(false);
    expect(boot).toEqual({ screen: "boot", to: "playing", menu: false });
    const played = run(boot, [{ type: "ready" }, { type: "pause" }, { type: "leave" }]);
    expect(played.screens).toEqual(["playing", "paused", "paused"]);
    expect(played.effects).toEqual([{ type: "show", screen: "playing" }]);
    // A restart and another map or mode are matches like any other.
    const again = run(played.state, [play("the same again"), { type: "ready" }]);
    expect(again.screens).toEqual(["loading", "playing"]);
    expect(again.effects[0]).toEqual({ type: "open", world: "match", spec: "the same again" });
  });

  test("a page whose address names a match boots into it, and still has its menu to go back to", () => {
    const boot = initialSession(true, "playing");
    expect(boot).toEqual({ screen: "boot", to: "playing", menu: true });
    const loop = run(boot, [{ type: "ready" }, { type: "pause" }, { type: "leave" }, { type: "ready" }, play("from the menu"), { type: "ready" }]);
    expect(loop.screens).toEqual(["playing", "paused", "loading", "menu", "loading", "playing"]);
    expect(loop.effects).toEqual([
      { type: "show", screen: "playing" },
      { type: "open", world: "backdrop" },
      { type: "show", screen: "menu" },
      { type: "open", world: "match", spec: "from the menu" },
      { type: "show", screen: "playing" },
    ]);
    // Without a menu there is nothing to open on but the match, whatever is asked.
    expect(initialSession(false, "menu")).toEqual(initialSession(false));
    expect(initialSession(true)).toEqual(initialSession(true, "menu"));
  });

  test("a match is asked for from the menu, from play, from the pause menu and from the results — never while a world is being made", () => {
    for (const screen of ["menu", "playing", "paused", "results"] as const) {
      const step = reduce(at(screen), play("next"));
      expect({ screen, to: [step.state.screen, step.state.to], effects: step.effects }).toEqual({ screen, to: ["loading", "playing"], effects: [{ type: "open", world: "match", spec: "next" }] });
    }
    for (const screen of ["boot", "loading", "halted"] as const) {
      const state = at(screen);
      expect(reduce(state, play("next"))).toEqual({ state, effects: [] });
    }
    // Two presses of Start start one match.
    const twice = run(at("menu"), [play("one"), play("two")]);
    expect(twice.effects).toEqual([{ type: "open", world: "match", spec: "one" }]);
  });

  test("the way back to the menu: from play, the pause menu and the results; the backdrop is made behind the curtain", () => {
    for (const screen of ["playing", "paused", "results"] as const) {
      const step = reduce(at(screen), { type: "leave" });
      expect({ screen, to: [step.state.screen, step.state.to], effects: step.effects }).toEqual({ screen, to: ["loading", "menu"], effects: [{ type: "open", world: "backdrop" }] });
    }
    for (const screen of ["boot", "menu", "loading", "halted"] as const) {
      const state = at(screen);
      expect(reduce(state, { type: "leave" })).toEqual({ state, effects: [] });
    }
  });

  test("playing ⇄ paused; a match over pauses and resumes like one in play, and is found over again", () => {
    expect(run(at("playing"), [{ type: "pause" }, { type: "pause" }, { type: "resume" }, { type: "resume" }]).screens).toEqual(["paused", "paused", "playing", "playing"]);
    expect(run(at("results"), [{ type: "pause" }, { type: "resume" }, { type: "over" }]).screens).toEqual(["paused", "playing", "results"]);
    // The next match began by itself (the sim's own intermission).
    expect(run(at("results"), [{ type: "again" }]).screens).toEqual(["playing"]);
    expect(run(at("playing"), [{ type: "again" }]).screens).toEqual(["playing"]);
    expect(run(at("paused"), [{ type: "over" }]).screens).toEqual(["paused"]);
  });

  test("a match paused while it loaded is shown paused", () => {
    const loading = at("loading");
    expect(reduce(loading, { type: "ready", paused: true })).toEqual({ state: { screen: "paused", to: null, menu: true }, effects: [{ type: "show", screen: "paused" }] });
    // The menu is never "paused".
    const back = run(at("paused"), [{ type: "leave" }]).state;
    expect(reduce(back, { type: "ready", paused: true }).state.screen).toBe("menu");
  });

  test("ready means something only while a world is being made", () => {
    for (const screen of ["menu", "playing", "paused", "results", "halted"] as const) {
      const state = at(screen);
      expect(reduce(state, { type: "ready" })).toEqual({ state, effects: [] });
    }
  });

  test("an event a screen has no use for changes nothing: the very same state comes back", () => {
    const useful: Record<Screen, string[]> = {
      boot: ["ready", "join"],
      menu: ["play", "join"],
      // (The match that loads here is the page's own: nothing of a server to lose.)
      loading: ["ready", "lost"],
      playing: ["play", "leave", "pause", "over", "join", "lost"],
      paused: ["play", "leave", "resume", "join", "lost"],
      results: ["play", "leave", "pause", "again", "join", "lost"],
      connecting: ["leave", "joined", "lost"],
      failed: ["play", "leave", "join"],
      halted: [],
    };
    for (const screen of Object.keys(useful) as Screen[]) {
      const state = at(screen);
      for (const e of EVENTS) {
        const step = reduce(state, e);
        expect({ screen, event: e.type, changed: step.state !== state }).toEqual({ screen, event: e.type, changed: useful[screen].includes(e.type) });
        if (step.state === state) expect(step.effects).toEqual([]);
      }
    }
  });

  test("the error screen is the end: every screen halts, and nothing leaves it", () => {
    for (const screen of ["boot", "menu", "loading", "playing", "paused", "results", "connecting", "failed"] as const) {
      expect(reduce(at(screen), { type: "halt" })).toEqual({ state: { screen: "halted", to: null, menu: true }, effects: [] });
    }
    const halted = at("halted");
    for (const e of [...EVENTS, { type: "halt" } as Event]) expect(reduce(halted, e)).toEqual({ state: halted, effects: [] });
  });

  test("one place says who has the input and which world runs behind each screen", () => {
    const who = (screen: Screen, menu = true) => [inputOf(at(screen, menu)), worldOf(at(screen, menu))];
    expect(who("boot")).toEqual(["none", "backdrop"]);
    expect(who("boot", false)).toEqual(["none", "match"]);
    expect(who("menu")).toEqual(["menu", "backdrop"]);
    expect(who("loading")).toEqual(["none", "match"]);
    expect(who("playing")).toEqual(["match", "match"]);
    expect(who("paused")).toEqual(["match", "match"]);
    expect(who("results")).toEqual(["match", "match"]);
    expect(who("halted")).toEqual(["none", null]);
    // On the way back to the menu: nobody has the input, and the world being made is the backdrop.
    const back = run(at("paused"), [{ type: "leave" }]).state;
    expect([inputOf(back), worldOf(back)]).toEqual(["none", "backdrop"]);
    // While a server is asked, and when that failed: whatever stood stands behind, without the input (the screen over it has its own).
    expect(who("connecting")).toEqual(["none", "backdrop"]);
    expect(who("failed")).toEqual(["none", "backdrop"]);
  });
});

describe("joining a server elsewhere", () => {
  test("from the menu: connecting over the backdrop, then the server's match is opened as any match is", () => {
    const flow = run(initialSession(true), [{ type: "ready" }, join("ws://host"), joined("its match"), { type: "ready" }, { type: "leave" }, { type: "ready" }]);
    expect(flow.screens).toEqual(["menu", "connecting", "loading", "playing", "loading", "menu"]);
    expect(flow.effects).toEqual([
      { type: "show", screen: "menu" },
      { type: "connect", spec: "ws://host" },
      { type: "open", world: "match", spec: "its match" },
      { type: "show", screen: "playing" },
      { type: "open", world: "backdrop" },
      { type: "show", screen: "menu" },
    ]);
    expect(flow.state).toEqual({ screen: "menu", to: null, menu: true });
  });

  test("a page whose address names a server asks it before any world is made; nothing stands behind", () => {
    const boot = initialSession(true, "playing");
    const asked = reduce(boot, join("ws://host"));
    expect(asked).toEqual({ state: { screen: "connecting", to: "playing", menu: true, behind: null }, effects: [{ type: "connect", spec: "ws://host" }] });
    expect(worldOf(asked.state)).toBeNull();
    const played = run(asked.state, [joined("m"), { type: "ready" }]);
    expect(played.screens).toEqual(["loading", "playing"]);
    // It fails instead: the failure screen, and the menu is made when the player asks for it.
    const failed = run(asked.state, [{ type: "lost" }, { type: "leave" }, { type: "ready" }]);
    expect(failed.screens).toEqual(["failed", "loading", "menu"]);
    expect(failed.effects).toEqual([{ type: "fail" }, { type: "open", world: "backdrop" }, { type: "show", screen: "menu" }]);
  });

  test("it does not answer, or refuses: the failure screen over the menu; back is the menu as it stood, again is another try", () => {
    const failed = at("failed");
    expect(failed).toEqual({ screen: "failed", to: null, menu: true, behind: "backdrop" });
    expect(reduce(failed, { type: "leave" })).toEqual({ state: { screen: "menu", to: null, menu: true }, effects: [{ type: "resume" }] });
    const again = reduce(failed, join("ws://host"));
    expect(again).toEqual({ state: { screen: "connecting", to: "playing", menu: true, behind: "backdrop" }, effects: [{ type: "connect", spec: "ws://host" }] });
    // Giving up while it is still being asked is the same way back.
    expect(reduce(at("connecting"), { type: "leave" })).toEqual({ state: { screen: "menu", to: null, menu: true }, effects: [{ type: "resume" }] });
    // A match of the page's own may be started from there too.
    expect(reduce(failed, play("local")).state).toEqual({ screen: "loading", to: "playing", menu: true });
  });

  test("the server's match is lost — while it loads, or while it is played: the failure screen; the way on is the menu, made anew", () => {
    const loading = run(at("connecting"), [joined("m")]).state;
    const early = reduce(loading, { type: "lost" });
    expect(early).toEqual({ state: { screen: "failed", to: null, menu: true, behind: null }, effects: [{ type: "fail" }] });
    for (const screen of ["playing", "paused", "results"] as const) {
      const lost = reduce(at(screen), { type: "lost" });
      expect(lost).toEqual({ state: { screen: "failed", to: null, menu: true, behind: "match" }, effects: [{ type: "fail" }] });
      expect(reduce(lost.state, { type: "leave" })).toEqual({ state: { screen: "loading", to: "menu", menu: true }, effects: [{ type: "open", world: "backdrop" }] });
    }
    // The world being made is the menu's backdrop: a server's link is nothing to it.
    const back = run(at("paused"), [{ type: "leave" }]).state;
    expect(reduce(back, { type: "lost" })).toEqual({ state: back, effects: [] });
    // A page without a menu has nowhere to leave to: only another try.
    const alone = run(initialSession(false), [join("ws://host"), { type: "lost" }]).state;
    expect(reduce(alone, { type: "leave" })).toEqual({ state: alone, effects: [] });
    expect(reduce(alone, join("ws://host")).state.screen).toBe("connecting");
  });

  test("joining from a match that is played: it goes on behind until the server has answered", () => {
    const asked = reduce(at("playing"), join("ws://host"));
    expect([asked.state.screen, asked.state.behind, worldOf(asked.state)]).toEqual(["connecting", "match", "match"]);
    const failed = reduce(asked.state, { type: "lost" });
    expect(reduce(failed.state, { type: "leave" }).effects).toEqual([{ type: "open", world: "backdrop" }]);
  });
});
