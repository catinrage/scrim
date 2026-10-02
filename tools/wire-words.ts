/**
 * The head of the wire's dictionary (src/net/wire/words.ts), made from what
 * bot matches actually send: every string that travels after the hello — a
 * field's name in a patch, an event's type and its fields' names, an item's
 * id — counted over a match in every mode, each client sent what its player
 * may know. The words that are sent most come first:
 *
 * - the first 32 are one byte where a value is a string (a tag of their own):
 *   the strings most sent as values;
 * - the first 127 are one byte as a key: after those 32, the keys most sent;
 * - then everything else sent more than a few times, the most sent first.
 *
 *   bun tools/wire-words.ts            # prints what would change
 *   bun tools/wire-words.ts --write    # writes src/net/wire/words.ts
 *
 * A definition's id (an item's, a status's) is left out — the dictionary has
 * those from the registries themselves — and so is a word sent only a few
 * times. The dictionary's hash changes with the list: both ends of a link are
 * of one build anyway. A word missing from it still travels
 * (net/wire/dictionary.ts).
 */
import { dictionaryOf, NO_WORDS, packInto, Packer, Writer } from "../src/net/wire";
import { CONTENT_REGISTRIES } from "../src/sim/content";
import { SHORT_WORDS } from "../src/net/wire/values";
import { SHAPES, WORDS } from "../src/net/wire/words";
import { MATCHES, play, TDM_5V5 } from "../tests/wire-matches";

const keys = new Map<string, number>();
const values = new Map<string, number>();
const bump = (into: Map<string, number>, word: string): void => void into.set(word, (into.get(word) ?? 0) + 1);

/** The wire's own packer, counting every string it is asked to write: as a key (an event's type is written as one), as a value. */
class Counting extends Packer {
  override key(k: string): void {
    bump(keys, k);
    super.key(k);
  }

  override string(s: string): void {
    bump(values, s);
    super.string(s);
  }
}

/** Every event sent, by its type and the keys its fields came in. */
const shapes = new Map<string, Map<string, number>>();

const none = dictionaryOf([]);
const writer = new Writer();
const packer = new Counting(writer, none);
const bare = new Packer(writer, NO_WORDS);

for (const match of [...MATCHES, { name: "a team deathmatch, 5 v 5", recipe: TDM_5V5, seconds: 30 }]) {
  const drive = "drive" in match ? match.drive : undefined;
  const played = play(match.recipe, {
    ...(drive ? { drive } : {}),
    // (Everything after the hello: what a match sends all along.)
    onDown: (_seat, m) => {
      if (m.t !== "hello") packInto(packer, bare, none, m);
      if (m.t !== "state") return;
      for (const e of m.events) {
        let of = shapes.get(e.type);
        if (!of) shapes.set(e.type, (of = new Map()));
        bump(of, Object.keys(e.payload).join(","));
      }
    },
    onUp: (_seat, m) => packInto(packer, bare, none, m),
  });
  played.run(match.seconds * 64);
}

/** Sent fewer times than this over the matches, a word is left to the tables or to travel inline. */
const LEAST = 8;
/**
 * What a registry names (an item's id, a status's, a team's) is never written into the list: no code outside the
 * content names a definition (tests/looks-lint.test.ts). The dictionary has those from the registries themselves.
 */
const defined = new Set<string>();
for (const registry of CONTENT_REGISTRIES) for (const def of registry.all) defined.add(def.id);
/** A name (a bot's, a player's) is data too, not vocabulary. */
const named = (word: string): boolean => /^[A-Z]/.test(word);
const byCount = (m: Map<string, number>): string[] => [...m].filter(([word, n]) => n >= LEAST && !defined.has(word) && !named(word)).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([word]) => word);

const short = byCount(values).slice(0, SHORT_WORDS);
const taken = new Set(short);
const hot = byCount(keys).filter((w) => !taken.has(w));
for (const w of hot) taken.add(w);
const total = new Map<string, number>();
for (const [w, n] of keys) total.set(w, n);
for (const [w, n] of values) total.set(w, (total.get(w) ?? 0) + n);
const rest = byCount(total).filter((w) => !taken.has(w));
const words = [...short, ...hot, ...rest];

// An event's usual fields: the keys most of its type came with (a type sent seldom, or with no usual keys, has none).
const usual: Record<string, string[]> = {};
for (const [type, of] of [...shapes].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
  const total = [...of.values()].reduce((a, b) => a + b, 0);
  const [keys, n] = [...of].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]!;
  if (total >= LEAST && n * 2 > total && keys !== "") usual[type] = keys.split(",");
}

const same = words.length === WORDS.length && words.every((w, i) => w === WORDS[i]) && JSON.stringify(usual) === JSON.stringify(SHAPES);
console.log(`${words.length} words (${short.length} most sent as values, ${hot.length} as keys, ${rest.length} more), ${Object.keys(usual).length} events' usual fields; the list ${same ? "is as it stands" : "differs from src/net/wire/words.ts"}`);
if (process.argv.includes("--write") && !same) {
  const path = `${import.meta.dir}/../src/net/wire/words.ts`;
  const text = await Bun.file(path).text();
  const at = text.indexOf("export const WORDS");
  if (at < 0) throw new Error("src/net/wire/words.ts has no WORDS to replace");
  const lines: string[] = [];
  for (let i = 0; i < words.length; i += 12) lines.push(`  ${words.slice(i, i + 12).map((w) => JSON.stringify(w)).join(", ")},`);
  const shaped = Object.entries(usual).map(([type, keys]) => `  ${/^[a-zA-Z_$][\w$]*$/.test(type) ? type : JSON.stringify(type)}: [${keys.map((k) => JSON.stringify(k)).join(", ")}],`);
  await Bun.write(path, `${text.slice(0, at)}export const WORDS: readonly string[] = [\n${lines.join("\n")}\n];\n\nexport const SHAPES: Readonly<Record<string, readonly string[]>> = {\n${shaped.join("\n")}\n};\n`);
  console.log("written");
}
