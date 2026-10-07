/**
 * The names of the server's console (src/server/admin/defs.ts): every command and variable by each name it answers to,
 * and the nearest of them to a word that names nothing (a CS habit spelt another way: `mp_friendly_fire`, `hostnme`).
 */
import { ADMIN_COMMANDS, adminVariables, namesOf, shippedAdmin } from "../../src/server/admin/defs";

/** The longest word a name is looked for near (no name of the console's is longer). */
const NAME_MOST = 40;

/** How many letters apart two words are (insertions, deletions, changes). */
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let last = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const was = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = was;
    }
  }
  return row[b.length]!;
}

/** Every name the console answers to that `operator` (or a guest) may use, each once. */
export function consoleNames(operator: boolean): string[] {
  const out = new Set<string>();
  for (const d of ADMIN_COMMANDS.all) if (shippedAdmin(d) && (operator || d.may === "anyone")) for (const n of namesOf(d)) out.add(n);
  if (operator) for (const v of adminVariables()) if (shippedAdmin(v)) for (const n of namesOf(v)) out.add(n);
  return [...out];
}

/** The name nearest to `word` (at most a third of its letters off), or null: none is near. */
export function nearestName(word: string, operator: boolean): string | null {
  const w = word.toLowerCase();
  // (No name is long: a long word is near none, and is not spelt against every one.)
  if (w.length > NAME_MOST) return null;
  let best: string | null = null;
  let bestD = Math.max(2, Math.floor(w.length / 3)) + 1;
  for (const name of consoleNames(operator)) {
    // (A word the name starts with, or the name it starts with, is nearer than any spelling.)
    const d = name.startsWith(w) || w.startsWith(name) ? 1 : distance(w, name);
    if (d < bestD) {
      best = name;
      bestD = d;
    }
  }
  return best;
}
