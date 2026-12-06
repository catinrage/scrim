/**
 * Host a game, in the main menu (docs/plan D2, D21; M9): the setup of a game
 * that friends join by this machine's address — the same choices as Play's
 * (setup.ts: the map, a row a side, the difficulty, the hour, the weather),
 * for the games that can be played over a link (`GameModeDef.link`), and two
 * of its own: the most players, and the port its server listens on.
 *
 * A side's row counts **seats**, not bots: bots hold the seats nobody has
 * taken, and a player who joins takes a bot's place (server/seating.ts) — so
 * the host's own seat is one of them (a game of Play's "2 bots on your side"
 * is hosted with three seats there).
 *
 * Pure and immutable, as the rest of the menu's model (model.ts runs it): a
 * draft, its rows, how a row steps, what is typed on the port's line, and —
 * Host pressed — the setup the app is asked to host (the desktop app's
 * bridge: src/client/desktop-api.ts) or what is wrong with the draft.
 */
import { HOST_LIMITS, HOST_PORT, type HostSetup } from "../../client/desktop-api";
import { clockText, dayPart } from "../format";
import { flagOf, ruleById } from "../../sim/match-rules";
import { modeOf, type GameEntry } from "./games";
import { changedOf, ruleRows } from "./rules";
import { adjustSetup, baselineOf, defaultSetup, mapsOf, scriptsRows, setupChoices, totalRoom, variantOf, type MatchSetup, type SetupBaseline, type SetupChoices, type SetupField } from "./setup";

/** A game being set up to host. */
export interface HostDraft {
  /** The game, its map, the seats a side, the difficulty, the hour and the weather (Play's own setup: `bots` are seats here). */
  readonly setup: MatchSetup;
  /** The most players at once. */
  readonly players: number;
  /** Automatic UPnP port forwarding on the router (default true). */
  readonly upnp?: boolean;
  /** The port, as typed. */
  readonly port: string;
  /** What was wrong with it when Host was last pressed ("": nothing). */
  readonly error: string;
}

/** The most players a hosted game takes unless the host says otherwise. */
export const HOST_PLAYERS = 8;

/** The games that can be hosted: those of `games` whose mode can be played over a link. */
export const hostGames = (games: readonly GameEntry[]): GameEntry[] => games.filter((g) => g.link);

/** The seats a game is hosted with by itself: the bots a match of it opens with, and the host's own seat on the first side. */
export const hostSeats = (game: Pick<GameEntry, "bots">, maxSeats: number = HOST_LIMITS.seats): number[] => game.bots.map((n, t) => Math.min(maxSeats, n + (t === 0 ? 1 : 0)));

/** What a host's rows of seats choose among: Play's, with a server's seats — HOST_LIMITS.seats a side, as many as its most players in all (the host's own among them). */
export const hostChoices = (c: SetupChoices): SetupChoices => ({ ...c, maxBots: HOST_LIMITS.seats, maxTotal: HOST_LIMITS.players });

/** A game's draft as the page would host it by itself. */
export function defaultHost(game: GameEntry, base: SetupBaseline = baselineOf()): HostDraft {
  return { setup: { ...defaultSetup(game, base), bots: hostSeats(game) }, players: game.maxPlayers ?? HOST_PLAYERS, upnp: true, port: String(HOST_PORT), error: "" };
}

/** A row of the host's setup: one of Play's, the most players, or UPnP port forwarding. */
export type HostField = SetupField | "players" | "upnp";

export interface HostRow {
  readonly field: HostField;
  readonly label: string;
  readonly note: string;
  readonly value: string;
  readonly less: boolean;
  readonly more: boolean;
}

const seatsText = (n: number): string => (n === 0 ? "No seats" : `${n} seat${n === 1 ? "" : "s"}`);
const nameOf = (list: readonly { readonly id: string; readonly name: string }[], id: string): string => list.find((x) => x.id === id)?.name ?? id;

/**
 * The rows the menu prints for a draft, in order: the game's form where it has several (Play's "Match": a short match,
 * practice), the map, a row of seats a side, the difficulty, the hour, the weather, the most players, then the Rules —
 * the host's to set (ui/shell/rules.ts; their defaults the game's own, its form's: a server keeps nothing of this
 * page's). (The port is a line to type on, after them.)
 */
export function hostRows(draft: HostDraft, game: GameEntry, choices: SetupChoices = setupChoices()): HostRow[] {
  const { setup } = draft;
  const c = hostChoices(choices);
  const maps = mapsOf(c, modeOf(game));
  const difficulty = c.difficulties.findIndex((d) => d.id === setup.difficulty);
  const single = game.teams.length === 1;
  const forms = game.variants ?? [];
  return [
    ...(forms.length > 1 ? [{ field: "variant" as const, label: "Match", note: "", value: variantOf(setup, game)?.name ?? "", less: true, more: true }] : []),
    { field: "map", label: "Map", note: "", value: nameOf(c.maps, setup.map), less: maps.length > 1, more: maps.length > 1 },
    ...game.teams.map((team, t): HostRow => {
      const n = setup.bots[t] ?? 0;
      return { field: `bots:${t}`, label: single ? "Seats" : team.name, note: single ? "" : "seats", value: seatsText(n), less: n > 0, more: n < c.maxBots && totalRoom(setup.bots, c) > 0 };
    }),
    { field: "difficulty", label: "Difficulty", note: "", value: nameOf(c.difficulties, setup.difficulty), less: difficulty > 0, more: difficulty >= 0 && difficulty < c.difficulties.length - 1 },
    { field: "hour", label: "Time", note: "", value: `${clockText(setup.hour)} · ${dayPart(setup.hour)}`, less: true, more: true },
    { field: "weather", label: "Weather", note: "", value: nameOf(c.weathers, setup.weather), less: c.weathers.length > 1, more: c.weathers.length > 1 },
    { field: "players", label: "Players", note: "at most", value: String(draft.players), less: draft.players > 1, more: draft.players < HOST_LIMITS.players },
    { field: "upnp", label: "Auto port-forward (UPnP)", note: "", value: draft.upnp !== false ? "On" : "Off", less: true, more: true },
    ...(game.script ? [] : scriptsRows(setup, c)),
    ...ruleRows(setup, game, true),
  ];
}

/** `draft` with row `field` stepped by `dir`; the same object when the step changes nothing. `game`: the game being hosted — its forms are what the "Match" row steps through. */
export function adjustHost(draft: HostDraft, field: HostField, dir: 1 | -1, c: SetupChoices = setupChoices(), game?: Pick<GameEntry, "variants" | "baseMode">): HostDraft {
  if (field === "players") {
    const players = Math.min(HOST_LIMITS.players, Math.max(1, draft.players + dir));
    return players === draft.players ? draft : { ...draft, players, error: "" };
  }
  if (field === "upnp") {
    return { ...draft, upnp: !(draft.upnp !== false), error: "" };
  }
  const setup = adjustSetup(draft.setup, field, dir, hostChoices(c), game);
  return setup === draft.setup ? draft : { ...draft, setup, error: "" };
}

/** What is typed on the port's line: digits alone, five at most. */
export function typePort(draft: HostDraft, text: string): HostDraft {
  const port = text.replace(/\D/g, "").slice(0, 5);
  return port === draft.port && draft.error === "" ? draft : { ...draft, port, error: "" };
}

/** What is said when the port typed is none. */
export const PORT_ERROR = `A port is a number from ${HOST_LIMITS.portMin} to ${HOST_LIMITS.portMax}: ${HOST_PORT} is the usual one.`;

/** The name a hosted game goes by: its host's. */
export const hostName = (player: string): string => {
  const name = player.trim();
  return name === "" || name === "Player" ? "A game of Scrim" : `${name}${/s$/i.test(name) ? "'" : "'s"} game`;
};

/**
 * The setup the app is asked to host for `draft` (src/client/desktop-api.ts `HostSetup`), under the name of player
 * `player` — or what is wrong with the draft. `game`: the game hosted — the form picked is its mode (practice: a mode of
 * its own) and its score and time limits, as Play's address says them (setup.ts `matchUrl`); the rules that differ
 * from the game's own (its form's) go as the server's flags' names, those its mode offers alone (competitive Strike's
 * limits: sim/match-rules/).
 */
export function hostSetup(draft: HostDraft, player: string, game?: Pick<GameEntry, "variants" | "baseMode" | "isPackage" | "hasCustomMap" | "script">): { readonly setup: HostSetup; readonly error?: undefined } | { readonly error: string; readonly setup?: undefined } {
  const port = /^\d{1,5}$/.test(draft.port) ? Number(draft.port) : Number.NaN;
  if (!(port >= HOST_LIMITS.portMin && port <= HOST_LIMITS.portMax)) return { error: PORT_ERROR };
  const { setup } = draft;
  const form = game ? variantOf(setup, game) : undefined;
  const limits = { ...(form?.options?.scoreLimit !== undefined ? { limit: form.options.scoreLimit } : {}), ...(form?.options?.timeLimit !== undefined ? { minutes: form.options.timeLimit / 60 } : {}) };
  const rules = Object.entries(changedOf(setup, game ?? {})).map(([id, v]) => [flagOf(ruleById(id)!), v] as const);
  const addon = game?.isPackage && game.script ? game.script : undefined;
  return {
    setup: {
      mode: form?.mode ?? game?.baseMode ?? setup.mode,
      map: setup.map,
      bots: [...setup.bots],
      difficulty: setup.difficulty,
      hour: setup.hour,
      weather: setup.weather,
      maxPlayers: draft.players,
      port,
      name: hostName(player),
      ...limits,
      ...(rules.length > 0 ? { rules: Object.fromEntries(rules) } : {}),
      // (Its scripts: the server finds them by name in the profile's addons/ — desktop/host.ts `hostArgs`.)
      ...(setup.scripts && setup.scripts.length > 0 ? { scripts: [...setup.scripts].slice(0, HOST_LIMITS.scripts) } : {}),
      ...(addon ? { addon } : {}),
      ...(addon && game?.hasCustomMap ? { customMap: true } : {}),
      upnp: draft.upnp !== false,
    },
  };
}

/** What stands beside the rows: before a game is hosted, what the host should know. */
export const HOST_NOTES: readonly { readonly title: string; readonly text: string }[] = [
  { title: "Windows will ask", text: "The first time, Windows asks whether the game's server may be reached through its firewall. Allow it, or friends cannot join." },
  { title: "Your address", text: "It is shown in the pause menu once the game is up. Friends on your network type it under Join a server; over the internet, the port must be forwarded to this PC on your router, TCP and UDP (TCP alone will do: the game then plays on it, less smoothly when the connection loses)." },
];
