/**
 * Where a shader's cost for FXC is (tools/glsl-cost.ts: every call a copy of its function, every token weighted by
 * 1 + its loop nesting), function by function:
 *
 *   glslProfile(source, groupOf?) → { weighted, functions: [{ name, own, sites, weight, exclusive, inclusive }], groups }
 *   withoutFunctions(source, names) → the source with those functions' bodies emptied (what a variant without them costs)
 *
 * `exclusive` is what the function's own tokens add to the program over all its copies (the exclusives add up to the
 * program's weight); `inclusive` what its copies add with everything they call — what the program loses when the
 * function goes. A helper inlined at many sites shows as many `sites` with a small `own`; code inside a loop as a
 * `weight` above its `sites`. `groups` adds the same weight up by what `groupOf` names for each function (the
 * module it is written in: a feature) — a copy of a function it names nothing for (a shared helper: a noise, a
 * tile read) counts for whoever called it.
 */
import { FXC_SECONDS_PER_WEIGHT2, glslFunctions, preprocess, tokenize, type GlslFn } from "./glsl-cost";

export interface FunctionCost {
  readonly name: string;
  /** The weight of one copy's own tokens (its callees' copies not counted). */
  readonly own: number;
  /** Copies of it in the program once every call is inlined. */
  readonly sites: number;
  /** The sum over its copies of the loop weight each sits at (a copy inside one loop counts 2). */
  readonly weight: number;
  /** Its own tokens over all its copies: `own × weight`. */
  readonly exclusive: number;
  /** Its copies with everything they call: what the program's weight loses without it. */
  readonly inclusive: number;
}

export interface GlslProfile {
  /** The program's weight (glslCost's `weighted`). */
  readonly weighted: number;
  /** Every function main reaches, the heaviest (exclusive) first. */
  readonly functions: readonly FunctionCost[];
  /** The weight by group (`groupOf`), the heaviest first; they add up to `weighted`. */
  readonly groups: readonly { readonly group: string; readonly weighted: number }[];
}

interface Costed {
  readonly weighted: number;
  readonly inlined: number;
  readonly fn: GlslFn | null;
}

/** The cost of a call of `name`, as glslCost counts it (the largest overload; a recursive call counts nothing). */
function costs(fns: ReadonlyMap<string, readonly GlslFn[]>): (name: string, stack: readonly string[]) => Costed {
  const memo = new Map<string, Costed>();
  const cost = (name: string, stack: readonly string[]): Costed => {
    const known = memo.get(name);
    if (known) return known;
    let best: Costed = { weighted: 0, inlined: 0, fn: null };
    for (const fn of fns.get(name) ?? []) {
      let inlined = 0;
      let weighted = 0;
      fn.tokens.forEach(({ t, depth }, k) => {
        inlined++;
        weighted += 1 + depth;
        if (fns.has(t) && fn.tokens[k + 1]?.t === "(" && !stack.includes(t)) {
          const c = cost(t, [...stack, name]);
          inlined += c.inlined;
          weighted += c.weighted * (1 + depth);
        }
      });
      if (inlined > best.inlined) best = { weighted, inlined, fn };
    }
    memo.set(name, best);
    return best;
  };
  return cost;
}

/** The group of main's own code (and of what it calls that `groupOf` names nothing for). */
export const MAIN_GROUP = "(main)";

/**
 * Where the cost of shader `src` is, function by function (see the header). `groupOf`: the group a function's code
 * counts under (undefined: its caller's).
 */
export function glslProfile(src: string, groupOf: (name: string) => string | undefined = () => undefined): GlslProfile {
  const fns = glslFunctions(tokenize(preprocess(src)));
  const cost = costs(fns);
  const rows = new Map<string, { own: number; sites: number; weight: number; inclusive: number }>();
  const groups = new Map<string, number>();
  const walk = (name: string, weight: number, stack: readonly string[], inherited: string): void => {
    const c = cost(name, stack);
    if (!c.fn) return;
    const group = name === "main" ? MAIN_GROUP : (groupOf(name) ?? inherited);
    let own = 0;
    c.fn.tokens.forEach(({ t, depth }, k) => {
      own += 1 + depth;
      if (fns.has(t) && c.fn!.tokens[k + 1]?.t === "(" && !stack.includes(t)) walk(t, weight * (1 + depth), [...stack, name], group);
    });
    const row = rows.get(name) ?? { own, sites: 0, weight: 0, inclusive: 0 };
    row.sites++;
    row.weight += weight;
    row.inclusive += c.weighted * weight;
    rows.set(name, row);
    groups.set(group, (groups.get(group) ?? 0) + own * weight);
  };
  walk("main", 1, [], MAIN_GROUP);
  const functions = [...rows].map(([name, r]) => ({ name, own: r.own, sites: r.sites, weight: r.weight, exclusive: r.own * r.weight, inclusive: r.inclusive }));
  functions.sort((a, b) => b.exclusive - a.exclusive || a.name.localeCompare(b.name));
  const byGroup = [...groups].map(([group, weighted]) => ({ group, weighted })).sort((a, b) => b.weighted - a.weighted || a.group.localeCompare(b.group));
  return { weighted: cost("main", []).weighted, functions, groups: byGroup };
}

/** The seconds FXC is estimated to take over a shader of weight `weighted` (glsl-cost.ts fxcSeconds). */
export const secondsAt = (weighted: number): number => FXC_SECONDS_PER_WEIGHT2 * weighted * weighted;

/** The weight a shader may have to take FXC `seconds` (fxcSeconds' inverse). */
export const weightFor = (seconds: number): number => Math.sqrt(Math.max(0, seconds) / FXC_SECONDS_PER_WEIGHT2);

/**
 * `src` with the bodies of the functions `names` emptied (each returns nothing: only their cost is of interest, the
 * result does not compile): what the program would cost if their code were in another variant, part or pass.
 */
export function withoutFunctions(src: string, names: readonly string[]): string {
  let out = preprocess(src);
  for (const name of names) {
    const head = new RegExp(`\\b${name}\\s*\\([^;{}]*\\)\\s*\\{`, "g");
    let m: RegExpExecArray | null;
    while ((m = head.exec(out)) !== null) {
      // (A call inside an `if (…) {` head is not a definition: a definition's head follows a type name.)
      if (!/[A-Za-z_]\w*\s+$/.test(out.slice(Math.max(0, m.index - 40), m.index))) continue;
      let depth = 1;
      let end = m.index + m[0].length;
      while (end < out.length && depth > 0) {
        if (out[end] === "{") depth++;
        else if (out[end] === "}") depth--;
        end++;
      }
      out = `${out.slice(0, m.index + m[0].length)}}${out.slice(end)}`;
      head.lastIndex = m.index + m[0].length + 1;
    }
  }
  return out;
}

/**
 * The file each GLSL function is written in, of the TypeScript sources given (path → text): a function's module is
 * the feature it belongs to (a material's file, the weather's, the smoke's). A name written in several files (a
 * variant of one function) is its first file's.
 */
export function functionModules(files: ReadonlyMap<string, string>): Map<string, string> {
  const out = new Map<string, string>();
  const def = /^[ \t]*(?:[A-Za-z_]\w*[ \t]+)+([A-Za-z_]\w*)[ \t]*\([^;{}]*\)[ \t]*\{/gm;
  for (const [path, text] of files) {
    for (const m of text.matchAll(def)) {
      const name = m[1]!;
      if (name === "if" || name === "for" || name === "while" || name === "switch" || name === "function" || name === "return") continue;
      if (!out.has(name)) out.set(name, path);
    }
  }
  return out;
}
