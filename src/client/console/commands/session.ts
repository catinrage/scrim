/**
 * What only the page's session can do (client/session), from the console:
 * another map or mode in the match's place (`map`, `mode` — on the main menu
 * they start a match), the match again (`restart`), the way back to the menu
 * (`menu`), the app closed (`quit`) — and the replays (docs/plan D23): every
 * match is recorded from its first tick, so `record` only keeps the tape — a
 * file in the player's store, kept by hand until it is removed — and `replay`
 * watches one: the last kept, one by its name, or a replay file by its
 * address. No page load in any of it.
 *
 * A game on its own (no session: a test's) has nobody to ask for another
 * match; `restart` then starts it again in place.
 */
import { mapById, mapSuits } from "../../../maps";
import { lengthText, TAPE_EXT } from "../../../replay/header";
import { DEFAULT_MODE, modeById } from "../../../sim/teams/modes";
import { modeChoices } from "../../looks/mode-huds";
import type { WatchedTape } from "../../replay-driver";
import { tapeFromBytes, type OpenedTape, type TapeEntry } from "../../replays/store";
import { define, type ConsoleContext, type DefinedCommand } from "../defs";
import type { ConsoleSession } from "../env";
import { quoteWord } from "../parse";
import { sessionTook } from "./shared";

/** The page's session — or, a game on its own, null after saying so. */
function sessionOf(c: ConsoleContext, what: string): ConsoleSession | null {
  if (!c.env.session) c.fail(`${what} is the page's session's to do: this game has none.`);
  return c.env.session;
}

/** Said where a line would put another match in a replay's place by its own setup: a replay has none to change. */
const REPLAYING = "This is a replay — a match as it was recorded: menu leaves it, restart plays it again.";

/** A tape's name as a line names it: its file's, without the extension. */
const shortName = (name: string): string => (name.endsWith(TAPE_EXT) ? name.slice(0, -TAPE_EXT.length) : name);

/** A tape as a line of print: its game and its ground, how long it ran, how it ended (a tape kept while its match ran says only how long it is). */
const titleOf = (e: Pick<TapeEntry, "header">): string => `${e.header.modeName} on ${e.header.mapName}, ${lengthText(e.header.steps)}${e.header.result && e.header.ended !== "" ? ` · ${e.header.result}` : ""}`;

/**
 * The tape of the store a line names: its file's name, with or without the extension — or the one name that begins
 * so. Null: none does; a list: more than one does.
 */
export function tapeNamed(word: string, known: readonly TapeEntry[]): TapeEntry | readonly TapeEntry[] | null {
  const exact = known.find((e) => e.name === word || shortName(e.name) === word);
  if (exact) return exact;
  const begun = known.filter((e) => e.name.startsWith(word));
  return begun.length === 1 ? begun[0]! : begun.length > 1 ? begun : null;
}

/** Watch `tape` in the page, where the session takes it; `name`: what the line says it plays. */
function watch(c: ConsoleContext, session: ConsoleSession, tape: OpenedTape, name: string): void {
  if (tape.refused !== undefined) return c.fail(tape.refused);
  const opened: WatchedTape = tape;
  if (!session.replays) return c.fail("This session plays no replays.");
  if (!sessionTook(c, session, session.replays.watchTape(opened))) return;
  const { replay } = opened;
  c.say(`Playing ${name}: ${modeById(replay.recipe.mode ?? DEFAULT_MODE).name} on ${mapById(replay.recipe.map).name}, ${lengthText(replay.steps)}.`);
  c.close();
}

export const SESSION_COMMANDS: readonly DefinedCommand[] = [
  define({ id: "map", group: "session", full: true, may: "operator", local: true, args: [{ name: "map", type: "map" }], help: "Another map in the match's place. On the main menu: a match on it." }, (c, [id]) => {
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
  define({ id: "mode", group: "session", full: true, may: "operator", local: true, args: [{ name: "mode", type: "mode" }], help: "Another game mode in the match's place. On the main menu: a match of it." }, (c, [id]) => {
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
  define({ id: "record", group: "session", full: true, may: "anyone", match: true, args: [], help: "Keep this match's tape as a replay, by hand: Replays lists it, replay plays it." }, (c) => {
    const session = sessionOf(c, "record");
    if (!session) return;
    if (!session.replays) return c.fail("This session keeps no replays.");
    // (Every match is recorded from its first tick: there is nothing to start — the tape so far is kept.)
    void session.replays.keep().then(
      (saved) => (saved.refused !== undefined ? c.fail(saved.refused) : c.say(`Kept: ${titleOf(saved)}. replay ${quoteWord(shortName(saved.name))} plays it.`)),
      (err: unknown) => c.fail(`record: ${err instanceof Error ? err.message : String(err)}`),
    );
  }),
  define({ id: "replay", group: "session", full: true, may: "anyone", args: [{ name: "tape", type: "tape", optional: true, rest: true }], help: "Watch a replay: the last one kept, one by its name, or a replay file by its address." }, (c, [word]) => {
    const session = sessionOf(c, "replay");
    if (!session) return;
    const store = c.env.replays;
    const asked = c.env.world();
    const failed = (err: unknown): void => c.fail(`replay: ${err instanceof Error ? err.message : String(err)}`);
    // (The page went on to another world while the tape was on its way: it is not put in that one's place unasked.)
    const play = (tape: OpenedTape, name: string): void => (c.env.world() === asked ? watch(c, session, tape, name) : c.say(`${name} is there: replay ${quoteWord(name)} plays it.`));
    const address = word === undefined ? "" : String(word);
    // A file's address, where the page is served (as `?replay=` reads one): fetched, and read as any replay file is.
    if (/[/:]/.test(address) || address.endsWith(".json")) {
      if (typeof fetch !== "function") return c.fail("A replay file cannot be fetched here.");
      c.say(`Fetching ${address} …`);
      fetch(address)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`no replay at ${address} (${res.status})`))))
        .then((buffer) => tapeFromBytes(new Uint8Array(buffer), address))
        .then((tape) => play(tape, address))
        .catch(failed);
      return;
    }
    if (!store) return c.fail("This page keeps no replays.");
    void store
      .list()
      .then((known) => {
        if (word === undefined) {
          const last = known[0];
          if (!last) return c.fail("No replay is kept yet: every match you play is, as it ends — and record keeps one now.");
          return store.open(last.name).then((tape) => play(tape, shortName(last.name)));
        }
        const named = tapeNamed(address, known);
        if (named === null) return c.fail(`No replay is kept as "${address}"${known.length > 0 ? `: the last is ${shortName(known[0]!.name)}` : ""}.`);
        if ("name" in named) return store.open(named.name).then((tape) => play(tape, shortName(named.name)));
        c.fail(`"${address}" begins ${named.length} replays' names: ${named.slice(0, 4).map((e) => shortName(e.name)).join(", ")}${named.length > 4 ? " …" : ""}.`);
      })
      .catch(failed);
  }),
];
