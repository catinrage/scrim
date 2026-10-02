/**
 * The wire's dictionary (net/wire/index.ts has the format): the strings that
 * repeat — a field's name, an event's type, an item's id — travel as their
 * place in a list both ends hold, a byte or two each. Any other string
 * travels inline, so nothing depends on the list being complete: a field
 * added tomorrow goes inline until the list knows it.
 *
 * The list, in order (a word's first place is its place):
 *
 * 1. `WORDS` (net/wire/words.ts): what bot matches actually send, the most
 *    frequent first — the first 127 are one byte as a key, the first 32 one
 *    byte as a value. Made by `bun tools/wire-words.ts`;
 * 2. the patch's own keys (net/delta.ts);
 * 3. the state's field names: every table of sim/field-groups.ts, the entity
 *    kinds and their fields, the rules, a soldier at rest and a bot's mind;
 * 4. the events' types (sim/interest/event-classes.ts names them all), the
 *    registries' ids (items, statuses, teams …: sim/content), the modes.
 *
 * Beside the words it holds the **shapes** of the events: the fields an event
 * of each type usually has, so that such an event travels as its values
 * alone (`SHAPES`, made by the same tool; an event with other fields travels
 * with its keys).
 *
 * Its **hash** covers the list, the shapes, the format's version and whatever else both
 * ends must agree on to read each other (`salt`: how the state's counters
 * step — net/delta-steps.ts). It travels in the handshake; two ends whose
 * hashes differ are two builds, and say so instead of reading each other's
 * bytes as rubbish.
 *
 * Definitions and kinds a test adds (`test-` ids) are never in the list: it
 * is the same whatever a test registered before it was first asked for.
 */
import { idleCommand } from "../../sim/command";
import { CONTENT_REGISTRIES } from "../../sim/content";
import { ENTITY_EXTRA_GROUPS, ENTITY_GROUPS, ITEM_GROUPS, KIND_GROUPS, SOLDIER_GROUPS, STATE_GROUPS } from "../../sim/field-groups";
import { hashValue } from "../../sim/hash";
import { EVENT_RULES } from "../../sim/interest/event-classes";
import { TEST_PREFIX } from "../../sim/registry";
import { createSoldier, DEFAULT_RULES } from "../../sim/state";
import { modes } from "../../sim/teams/modes";
import { entityKinds } from "../../sim/world/kinds";
import { stepsSignature } from "../state-plan";
import { SHAPES, WORDS } from "./words";

/** The format's version: raised when the bytes of a value, a patch or a message change. (2: a numbered state's frame, and that of commands that say what is held.) */
export const FORMAT = 2;

export interface Dictionary {
  /** The words, by place. */
  readonly words: readonly string[];
  /** Each word's place. */
  readonly places: ReadonlyMap<string, number>;
  /** The fields an event of each type usually has, in their order: one that has exactly those travels without their keys (net/wire/messages.ts). */
  readonly shapes: ReadonlyMap<string, readonly string[]>;
  /** What both ends compare before they read each other (see the header). */
  readonly hash: number;
}

/** A dictionary of `words` (a word given twice keeps its first place); `salt`: what else its hash covers; `shapes`: the events' usual fields, by type. */
export function dictionaryOf(words: readonly string[], salt: unknown = null, shapes: Readonly<Record<string, readonly string[]>> = {}): Dictionary {
  const places = new Map<string, number>();
  const list: string[] = [];
  for (const word of words) {
    // (No word is `__proto__`: as a key it would set an object's prototype, and the reader refuses it.)
    if (typeof word !== "string" || word === "__proto__" || places.has(word)) continue;
    places.set(word, list.length);
    list.push(word);
  }
  return { words: list, places, shapes: new Map(Object.entries(shapes)), hash: hashValue({ format: FORMAT, words: list, salt, shapes }) };
}

/** A dictionary with no words: every string travels inline (what a message both builds must read is packed with: a refusal). */
export const NO_WORDS: Dictionary = dictionaryOf([]);

/** Every key of a plain value, at any depth, in the order met. */
function keysOf(value: unknown, into: string[]): void {
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, into);
    return;
  }
  for (const key in value) {
    into.push(key);
    keysOf((value as Record<string, unknown>)[key], into);
  }
}

const own = (id: string): boolean => !id.startsWith(TEST_PREFIX);

/** The strings the game's own tables name (see the header: 2 to 4), in a fixed order. */
export function tableWords(): string[] {
  const out: string[] = ["o", "d", "a", "n", "k", "l", "u", "s", "w", "id", "uid"];
  for (const table of [STATE_GROUPS, SOLDIER_GROUPS, ITEM_GROUPS, ENTITY_GROUPS, ENTITY_EXTRA_GROUPS]) out.push(...Object.keys(table));
  for (const kind in KIND_GROUPS) out.push(kind, ...Object.keys(KIND_GROUPS[kind]!));
  for (const kind in entityKinds()) if (own(kind)) out.push(kind);
  out.push(...Object.keys(DEFAULT_RULES));
  // A soldier at rest, a bot's mind in it, and a command: their own keys and those of what they hold.
  keysOf(createSoldier(0, { name: "", team: 0, x: 0, y: 0, isBot: true }), out);
  keysOf(idleCommand(), out);
  out.push(...Object.keys(EVENT_RULES));
  for (const registry of CONTENT_REGISTRIES) for (const def of registry.all) if (own(def.id)) out.push(def.id);
  for (const mode in modes()) if (own(mode)) out.push(mode);
  return out;
}

let made: Dictionary | null = null;

/** The game's dictionary (made at the first call: the registries are filled by then). */
export function dictionary(): Dictionary {
  return (made ??= dictionaryOf([...WORDS, ...tableWords()], stepsSignature(), SHAPES));
}
