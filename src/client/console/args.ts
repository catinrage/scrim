/**
 * What a command's argument is (docs/plan/milestones/shell.md SH.5): each
 * kind reads a word — an item by its id, a map, a number within its bounds —
 * or says why it is none, and says what it may be for the completion, drawn
 * from the game's own registries (the items, the vehicles, the maps, the
 * modes, the weathers, the settings, the match's soldiers and teams). A kind
 * is looked up by the name a definition gives (`ArgDef.type`); nothing here
 * knows a command.
 */
import { WEATHER_KINDS } from "../weather";
import { modeChoices } from "../looks/mode-huds";
import { BINDABLE, tokenLabel } from "../../core/bindings";
import { MAPS, mapSuits } from "../../maps";
import { ITEMS, VEHICLES } from "../../sim/content";
import { rosterOf } from "../../sim/interest/roster";
import { lengthText, TAPE_EXT } from "../../replay/header";
import { TEST_PREFIX } from "../../sim/registry";
import { modes } from "../../sim/teams/modes";
import { teamDef } from "../../sim/teams/teams";
import { familyOf } from "../../ui/give-picker";
import { offeredIn } from "../../sim/items/offered";
import { formatSetting, SETTINGS, settingById, type SettingDef } from "../config";
import { aliasedSetting } from "../config/defs-rules";
import { COMMANDS, offered, usageOf, type ArgDef, type ArgValue, type CommandDef } from "./defs";
import type { ConsoleEnv, Standing } from "./env";
import { BINDABLE_TOKENS, keyToken } from "./key-names";
import { numberOf } from "./parse";
import { bindingOf, choiceWord, variableOffered } from "./variables";
import { serverCandidates } from "./server-lines";

/** Something the completion offers. */
export interface Candidate {
  /** What is written into the line. */
  readonly value: string;
  /** What it is, beside it: an item's name, a variable's value now, a command's arguments. */
  readonly hint: string;
  /** A line more: a command's help, a variable's. */
  readonly help: string;
}

/** What a kind is told besides the word: the console's env, where the player stands, the command the argument is of. */
export interface ArgScope {
  readonly env: ConsoleEnv;
  readonly standing: Standing;
  readonly def?: CommandDef;
}

export type ArgRead = { readonly value: ArgValue } | { readonly error: string };

export interface ArgKind {
  /** A word of it, read — or why it is none. */
  read(text: string, scope: ArgScope, arg: ArgDef): ArgRead;
  /** What it may be, for the completion. Absent: anything (a number, text). */
  offer?(scope: ArgScope, arg: ArgDef): Candidate[];
}

const shipped = (id: string): boolean => !id.startsWith(TEST_PREFIX);
/** A name as it is compared: lower case, letters and digits alone ("AK-47" is "ak47"). */
const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A kind over a list of things with an id and a name: read by id, or by name; offered by id, its name beside it. */
function listed<T extends { readonly id: string; readonly name: string }>(what: string, all: (scope: ArgScope) => readonly T[], help: (t: T) => string = () => ""): ArgKind {
  return {
    read(text, scope) {
      const list = all(scope);
      const hit = list.find((t) => t.id === text) ?? list.find((t) => t.id === text.toLowerCase()) ?? list.find((t) => plain(t.name) === plain(text));
      return hit ? { value: hit.id } : { error: `"${text}" is no ${what}.` };
    },
    offer: (scope) =>
      all(scope)
        .filter((t) => shipped(t.id))
        .map((t) => ({ value: t.id, hint: t.name, help: help(t) })),
  };
}

/** The variables offered where the player stands, each with its value now (on a server, its own `mp.*` stand for the page's: the server's are listed). */
export function variableCandidates(scope: ArgScope): Candidate[] {
  const server = new Set(serverCandidates(scope.standing).map((c) => c.value));
  return SETTINGS.all.filter((d) => shipped(d.id) && variableOffered(d, scope.standing) && !server.has(d.id)).map((d) => ({ value: d.id, hint: formatSetting(d, scope.env.settings.get(d.id)), help: d.help }));
}

/** The commands offered where the player stands, each with its arguments — on a server, its own too (client/console/server-lines.ts). */
export function commandCandidates(scope: ArgScope): Candidate[] {
  const own = COMMANDS.all.filter((d) => shipped(d.id) && offered(d, scope.standing)).map((d) => ({ value: d.id, hint: usageOf(d).slice(d.id.length).trim(), help: d.help }));
  const server = serverCandidates(scope.standing);
  if (server.length === 0) return own;
  const names = new Set(server.map((c) => c.value));
  return [...own.filter((c) => !names.has(c.value)), ...server];
}

/** What a variable may be set to, for the completion: a switch's words, a choice's, an hour's names, the keys by name. */
export function valueCandidates(def: SettingDef): Candidate[] {
  const usual: Candidate = { value: "default", hint: formatSetting(def, def.default), help: "What it is until it is set." };
  switch (def.type) {
    case "toggle":
      return [{ value: "on", hint: "", help: "" }, { value: "off", hint: "", help: "" }, { value: "toggle", hint: "", help: "The other of the two." }, usual];
    case "choice":
      return [...(def.choices ?? []).map((c) => ({ value: choiceWord(c), hint: c.label === choiceWord(c) ? "" : c.label, help: "" })), usual];
    case "range":
      return def.format === "hour" ? [{ value: "noon", hint: "12:00", help: "" }, { value: "golden", hint: "18:00", help: "" }, { value: "night", hint: "00:00", help: "" }, usual] : [usual];
    case "key":
      return [...BINDABLE_TOKENS.map((t) => ({ value: t, hint: tokenLabel(t), help: "" })), { value: "none", hint: "", help: "No key at all." }, usual];
    case "text":
    case "binds":
      return [usual];
  }
}

/** The teams in play in the match, by index: each team's id, and its name. */
const teamsOf = (scope: ArgScope): { readonly id: string; readonly name: string }[] => {
  const st = scope.standing.match?.sim.state;
  return st ? st.teams.map((_, t) => ({ id: teamDef(st, t).id, name: teamDef(st, t).name })) : [];
};

export const ARG_KINDS: Readonly<Record<string, ArgKind>> = {
  /** Anything. */
  text: { read: (text) => ({ value: text }) },
  number: {
    read(text, _scope, arg) {
      const n = numberOf(text);
      if (n === null) return { error: `${arg.name} is a number: "${text}" is none.` };
      if ((arg.min !== undefined && n < arg.min) || (arg.max !== undefined && n > arg.max)) return { error: `${arg.name} is ${arg.min ?? "anything"} to ${arg.max ?? "anything"}: ${text} is out of it.` };
      return { value: n };
    },
  },
  /** One of the definition's own words. */
  word: {
    read(text, _scope, arg) {
      const hit = arg.choices?.find((c) => c === text.toLowerCase());
      return hit ? { value: hit } : { error: `${arg.name} is ${(arg.choices ?? []).join(", ")}: not "${text}".` };
    },
    offer: (_scope, arg) => (arg.choices ?? []).map((c) => ({ value: c, hint: "", help: "" })),
  },
  // (An item's family is the Give group's: ui/give-picker.ts.)
  // (Not one the match's mode leaves out: body armour in Strike — sim/items/offered.ts.)
  item: listed(
    "item",
    (scope) => ITEMS.all.filter((d) => !d.tags.includes("mounted") && offeredIn(d, scope.standing.match?.sim.state.mode.id)),
    (d) => familyOf(d),
  ),
  vehicle: listed("vehicle", () => VEHICLES.all),
  /** A map: offered, those the match's mode is played on (every one where no match is). */
  map: {
    ...listed("map", () => MAPS),
    offer(scope) {
      const mode = scope.standing.match?.sim.state.mode.id;
      return MAPS.filter((m) => shipped(m.id) && (mode === undefined || mapSuits(m, mode))).map((m) => ({ value: m.id, hint: m.name, help: "" }));
    },
  },
  /** A game mode: any the sim knows; offered, those a page can play. */
  mode: {
    read(text) {
      const all = modes();
      const id = Object.keys(all).find((m) => m === text.toLowerCase()) ?? Object.keys(all).find((m) => plain(all[m]!.name) === plain(text));
      return id ? { value: id } : { error: `"${text}" is no game mode.` };
    },
    offer: () => modeChoices().map((m) => ({ value: m.id, hint: m.name, help: "" })),
  },
  weather: {
    read(text) {
      const kind = WEATHER_KINDS.find((k) => k === text.toLowerCase());
      return kind ? { value: kind } : { error: `"${text}" is no weather: ${WEATHER_KINDS.join(", ")}.` };
    },
    offer: () => WEATHER_KINDS.map((k) => ({ value: k, hint: "", help: "" })),
  },
  /** A command or a variable, by name (`help`). */
  name: {
    read: (text) => (COMMANDS.has(text.toLowerCase()) || settingById(text.toLowerCase()) ? { value: text.toLowerCase() } : { error: `"${text}" is no command and no variable.` }),
    offer: (scope) => [...commandCandidates(scope), ...variableCandidates(scope)],
  },
  /** A variable (a setting's id, or a rule's CS name: mp_forcecamera), offered where the player stands: its id. */
  variable: {
    read(text, scope) {
      const def = settingById(text.toLowerCase()) ?? aliasedSetting(text.toLowerCase());
      return def && variableOffered(def, scope.standing) ? { value: def.id } : { error: `"${text}" is no variable.` };
    },
    offer: (scope) => variableCandidates(scope),
  },
  /** A value of the command's own setting (`CommandDef.setting`), as it is written: the setting reads it. */
  value: {
    read: (text) => ({ value: text }),
    offer(scope) {
      const def = scope.def?.setting ? settingById(scope.def.setting) : undefined;
      return def ? valueCandidates(def) : [];
    },
  },
  /** A soldier of the match, by name or number ("me": the player's; "home": the one it joined as): its id. */
  soldier: {
    read(text, scope) {
      const match = scope.standing.match;
      if (!match) return { error: "No match is being played." };
      const word = text.toLowerCase();
      if (word === "me") return { value: match.localId };
      if (word === "home") return { value: match.homeId ?? match.localId };
      const rows = rosterOf(match.sim.state);
      const n = numberOf(text);
      const hit = rows.find((r) => r.name.toLowerCase() === word) ?? (n === null ? undefined : rows.find((r) => r.id === n));
      return hit ? { value: hit.id } : { error: `"${text}" is nobody in the match.` };
    },
    offer(scope) {
      const match = scope.standing.match;
      if (!match) return [];
      const st = match.sim.state;
      const home: Candidate = { value: "home", hint: "", help: "Back to your own soldier." };
      return [...rosterOf(st).filter((r) => r.id !== match.localId).map((r) => ({ value: r.name, hint: teamDef(st, r.team).name, help: r.isBot ? "A bot." : "" })), home];
    },
  },
  /** A team in play, by its id or its name: its index. */
  team: {
    read(text, scope) {
      const teams = teamsOf(scope);
      const at = teams.findIndex((t) => t.id === text.toLowerCase() || plain(t.name) === plain(text));
      return at >= 0 ? { value: at } : { error: `"${text}" is no team in play${teams.length > 0 ? `: ${teams.map((t) => t.id).join(", ")}` : ""}.` };
    },
    offer: (scope) => teamsOf(scope).map((t) => ({ value: t.id, hint: t.name, help: "" })),
  },
  /** A side to play for (the team menu's `jointeam`): a team in play by its id, its name or its place (1, 2 …), or auto (0): its index, or -1. */
  joinTeam: {
    read(text, scope, arg) {
      const word = text.toLowerCase();
      if (word === "auto" || word === "0") return { value: -1 };
      if (!/^\d+$/.test(word)) return ARG_KINDS.team!.read(text, scope, arg);
      const n = Number(word);
      const teams = teamsOf(scope).length;
      return n <= teams ? { value: n - 1 } : { error: `${arg.name} is auto (0), or a side by its place (1 to ${teams}), its name or its id: ${text} is none.` };
    },
    offer: (scope) => [{ value: "auto", hint: "", help: "The side with fewer players." }, ...teamsOf(scope).map((t) => ({ value: t.id, hint: t.name, help: "" }))],
  },
  /** A team in play — or a count for every team, as the page's address writes it ("2v3"): the team's index, or that text. */
  side: {
    read: (text, scope, arg) => (/^\d+(?:v\d+)*$/.test(text) ? { value: text } : ARG_KINDS.team!.read(text, scope, arg)),
    offer: (scope) => teamsOf(scope).map((t) => ({ value: t.id, hint: t.name, help: "" })),
  },
  /** An action a player may bind. */
  action: {
    read(text) {
      const hit = BINDABLE.find((a) => a.toLowerCase() === text.toLowerCase()) ?? BINDABLE.find((a) => plain(settingById(bindingOf(a))?.label ?? "") === plain(text));
      return hit ? { value: hit } : { error: `"${text}" is no action a key can be bound to.` };
    },
    offer: (scope) => BINDABLE.map((a) => ({ value: a, hint: settingById(bindingOf(a))?.label ?? "", help: formatSetting(SETTINGS.get(bindingOf(a)), scope.env.settings.get(bindingOf(a))) })),
  },
  /** What a key is bound to (`bind`): an action, or a console line — read as it is written; offered, the actions and the commands. */
  bound: {
    read: (text) => ({ value: text }),
    offer: (scope, arg) => [...ARG_KINDS.action!.offer!(scope, arg), ...commandCandidates(scope)],
  },
  /** A key, a mouse button, a notch of the wheel or a gamepad's button, by name: its token. */
  key: {
    read(text) {
      const token = keyToken(text);
      return token ? { value: token } : { error: `"${text}" is no key, button or wheel notch a player may bind.` };
    },
    offer: () => BINDABLE_TOKENS.map((t) => ({ value: t, hint: tokenLabel(t), help: "" })),
  },
  /** A replay of the player's store, by its file's name without the extension (as the store last listed them) — or a replay file's address. */
  tape: {
    read: (text) => ({ value: text }),
    offer: (scope) => (scope.env.replays?.known ?? []).map((e) => ({ value: e.name.slice(0, -TAPE_EXT.length), hint: `${e.header.modeName} · ${e.header.mapName}`, help: `${lengthText(e.header.steps)}${e.header.result ? ` · ${e.header.result}` : ""}` })),
  },
};

/** The kind of `arg` (an unknown type reads as text). */
export const kindOf = (arg: ArgDef): ArgKind => ARG_KINDS[arg.type] ?? ARG_KINDS.text!;
