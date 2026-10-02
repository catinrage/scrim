/**
 * What only the page's session can do (client/session), from the console:
 * another map or mode in the match's place (`map`, `mode` — on the main menu
 * they start a match), the match again (`restart`), the way back to the menu
 * (`menu`), the app closed (`quit`) — and the tapes: `record` starts the
 * match again, recorded from its first tick (a replay is the match's recipe
 * and its inputs: sim/replay.ts), `record stop` keeps what was recorded by a
 * name, and `replay` plays a tape in the page, with everything a live match
 * shows. No page load in any of it.
 *
 * A game on its own (no session: a test's) has nobody to ask for another
 * match; `restart` then starts it again in place.
 */
import { mapById, mapSuits } from "../../../maps";
import { encodeReplay, parseReplay, replayProblems, type Replay } from "../../../sim/replay";
import { DEFAULT_MODE, modeById } from "../../../sim/teams/modes";
import { TICK_RATE } from "../../../sim/types";
import { modeChoices } from "../../looks/mode-huds";
import { replayOptions } from "../../replay-driver";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";
import type { ConsoleSession } from "../env";
import { quoteWord } from "../parse";
import { sessionTook } from "./shared";

/** The name a tape is kept by when none is given. */
export const LAST_TAPE = "last";

/** The page's session — or, a game on its own, null after saying so. */
function sessionOf(c: ConsoleContext, what: string): ConsoleSession | null {
  if (!c.env.session) c.fail(`${what} is the page's session's to do: this game has none.`);
  return c.env.session;
}

/** Said where a line would put another match in a replay's place by its own setup: a replay has none to change. */
const REPLAYING = "This is a replay — a match as it was recorded: menu leaves it, restart plays it again.";

/** A replay's length and size, as print: "42 s, 18 KB". */
const sizeOf = (replay: Replay): string => `${(replay.steps / TICK_RATE).toFixed(1)} s, ${Math.max(1, Math.round(encodeReplay(replay).length / 1024))} KB`;

/** Play `replay` in the page, where the session takes it: what may keep it from playing as it was recorded is said with it. */
function playTape(c: ConsoleContext, session: ConsoleSession, replay: Replay, name: string): void {
  if (!sessionTook(c, session, session.play(replayOptions(replay)))) return;
  for (const problem of replayProblems(replay)) c.warn(`This tape is ${problem}: it may part from what was recorded.`);
  c.say(`Playing ${name}: ${modeById(replay.recipe.mode ?? DEFAULT_MODE).name} on ${mapById(replay.recipe.map).name}, ${sizeOf(replay)}.`);
  c.close();
}

export const SESSION_COMMANDS: readonly DefinedCommand[] = [
  define({ id: "map", group: "session", may: "operator", local: true, args: [{ name: "map", type: "map" }], help: "Another map in the match's place. On the main menu: a match on it." }, (c, [id]) => {
    const session = sessionOf(c, "map");
    if (!session) return;
    if (session.replaying) return c.fail(REPLAYING);
    const map = mapById(String(id));
    const match = c.standing.match;
    if (match) {
      if (match.sim.map.data.def.id === map.id) return c.say(`The match is on ${map.name} already.`);
      if (!sessionTook(c, session, session.change({ map: map.id }))) return;
    } else {
      // The sandbox where the ground suits it, else the first game it is offered for (the Depot: a heist).
      const mode = [DEFAULT_MODE, ...modeChoices().map((m) => m.id)].find((m) => mapSuits(map, m)) ?? DEFAULT_MODE;
      if (!sessionTook(c, session, session.play({ map, mode }))) return;
    }
    c.say(`${map.name}.`);
    c.close();
  }),
  define({ id: "mode", group: "session", may: "operator", local: true, args: [{ name: "mode", type: "mode" }], help: "Another game mode in the match's place. On the main menu: a match of it." }, (c, [id]) => {
    const session = sessionOf(c, "mode");
    if (!session) return;
    if (session.replaying) return c.fail(REPLAYING);
    const mode = modeById(String(id));
    const match = c.standing.match;
    if (match) {
      if (match.sim.state.mode.id === mode.id) return c.say(`The match is ${mode.name} already.`);
      if (!sessionTook(c, session, session.change({ mode: mode.id }))) return;
    } else if (!sessionTook(c, session, session.play({ mode: mode.id }))) return;
    c.say(`${mode.name}.`);
    c.close();
  }),
  define({ id: "restart", group: "session", may: "operator", match: true, local: true, args: [], help: "The match again, from its first second." }, (c) => {
    const session = c.env.session;
    if (!session) c.match()?.restart();
    else if (!sessionTook(c, session, session.restart())) return;
    c.say("The match starts again.");
    c.close();
  }),
  define({ id: "menu", group: "session", may: "anyone", args: [], help: "Leave the match for the main menu." }, (c) => {
    const session = sessionOf(c, "menu");
    if (!session) return;
    if (!session.menu) return c.fail("This page has no main menu to go back to.");
    if (session.screen === "menu") return c.say("This is the main menu.");
    // (From a match, and from a server that is being asked or would not have it: the menu is the way back from both.)
    if (sessionTook(c, session, session.leave())) c.close();
  }),
  define({ id: "quit", group: "session", may: "anyone", args: [], help: "Close Scrim." }, (c) => {
    if (!c.env.quit) return c.warn("Only the desktop app can close itself: a browser's tab is yours to close.");
    c.env.quit();
  }),
  define(
    {
      id: "record",
      group: "session",
      may: "operator",
      match: true,
      local: true,
      args: [
        { name: "what", type: "word", choices: ["start", "stop"], optional: true },
        { name: "name", type: "tape", optional: true },
      ],
      help: "Start the match again, recorded. record stop [name] keeps the tape; replay plays it.",
    },
    (c, [what, name]) => {
      const session = sessionOf(c, "record");
      if (!session) return;
      if (session.replaying) return c.fail("This is a replay: there is nothing to record in it.");
      const tape = c.env.recording();
      if (what === "stop") {
        if (!tape) return c.fail("This match is not being recorded: record starts one that is.");
        const as = name === undefined ? LAST_TAPE : String(name);
        c.env.tapes.set(as, tape);
        return c.say(`Kept as "${as}": ${sizeOf(tape)}. replay${as === LAST_TAPE ? "" : ` ${as}`} plays it.`);
      }
      if (tape && what === undefined) return c.say(`Recording: ${sizeOf(tape)} so far. record stop keeps the tape; record start begins again.`);
      if (!sessionTook(c, session, session.restart({ record: true }))) return;
      c.say("The match starts again, recorded from its first tick.");
      c.close();
    },
  ),
  define({ id: "replay", group: "session", may: "anyone", args: [{ name: "tape", type: "tape", optional: true, rest: true }], help: "Play a tape: the one just recorded, one kept by name, or a replay file by its address." }, (c, [name]) => {
    const session = sessionOf(c, "replay");
    if (!session) return;
    if (name === undefined) {
      // The match being recorded, as far as it has come (kept as the last tape) — else the last one kept.
      const now = session.replaying ? null : c.env.recording();
      if (now && now.steps > 0) c.env.tapes.set(LAST_TAPE, now);
      const tape = c.env.tapes.get(LAST_TAPE);
      if (!tape) return c.fail("No tape is kept: record starts a match that is recorded.");
      return playTape(c, session, tape, LAST_TAPE);
    }
    const kept = c.env.tapes.get(String(name));
    if (kept) return playTape(c, session, kept, `"${name}"`);
    // Not a tape's name: a file's address, where the page is served (as `?replay=` reads one).
    const address = String(name);
    if (!/[/.]/.test(address)) return c.fail(`No tape is kept as "${address}"${c.env.tapes.size > 0 ? `: ${[...c.env.tapes.keys()].join(", ")}` : ""}.`);
    if (typeof fetch !== "function") return c.fail("A replay file cannot be fetched here.");
    c.say(`Fetching ${address} …`);
    const asked = c.env.world();
    fetch(address)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`no replay at ${address} (${res.status})`))))
      .then((text) => {
        const tape = parseReplay(text);
        c.env.tapes.set(address, tape);
        // (The page went on to another world while the file was on its way: the tape is kept, not put in its place unasked.)
        if (c.env.world() !== asked) return c.say(`Fetched ${address}: replay ${quoteWord(address)} plays it.`);
        playTape(c, session, tape, address);
      })
      .catch((err: unknown) => c.fail(`replay: ${err instanceof Error ? err.message : String(err)}`));
  }),
];
