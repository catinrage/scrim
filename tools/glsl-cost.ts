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
 * The preprocessor handles what the game's shaders use: #define (object-like and function-like), #undef,
 * #if / #ifdef / #ifndef / #elif / #else / #endif with integer expressions and defined().
 */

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

interface Macro {
  readonly params: readonly string[] | null;
  readonly body: string;
}

const IDENT = /[A-Za-z_]\w*/y;

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/\/\/[^\n]*/g, "");
}

/** Expand the macros in `text` (defined(X) left as it is: evaluate() resolves it first). */
function expand(text: string, macros: ReadonlyMap<string, Macro>, depth = 0): string {
  if (depth > 32) return text;
  let out = "";
  let i = 0;
  let changed = false;
  while (i < text.length) {
    IDENT.lastIndex = i;
    const m = IDENT.exec(text);
    if (!m || m.index !== i) {
      out += text[i];
      i++;
      continue;
    }
    const name = m[0];
    i += name.length;
    const mac = macros.get(name);
    if (!mac || name === "defined") {
      out += name;
      if (name === "defined") {
        // defined(X) / defined X: copied untouched.
        const rest = /^\s*\(?\s*[A-Za-z_]\w*\s*\)?/.exec(text.slice(i));
        if (rest) {
          out += rest[0];
          i += rest[0].length;
        }
      }
      continue;
    }
    if (mac.params === null) {
      out += ` ${mac.body} `;
      changed = true;
      continue;
    }
    // Function-like: its arguments, split at the top-level commas.
    const open = /^\s*\(/.exec(text.slice(i));
    if (!open) {
      out += name;
      continue;
    }
    let j = i + open[0].length;
    let level = 1;
    const args: string[] = [];
    let cur = "";
    while (j < text.length && level > 0) {
      const c = text[j]!;
      if (c === "(") level++;
      if (c === ")") level--;
      if (level === 0) break;
      if (c === "," && level === 1) {
        args.push(cur);
        cur = "";
      } else cur += c;
      j++;
    }
    args.push(cur);
    let body = mac.body;
    mac.params.forEach((p, k) => {
      body = body.replace(new RegExp(`\\b${p}\\b`, "g"), ` ${(args[k] ?? "").trim()} `);
    });
    out += ` ${body} `;
    i = j + 1;
    changed = true;
  }
  return changed ? expand(out, macros, depth + 1) : out;
}

/** Evaluate a preprocessor condition (macros expanded, defined() resolved). */
function evaluate(expr: string, macros: ReadonlyMap<string, Macro>): boolean {
  const resolved = expr.replace(/defined\s*\(\s*([A-Za-z_]\w*)\s*\)|defined\s+([A-Za-z_]\w*)/g, (_, a: string | undefined, b: string | undefined) =>
    macros.has((a ?? b)!) ? "1" : "0",
  );
  const text = expand(resolved, macros).replace(/[A-Za-z_]\w*/g, "0");
  const toks = text.match(/\d+|\|\||&&|==|!=|<=|>=|[()<>!+\-*/%]/g) ?? [];
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const primary = (): number => {
    const t = next();
    if (t === "(") {
      const v = orExpr();
      next();
      return v;
    }
    if (t === "!") return primary() ? 0 : 1;
    if (t === "-") return -primary();
    if (t === "+") return primary();
    return Number(t ?? 0);
  };
  const mul = (): number => {
    let v = primary();
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const op = next();
      const r = primary();
      v = op === "*" ? v * r : op === "/" ? Math.trunc(v / (r || 1)) : v % (r || 1);
    }
    return v;
  };
  const add = (): number => {
    let v = mul();
    while (peek() === "+" || peek() === "-") v = next() === "+" ? v + mul() : v - mul();
    return v;
  };
  const rel = (): number => {
    let v = add();
    while (peek() === "<" || peek() === ">" || peek() === "<=" || peek() === ">=") {
      const op = next();
      const r = add();
      v = (op === "<" ? v < r : op === ">" ? v > r : op === "<=" ? v <= r : v >= r) ? 1 : 0;
    }
    return v;
  };
  const eq = (): number => {
    let v = rel();
    while (peek() === "==" || peek() === "!=") v = (next() === "==" ? v === rel() : v !== rel()) ? 1 : 0;
    return v;
  };
  const andExpr = (): number => {
    let v = eq();
    while (peek() === "&&") {
      next();
      const r = eq();
      v = v && r ? 1 : 0;
    }
    return v;
  };
  const orExpr = (): number => {
    let v = andExpr();
    while (peek() === "||") {
      next();
      const r = andExpr();
      v = v || r ? 1 : 0;
    }
    return v;
  };
  return orExpr() !== 0;
}

/** The source as the compiler sees it: directives applied, macros expanded, comments out. */
export function preprocess(src: string): string {
  const macros = new Map<string, Macro>();
  // Each level: is this branch live, has one branch of this #if been taken, was the enclosing level live.
  const stack: { live: boolean; taken: boolean; outer: boolean }[] = [];
  const live = () => stack.every((s) => s.live);
  const out: string[] = [];
  const lines = stripComments(src).replace(/\\\n/g, " ").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    const d = /^#\s*(\w+)\s*(.*)$/.exec(line);
    if (!d) {
      if (live()) out.push(expand(raw, macros));
      continue;
    }
    const [, dir, rest] = d as unknown as [string, string, string];
    if (dir === "ifdef" || dir === "ifndef" || dir === "if") {
      const outer = live();
      const v = dir === "if" ? evaluate(rest, macros) : macros.has(rest.trim()) === (dir === "ifdef");
      stack.push({ live: outer && v, taken: v, outer });
    } else if (dir === "elif") {
      const top = stack[stack.length - 1]!;
      const v = !top.taken && evaluate(rest, macros);
      top.live = top.outer && v;
      top.taken ||= v;
    } else if (dir === "else") {
      const top = stack[stack.length - 1]!;
      top.live = top.outer && !top.taken;
      top.taken = true;
    } else if (dir === "endif") {
      stack.pop();
    } else if (!live()) {
      continue;
    } else if (dir === "define") {
      const m = /^([A-Za-z_]\w*)(\(([^)]*)\))?\s*(.*)$/.exec(rest);
      if (m) macros.set(m[1]!, { params: m[2] ? m[3]!.split(",").map((s) => s.trim()).filter(Boolean) : null, body: m[4] ?? "" });
    } else if (dir === "undef") {
      macros.delete(rest.trim());
    }
    // #version, #extension, #pragma, #line: nothing to count.
  }
  return out.join("\n");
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
