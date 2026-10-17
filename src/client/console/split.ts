/**
 * A console line as the commands it holds, CS's way: `say hi; spectate` is
 * two — a `;` outside quotes ends one and begins the next, so
 * `bind f "say hi; spectate"` is one (its quoted word keeps the `;`). Quotes
 * are read as the line's words read them (server/admin/words.ts): a quote
 * opens a word only where a word begins, a backslash in double quotes keeps
 * the quote after it. An empty command (`;;`) is none.
 *
 * Pure.
 */

const SPACE = /\s/;

/** The commands of `line`, each trimmed, in order (none: []). */
export function splitCommands(line: string): string[] {
  const out: string[] = [];
  let from = 0;
  let i = 0;
  // A word begins here: after the line's start, a space or a `;`.
  let atWord = true;
  while (i < line.length) {
    const ch = line[i]!;
    if (ch === ";") {
      out.push(line.slice(from, i));
      from = ++i;
      atWord = true;
    } else if (SPACE.test(ch)) {
      i++;
      atWord = true;
    } else if (atWord && (ch === '"' || ch === "'")) {
      i++;
      while (i < line.length && line[i] !== ch) i += ch === '"' && line[i] === "\\" && (line[i + 1] === '"' || line[i + 1] === "\\") ? 2 : 1;
      // (Past the closing quote, which ends the word; an unclosed one runs to the end, as the words read it.)
      i++;
      atWord = true;
    } else {
      i++;
      atWord = false;
    }
  }
  out.push(line.slice(from));
  return out.map((c) => c.trim()).filter((c) => c !== "");
}
