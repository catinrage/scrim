/**
 * A console's line, as words (docs/plan/milestones/shell.md SH.5; M9): every
 * console of the game reads its lines so — the page's (client/console), the
 * server's own and its operator's (server/admin/) — so a line typed in one
 * means the same in another. What the player typed is cut at its spaces — a word in quotes ("Dust Yard", 'a b')
 * is one word — and every word remembers where it stands in the line, so the
 * completion knows which one the caret is in and what to put in its place.
 *
 * Quotes, as the consoles of games read them: a quote opens a word only
 * where a word begins, and its closing quote ends the word (what follows it
 * is the next); inside a word a quote is a letter like any other (O'Neil).
 * In double quotes a backslash keeps a quote or a backslash after it as it
 * is, and before anything else is itself ("C:\tapes\a.json" reads as it is
 * written); single quotes take everything as it is.
 *
 * Pure: no registry is asked here. Whether the first word is a command or a
 * variable is the console's to say (client/console/core.ts, server/admin/),
 * and what a word means as an argument is its type's (client/console/args.ts).
 */

export interface Word {
  /** The word as it reads: its quotes taken off, its escapes resolved. */
  readonly text: string;
  /** Where it stands in the line, its quotes included: [start, end). */
  readonly start: number;
  readonly end: number;
  /** It was written in quotes: it is text, whatever it looks like. */
  readonly quoted: boolean;
}

export interface ParsedLine {
  readonly words: readonly Word[];
  /** A quote was opened and never closed: the last word runs to the line's end. */
  readonly open: boolean;
}

const SPACE = /\s/;

/** `line` as words (see the header). */
export function parseLine(line: string): ParsedLine {
  const words: Word[] = [];
  let open = false;
  let i = 0;
  while (i < line.length) {
    if (SPACE.test(line[i]!)) {
      i++;
      continue;
    }
    const start = i;
    const quote = line[i] === '"' || line[i] === "'" ? line[i]! : "";
    let text = "";
    if (quote) {
      i++;
      let closed = false;
      while (i < line.length) {
        const ch = line[i]!;
        if (ch === "\\" && quote === '"' && (line[i + 1] === '"' || line[i + 1] === "\\")) {
          text += line[i + 1]!;
          i += 2;
        } else if (ch === quote) {
          closed = true;
          i++;
          break;
        } else {
          text += ch;
          i++;
        }
      }
      open = !closed;
    } else {
      while (i < line.length && !SPACE.test(line[i]!)) text += line[i++]!;
    }
    words.push({ text, start, end: i, quoted: quote !== "" });
  }
  return { words, open };
}

const NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

/** The number a word writes ("12", "-0.5", ".25"), or null: it is not one (a word in quotes never is). */
export function numberOf(word: Pick<Word, "text" | "quoted"> | string): number | null {
  const text = typeof word === "string" ? word : word.quoted ? "" : word.text;
  return NUMBER.test(text) ? Number(text) : null;
}

/** `text` as it is written into a line so that it reads back as one word: in quotes when it has a space or a quote in it. */
export function quoteWord(text: string): string {
  if (text !== "" && !/[\s"']/.test(text)) return text;
  return `"${text.replace(/[\\"]/g, "\\$&")}"`;
}

/** Which word of a line the caret is in, and what of the line is in front of it. */
export interface CaretWord {
  /** Its place among the words: 0 the name, 1 the first argument … (the words in front of it are `before`). */
  readonly index: number;
  /** What is typed of it so far (to the caret), read as the parser reads it. */
  readonly typed: string;
  /** The part of the line it takes: what a completion replaces, [start, end). */
  readonly start: number;
  readonly end: number;
  /** The words in front of it. */
  readonly before: readonly Word[];
}

/**
 * The word the caret (`caret`: a place in `line`, 0..length) is in or at the end of — or, where it stands after a
 * space, a new empty word there.
 */
export function wordAtCaret(line: string, caret: number): CaretWord {
  const at = Math.max(0, Math.min(line.length, caret));
  const { words, open } = parseLine(line);
  for (let i = 0; i < words.length; i++) {
    const w = words[i]!;
    if (at < w.start) break;
    // (Past the closing quote of a word in quotes the caret has left it: what is typed there is the next word.)
    const closed = w.quoted && !(open && i === words.length - 1);
    if (at > w.end || (at === w.end && closed)) continue;
    // What is in front of the caret, read as a word of its own (a quote left open by the cut is taken off).
    const typed = parseLine(line.slice(w.start, at)).words[0]?.text ?? "";
    return { index: i, typed, start: w.start, end: w.end, before: words.slice(0, i) };
  }
  const before = words.filter((w) => w.end <= at);
  return { index: before.length, typed: "", start: at, end: at, before };
}
