/**
 * How much work a GLSL shader is for a compiler that inlines every call (FXC, ANGLE's D3D compiler on Windows: Chrome
 * runs it on the CPU for every program, in a time that grows nearly with the square of the program's size, and faster
 * still for code inside loops): the source after the preprocessor, every call site counted as a copy of its function,
 * each token weighted by 1 + its loop nesting. tests/shader-budget.test.ts holds every program to a budget with it.
 *
 *   glslCost(source) → { tokens, inlined, weighted, maxLoopDepth }
 *   fxcSeconds(cost) → the seconds FXC is estimated to take over it
 *
 * Where a program's cost is, function by function: tools/glsl-profile.ts; the budgets and a table of every program
 * against its own: tools/shader-budgets.ts and `bun tools/shader-cost.ts`.
 *
 * The preprocessor is the renderer's own (src/render/glsl-preprocess.ts: what the game's shaders use).
 */
import { preprocess } from "../src/render/glsl-preprocess";

export { preprocess };

export interface GlslCost {
  /** Tokens of the preprocessed source (comments and directives out). */
  readonly tokens: number;
  /** Tokens of main with every call inlined (FXC's program before it optimises). */
  readonly inlined: number;
  /** The same with each token weighted by 1 + its loop nesting (code in a loop costs FXC more). */
  readonly weighted: number;
  /** The deepest loop nesting any token of main sits at once inlined. */
  readonly maxLoopDepth: number;
}

/** A function definition of a shader: its body's tokens, each with its loop depth inside the function. */
export interface GlslFn {
  readonly name: string;
  readonly tokens: readonly { t: string; depth: number }[];
}

const KEYWORDS = new Set(["if", "else", "for", "while", "do", "return", "break", "continue", "discard", "switch", "case", "default", "struct"]);

/** The tokens of preprocessed GLSL. */
export function tokenize(code: string): string[] {
  return code.match(/[A-Za-z_]\w*|\d+\.?\d*(?:[eE][+-]?\d+)?[uUfF]?|\.\d+(?:[eE][+-]?\d+)?|\|\||&&|==|!=|<=|>=|<<|>>|\+\+|--|[+\-*/%]=|\S/g) ?? [];
}

/** Every function definition (by name: overloads share one), its body's tokens and their loop depth. */
export function glslFunctions(tokens: readonly string[]): Map<string, GlslFn[]> {
  const fns = new Map<string, GlslFn[]>();
  let i = 0;
  let depth = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (t === "{") depth++;
    else if (t === "}") depth--;
    // At the top level: `type name ( params ) {` is a function.
    if (depth === 0 && /^[A-Za-z_]\w*$/.test(t) && tokens[i + 1] === "(" && !KEYWORDS.has(t) && i > 0 && /^[A-Za-z_]\w*$/.test(tokens[i - 1]!)) {
      let j = i + 2;
      let level = 1;
      while (j < tokens.length && level > 0) {
        if (tokens[j] === "(") level++;
        else if (tokens[j] === ")") level--;
        j++;
      }
      if (tokens[j] === "{") {
        let k = j + 1;
        let b = 1;
        const body: { t: string; depth: number }[] = [];
        // Loops: a `for`/`while` head, then its statement or block, one level deeper.
        const loopEnds: number[] = [];
        let pendingLoop = false;
        let parens = 0;
        let singleStatement = false;
        while (k < tokens.length && b > 0) {
          const u = tokens[k]!;
          if (u === "{") {
            b++;
            if (pendingLoop && parens === 0) {
              loopEnds.push(b);
              pendingLoop = false;
            }
          } else if (u === "}") {
            if (loopEnds[loopEnds.length - 1] === b) loopEnds.pop();
            b--;
            if (b === 0) break;
          } else if (u === "for" || u === "while") {
            pendingLoop = true;
            parens = 0;
            singleStatement = false;
          } else if (u === "(" && pendingLoop) parens++;
          else if (u === ")" && pendingLoop) {
            parens--;
            if (parens === 0 && tokens[k + 1] !== "{") {
              // A loop without braces: its single statement, to the next ';' at this level.
              singleStatement = true;
              pendingLoop = false;
              loopEnds.push(-(k + 1));
            }
          } else if (u === ";" && singleStatement && loopEnds.length > 0 && loopEnds[loopEnds.length - 1]! < 0) {
            body.push({ t: u, depth: loopEnds.length });
            loopEnds.pop();
            singleStatement = false;
            k++;
            continue;
          }
          body.push({ t: u, depth: loopEnds.length });
          k++;
        }
        const list = fns.get(t) ?? [];
        list.push({ name: t, tokens: body });
        fns.set(t, list);
        i = k + 1;
        continue;
      }
    }
    i++;
  }
  return fns;
}

/** A shader's cost (GlslCost's fields). */
export function glslCost(src: string): GlslCost {
  const code = preprocess(src);
  const tokens = tokenize(code);
  const fns = glslFunctions(tokens);
  const memo = new Map<string, { inlined: number; weighted: number; depth: number }>();
  const cost = (name: string, stack: readonly string[]): { inlined: number; weighted: number; depth: number } => {
    const known = memo.get(name);
    if (known) return known;
    let best = { inlined: 0, weighted: 0, depth: 0 };
    for (const f of fns.get(name) ?? []) {
      let inlined = 0;
      let weighted = 0;
      let depth = 0;
      f.tokens.forEach(({ t, depth: d }, k) => {
        inlined++;
        weighted += 1 + d;
        depth = Math.max(depth, d);
        if (fns.has(t) && f.tokens[k + 1]?.t === "(" && !stack.includes(t)) {
          // A call: a copy of the function here, its loops nested in this one's.
          const c = cost(t, [...stack, name]);
          inlined += c.inlined;
          weighted += c.weighted * (1 + d);
          depth = Math.max(depth, d + c.depth);
        }
      });
      if (inlined > best.inlined) best = { inlined, weighted, depth };
    }
    memo.set(name, best);
    return best;
  };
  const main = cost("main", []);
  return { tokens: tokens.length, inlined: main.inlined, weighted: main.weighted, maxLoopDepth: main.depth };
}

/**
 * FXC's seconds per weighted token squared: fitted to 24 of the game's programs compiled by Chrome's d3dcompiler_47 at
 * ANGLE's flags (/O2), CPU time on one performance core of an i7-12700H (fragment shaders of 1.2–8 s; within ~30 %
 * for most, a model's loop of parts takes twice its estimate).
 */
export const FXC_SECONDS_PER_WEIGHT2 = 2.3e-9;

/** The seconds FXC is estimated to take over a shader of this cost (on the machine the constant was fitted on). */
export function fxcSeconds(cost: GlslCost): number {
  return FXC_SECONDS_PER_WEIGHT2 * cost.weighted * cost.weighted;
}
