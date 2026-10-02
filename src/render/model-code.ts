/**
 * A model part's code (the model atlas, render/model-atlas.ts): what kind of part it is, as two whole numbers in the
 * floats of its last texel. Word A (P4.x): its shape, animation and flags — what the shader's loop needs to move the
 * ray and to tell whether it meets the part at all; word B (P4.w): its material, surface pattern and custom part —
 * what it needs of a part the ray may meet. (The first atlas's one word was read in that order too; the fields are
 * kept so on purpose: see render/glsl/model.ts.) Every field has its own bits (CODE), wide enough for the tables to
 * grow for a long time, and a word keeps under 2^WORD_BITS: a float holds it exactly, and so does the `int(x + 0.5)`
 * the shader reads it with.
 *
 * Nothing overflows in silence. A value its field cannot hold throws where the atlas is packed, naming the model, the
 * part, the field and its limit; a table (SHAPE, ANIM, DETAIL, PART_FLAG) that outgrew its field throws too, before
 * any part uses its new entry. The shader's readers (CODE_GLSL) are generated from the same table, so the two cannot
 * drift.
 */
import { ANIM, DETAIL, PART_FLAG, SHAPE } from "../client/looks/model-types";

/** The bits of a float that hold a whole number and still do after + 0.5 (below 2^23 a float steps by a half or less). */
export const WORD_BITS = 23;

/** Each field: the word it is in (0: P4.x, 1: P4.w), its lowest bit and how many bits it has. */
export const CODE = {
  shape: { word: 0, shift: 0, bits: 5 },
  anim: { word: 0, shift: 5, bits: 7 },
  flags: { word: 0, shift: 12, bits: 10 },
  material: { word: 1, shift: 0, bits: 12 },
  detail: { word: 1, shift: 12, bits: 6 },
  custom: { word: 1, shift: 18, bits: 5 },
} as const;
export type CodeField = keyof typeof CODE;
export type CodeValues = Readonly<Record<CodeField, number>>;

const FIELDS = Object.keys(CODE) as CodeField[];

/** The largest value field `f` holds. */
export const fieldMax = (f: CodeField): number => 2 ** CODE[f].bits - 1;

/** What is wrong with the layout itself (fields overlapping, a word past WORD_BITS), or null. */
export function codeLayoutProblem(layout: Readonly<Record<string, { word: number; shift: number; bits: number }>> = CODE): string | null {
  for (const word of [0, 1]) {
    let next = 0;
    for (const [name, f] of Object.entries(layout).filter(([, f]) => f.word === word).sort(([, a], [, b]) => a.shift - b.shift)) {
      if (f.shift < next) return `field "${name}" overlaps the one below it in word ${word}`;
      next = f.shift + f.bits;
    }
    if (next > WORD_BITS) return `word ${word} is ${next} bits (a float holds ${WORD_BITS})`;
  }
  return null;
}

/**
 * The two words of a part's code. `where` names the model and the part ("model \"quad\" part 12"): a value that is
 * not a whole number its field holds throws with it, the field and the limit.
 */
export function packCode(v: CodeValues, where: string): [number, number] {
  const words: [number, number] = [0, 0];
  for (const name of FIELDS) {
    const f = CODE[name];
    const x = v[name];
    if (!Number.isInteger(x) || x < 0 || x > fieldMax(name)) throw new Error(`${where}: ${name} ${x} does not fit its ${f.bits} bits (0 to ${fieldMax(name)})`);
    words[f.word] += x * 2 ** f.shift;
  }
  return words;
}

/** The fields of a part's two code words (what the shader's readers give). */
export function unpackCode(a: number, b: number): CodeValues {
  const words = [a, b];
  return Object.fromEntries(FIELDS.map((name) => [name, Math.floor(words[CODE[name].word]! / 2 ** CODE[name].shift) % 2 ** CODE[name].bits])) as Record<CodeField, number>;
}

/** A table's use of its field: how many codes it has of the codes the field holds (the flags: bits), and its highest number. */
export interface TableUse {
  readonly what: CodeField;
  readonly used: number;
  readonly limit: number;
  readonly top: number;
}

/** The tables whose numbers a part's code carries (client/looks/model-types.ts). */
export interface CodeTables {
  readonly shape: Readonly<Record<string, number>>;
  readonly anim: Readonly<Record<string, number>>;
  readonly detail: Readonly<Record<string, number>>;
  readonly flags: Readonly<Record<string, number>>;
}
const TABLES: CodeTables = { shape: SHAPE, anim: ANIM, detail: DETAIL, flags: PART_FLAG };

/**
 * How full each table is: the codes it has of the ones its field holds (a code is free whatever its number: the
 * shapes' "custom" is 15, and 6 to 14 are still to give out). `customParts`: the custom part numbers the GLSL knows
 * (render/model-atlas.ts CUSTOM_PARTS); `tables`: the game's own, unless a test brings others.
 */
export function codeUse(customParts: number, tables: CodeTables = TABLES): TableUse[] {
  const of = (what: CodeField, table: Readonly<Record<string, number>>): TableUse => ({ what, used: Object.keys(table).length, limit: fieldMax(what) + 1, top: Math.max(...Object.values(table)) });
  const flags = Object.values(tables.flags);
  return [
    of("shape", tables.shape),
    of("anim", tables.anim),
    of("detail", tables.detail),
    // 0 is "none": the numbers 1..customParts.
    { what: "custom", used: customParts + 1, limit: fieldMax("custom") + 1, top: customParts },
    { what: "flags", used: flags.length, limit: CODE.flags.bits, top: flags.reduce((all, bit) => all | bit, 0) },
  ];
}

/** Throws when the layout is broken or a table has a number its field cannot hold (see the header). */
export function assertCodeTables(customParts: number, tables: CodeTables = TABLES): void {
  const bad = codeLayoutProblem();
  if (bad) throw new Error(`the model atlas's part code: ${bad}`);
  for (const u of codeUse(customParts, tables)) {
    if (u.top > fieldMax(u.what)) throw new Error(`the model atlas's part code: the ${u.what} table reaches ${u.top}, its field's ${CODE[u.what].bits} bits hold 0 to ${fieldMax(u.what)} (render/model-code.ts CODE)`);
  }
}

/** The shader's readers, one a field: `P_ANIM(a)` of word A, `P_MATERIAL(b)` of word B (ints). */
export const CODE_GLSL: string = FIELDS.map((name) => {
  const f = CODE[name];
  const word = f.word === 0 ? "a" : "b";
  const shifted = f.shift === 0 ? `(${word})` : `((${word}) >> ${f.shift})`;
  // The field at the top of its word needs no mask: the packer keeps the word under 2^WORD_BITS.
  const top = !FIELDS.some((o) => CODE[o].word === f.word && CODE[o].shift > f.shift);
  return `#define P_${name.toUpperCase()}(${word}) ${top ? shifted : `(${shifted} & ${fieldMax(name)})`}`;
}).join("\n");
