/**
 * The console's line as words (src/client/console/parse.ts; shell.md SH.5):
 * spaces cut it, quotes keep a word whole, a number is a number only where
 * it is written as one, and the caret's word is the one a completion fills.
 */
import { describe, expect, test } from "bun:test";
import { numberOf, parseLine, quoteWord, wordAtCaret } from "../src/client/console/parse";

const texts = (line: string): string[] => parseLine(line).words.map((w) => w.text);

describe("the line parser", () => {
  test("a line is cut at its spaces, however many", () => {
    expect(texts("give ak47")).toEqual(["give", "ak47"]);
    expect(texts("  bots   2v3  ")).toEqual(["bots", "2v3"]);
    expect(texts("")).toEqual([]);
    expect(texts("   ")).toEqual([]);
  });

  test("a word in quotes is one word, its quotes taken off; a backslash in double quotes keeps a quote or a backslash, and is itself before anything else", () => {
    expect(texts('map "Dust Yard"')).toEqual(["map", "Dust Yard"]);
    expect(texts("map 'Dust Yard' x")).toEqual(["map", "Dust Yard", "x"]);
    expect(texts('find "a \\"b\\" c"')).toEqual(["find", 'a "b" c']);
    expect(texts('find "a \\\\ b"')).toEqual(["find", "a \\ b"]);
    expect(texts('say ""')).toEqual(["say", ""]);
    // A path keeps its backslashes, in double quotes as in single ones (which take everything as it is).
    expect(texts('replay "C:\\tapes\\a b.json"')).toEqual(["replay", "C:\\tapes\\a b.json"]);
    expect(texts("find 'a\\b'")).toEqual(["find", "a\\b"]);
  });

  test("a quote opens a word only where a word begins, and its closing quote ends the word; inside a word it is a letter like any other", () => {
    // (As the consoles of games read a line: what follows a closing quote is the next word.)
    expect(texts('give "ak47"x')).toEqual(["give", "ak47", "x"]);
    expect(texts('give "ak47""awp"')).toEqual(["give", "ak47", "awp"]);
    expect(texts("control O'Neil it's")).toEqual(["control", "O'Neil", "it's"]);
    expect(parseLine("control O'Neil").open).toBe(false);
  });

  test("every word knows where it stands and whether it was quoted; a quote left open is said", () => {
    const line = 'map "Dust Yard" 2';
    const parsed = parseLine(line);
    expect(parsed.words.map((w) => [line.slice(w.start, w.end), w.quoted])).toEqual([
      ["map", false],
      ['"Dust Yard"', true],
      ["2", false],
    ]);
    expect(parsed.open).toBe(false);
    const open = parseLine('map "Dust Ya');
    expect([open.open, open.words.map((w) => w.text)]).toEqual([true, ["map", "Dust Ya"]]);
  });

  test("a number is one as it is written — never a word in quotes, never a word that only starts as one", () => {
    expect(["12", "-0.5", ".25", "+3", "7."].map((t) => numberOf(t))).toEqual([12, -0.5, 0.25, 3, 7]);
    expect(["", "1e3", "0x10", "12px", "1.2.3", "one", "-", "."].map((t) => numberOf(t))).toEqual([null, null, null, null, null, null, null, null]);
    const [plain, quoted] = parseLine('5 "5"').words;
    expect([numberOf(plain!), numberOf(quoted!)]).toEqual([5, null]);
  });

  test("a word is written back so that it reads as one word again", () => {
    expect(["ak47", "Dust Yard", 'a "b"', "", "it's"].map(quoteWord)).toEqual(["ak47", '"Dust Yard"', '"a \\"b\\""', '""', '"it\'s"']);
    for (const text of ["ak47", "Dust Yard", 'a "b" \\ c', "it's", ""]) expect(texts(`x ${quoteWord(text)}`)).toEqual(["x", text]);
  });
});

describe("the caret's word", () => {
  const at = (line: string, caret = line.length): [number, string, string, string[]] => {
    const w = wordAtCaret(line, caret);
    return [w.index, w.typed, line.slice(w.start, w.end), w.before.map((b) => b.text)];
  };

  test("at the end of a word, it is that word; after a space, a new one", () => {
    expect(at("gi")).toEqual([0, "gi", "gi", []]);
    expect(at("give ak")).toEqual([1, "ak", "ak", ["give"]]);
    expect(at("give ")).toEqual([1, "", "", ["give"]]);
    expect(at("")).toEqual([0, "", "", []]);
  });

  test("inside a word, what is typed is what stands in front of the caret, and the whole word is replaced", () => {
    expect(at("give ak47 now", 7)).toEqual([1, "ak", "ak47", ["give"]]);
    expect(at("give ak47", 2)).toEqual([0, "gi", "give", []]);
    // Between two words, in the gap: a new word there.
    expect(at("give  ak47", 5)).toEqual([1, "", "", ["give"]]);
  });

  test("an open quote is the word being typed; past a closed one the caret has left it", () => {
    expect(at('map "Dust Ya')).toEqual([1, "Dust Ya", '"Dust Ya', ["map"]]);
    expect(at('map "Dust Yard"')).toEqual([2, "", "", ["map", "Dust Yard"]]);
    expect(at('map "Dust Yard"', 9)).toEqual([1, "Dust", '"Dust Yard"', ["map"]]);
  });
});
