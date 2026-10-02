/**
 * A GLSL preprocessor for what the game's shaders use: #define (object-like and function-like), #undef, #if / #ifdef
 * / #ifndef / #elif / #else / #endif with integer expressions and defined(). It serves two readers: the FXC cost
 * estimate (tools/glsl-cost.ts: the source as the compiler sees it) and the shader features
 * (render/shader-features.ts: which of a program's switches decide anything in it — `liveSwitches`).
 */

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

/**
 * The switches among `names` that decide something in `src`: those a conditional directive of it reads, in a region
 * that is compiled with none of them defined, and whose defining changes that directive's outcome. A switch read only
 * in a region another condition has already compiled out (another scene part's materials, another pass's functions)
 * decides nothing: defining it leaves the program as it is.
 */
export function liveSwitches(src: string, names: ReadonlySet<string>): Set<string> {
  const found = new Set<string>();
  const macros = new Map<string, Macro>();
  const stack: { live: boolean; taken: boolean; outer: boolean }[] = [];
  const live = () => stack.every((s) => s.live);
  /**
   * Does `expr` come out differently with the switches it names defined? Each one that changes it alone is found —
   * and, when only all of them together do (`!defined(NO_A) || !defined(NO_B)`: code two features share), all of them.
   */
  const probe = (expr: string, value: boolean): void => {
    const named = [...new Set([...expr.matchAll(/[A-Za-z_]\w*/g)].map((m) => m[0]))].filter((name) => names.has(name) && !macros.has(name));
    let alone = false;
    for (const name of named) {
      macros.set(name, { params: null, body: "" });
      if (evaluate(expr, macros) !== value) {
        found.add(name);
        alone = true;
      }
      macros.delete(name);
    }
    if (named.length < 2 || alone) return;
    for (const name of named) macros.set(name, { params: null, body: "" });
    if (evaluate(expr, macros) !== value) for (const name of named) found.add(name);
    for (const name of named) macros.delete(name);
  };
  for (const raw of stripComments(src).replace(/\\\n/g, " ").split("\n")) {
    const hash = raw.indexOf("#");
    if (hash < 0 || raw.slice(0, hash).trim() !== "") continue;
    const d = /^#\s*(\w+)\s*(.*)$/.exec(raw.trim());
    if (!d) continue;
    const [, dir, rest] = d as unknown as [string, string, string];
    if (dir === "ifdef" || dir === "ifndef" || dir === "if") {
      const outer = live();
      const expr = dir === "if" ? rest : `${dir === "ifdef" ? "" : "!"}defined(${rest.trim()})`;
      const v = evaluate(expr, macros);
      if (outer) probe(expr, v);
      stack.push({ live: outer && v, taken: v, outer });
    } else if (dir === "elif") {
      const top = stack[stack.length - 1]!;
      const v = !top.taken && evaluate(rest, macros);
      if (top.outer && !top.taken) probe(rest, v);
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
  }
  return found;
}
