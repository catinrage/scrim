/**
 * The game's records read by name (src/net/walkers.ts), made from the sim's tables: what a server's walk of the
 * state and a client's steps cost a tick is mostly reading fields, and a field read by its name costs a third of one
 * read by a key that varies. No engine lets a page make code at run time under the policy the game ships with, so
 * the code is made here, ahead, and checked in:
 *
 * - a **walker** for every plan of a state as a client may know it (net/state-plan.ts: the state's, a soldier's, an
 *   item's, each entity kind's; to the bit and at precision) — net/delta-plan.ts `Walker` says what one does;
 * - a **stepper** for every list of steps those plans have — `Stepper`.
 *
 *   bun tools/wire-walkers.ts            # says whether src/net/walkers.ts is what the tables make
 *   bun tools/wire-walkers.ts --write    # writes it
 *
 * Each is filed under the hash of what it was made of (`Plan.made`, `Plan.stepsMade`: every field with what the walk
 * does at it), and a plan takes the one filed under its own: a walker made of other tables is never used — the
 * record is then read by its keys, to the same end, only slower. Run this again whenever a field's group, step or
 * precision changes (tests/net-walkers.test.ts says so). Nothing here does a sum of its own: a step is taken by the
 * functions the walk itself takes it by (`up1`, `by1`, … in net/delta-plan.ts).
 */
import type { Plan } from "../src/net/delta-plan";
import { tablePlans, type PlanWay } from "../src/net/state-plan";
import { hashValue } from "../src/sim/hash";

const FILE = `${import.meta.dir}/../src/net/walkers.ts`;
/** The ways a state is sent whose plans get walkers and steppers: as a client may know it, to the bit and at precision; and whole (a client's own steps). */
const WAYS: readonly PlanWay[] = [{ known: true }, { known: true, precise: true }, {}];

/** `r.key`, however the key is spelt. */
const prop = (key: string): string => (/^[A-Za-z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`);
const slackOf = (places: number): string => String(0.5 / 2 ** places);
const scaleOf = (places: number): string => String(2 ** places);
/** What a walker answers when its steps are for the long way (`WALK_STEPS`). */
const LONG = "return n-m+65536;";

/** Where a step of `kind` takes `a` in a tick: an expression (`a` holds a number there). */
function moveOf(plan: Plan, u: number, a: string, by: string, now: (axis: number) => string): string {
  const { step } = plan.steps[u]!;
  switch (step.kind) {
    case "up":
      return step.cap === undefined ? `up1(${a})` : `upTo1(${a},${step.cap})`;
    case "down":
      return `down1(${a})`;
    case "count":
      return `${a}+1`;
    case "path": {
      // (Its axes as they were, and as they are now: two steps of the plan before it.)
      const [x, y] = step.of!.map((axis) => plan.steps.findIndex((s) => s.key === axis)) as [number, number];
      return `(typeof a${x}==="number"&&typeof a${y}==="number"&&typeof ${now(x)}==="number"&&typeof ${now(y)}==="number"?along1(${a},a${x},a${y},${now(x)},${now(y)}):${a})`;
    }
    default:
      return `(typeof ${by}==="number"?by1(${a},${by}):${a})`;
  }
}

/** A plan's walker (net/delta-plan.ts `Walker`): the body of `(r, v, P, E, R, T, M, B, m) => number`. */
export function walkerOf(plan: Plan): string {
  const { names, fields, steps } = plan;
  const t = (key: string): number => names.indexOf(key);
  const guards: string[] = [];
  const compares: string[] = [];
  let rounds = false;
  for (const key of names) {
    const rule = fields[key]!;
    // (A field of the server's own with something in its place in the copy: there with the record's, gone with it.)
    if (rule.skip && rule.rest) guards.push(`if((r${prop(key)}===undefined)!==(P[${t(key)}]===E))return -1;`);
    if (rule.skip || rule.step) continue;
    // (What differs is marked, its live value beside it.)
    const mark = `{B[n]=b;M[n++]=${t(key)};}`;
    if (rule.precision === undefined) compares.push(`if((b=r${prop(key)})!==v[P[${t(key)}]!])${mark}`);
    else {
      rounds = true;
      compares.push(`b=r${prop(key)};a=v[P[${t(key)}]!];if(typeof b==="number"&&typeof a==="number"?!(Math.abs(b-a)<=${slackOf(rule.precision)}):b!==a)${mark}`);
    }
  }
  const out = ["let n=m;", `let ${rounds ? "a:unknown," : ""}b:unknown;`, ...guards, ...compares];
  if (steps.length > 0) {
    /** What the client holds of a field a step reads, once the first pass has been sent: an expression. */
    const client = (key: string): string => {
      const rule = fields[key];
      if (!rule) return "undefined";
      if (rule.skip) return `v[P[${t(key)}]!]`;
      if (rule.step) throw new Error(`The plan of a ${plan.name}: a step reads "${key}", which steps itself`);
      return rule.precision === undefined ? `r${prop(key)}` : `held(v[P[${t(key)}]!],r${prop(key)},${slackOf(rule.precision)},${scaleOf(rule.precision)})`;
    };
    out.push(`if(T!==1)${LONG}`);
    steps.forEach(({ key, step }, u) => {
      const places = fields[key]!.precision;
      const move = moveOf(plan, u, `a${u}`, `d${u}`, (axis) => `c${axis}`);
      const taken = step.while === undefined ? move : `(${client(step.while)}?${move}:a${u})`;
      // (Not where its step takes it: near enough at its precision — the client keeps its own — or the long way.)
      const off = places === undefined ? LONG : `if(!(Math.abs(b${u}-w)<=${slackOf(places)}))${LONG}c${u}=w;`;
      out.push(
        `const b${u}=r${prop(key)},a${u}=v[P[${t(key)}]!];let c${u}:unknown=b${u};`,
        ...(step.by === undefined ? [] : [`const d${u}=${client(step.by)};`]),
        `if(typeof b${u}==="number"&&typeof a${u}==="number"){const w=(R&${1 << u})!==0?a${u}:${taken};if(w!==b${u}){${off}}}else if(b${u}!==undefined||a${u}!==undefined)${LONG}`,
      );
    });
    // Every step met: the shadow is brought up to them.
    steps.forEach(({ key }, u) => out.push(`if(a${u}!==c${u})v[P[${t(key)}]!]=c${u};`));
  }
  out.push("return n-m;");
  return out.join("");
}

/** A list of steps' stepper (net/delta-plan.ts `Stepper`): the body of `(r, R) => boolean`. */
export function stepperOf(plan: Plan): string {
  const steps = plan.steps;
  const axes = new Set(steps.flatMap((s) => s.step.of ?? []));
  const out = ["let m=false;"];
  // (Each as it is before any steps: a path reads its axes as they were.)
  steps.forEach(({ key }, u) => out.push(`const a${u}=r${prop(key)};${axes.has(key) ? `let n${u}:unknown=a${u};` : ""}`));
  steps.forEach(({ key, step }, u) => {
    const move = moveOf(plan, u, `a${u}`, "d", (axis) => `n${axis}`);
    const taken = step.while === undefined ? move : `(r${prop(step.while)}?${move}:a${u})`;
    const by = step.by === undefined ? "" : `const d=r${prop(step.by)};`;
    out.push(`if((R&${1 << u})===0&&typeof a${u}==="number"){${by}const w=${taken};if(w!==a${u}){r${prop(key)}=w;${axes.has(key) ? `n${u}=w;` : ""}m=true;}}`);
  });
  out.push("return m;");
  return out.join("");
}

interface Filed {
  /** The plans it serves, by name. */
  readonly plans: string[];
  readonly made: string;
  readonly code: string;
}

/** `made` filed under its hash, for the plan `name`; a second plan made of the same shares it. */
function fileUnder(into: Map<number, Filed>, made: string, name: string, code: () => string): void {
  const hash = hashValue(made);
  const had = into.get(hash);
  if (!had) into.set(hash, { plans: [name], made, code: code() });
  else if (had.made !== made) throw new Error(`Two plans' walkers under one hash (${hash}): "${had.plans[0]}" and "${name}"`);
  else if (!had.plans.includes(name)) had.plans.push(name);
}

const hex = (hash: number): string => `0x${hash.toString(16).padStart(8, "0")}`;

/** What src/net/walkers.ts is to hold: the walkers and steppers of every plan the tables make, as its source. */
export function walkersSource(): string {
  const walkers = new Map<number, Filed>();
  const steppers = new Map<number, Filed>();
  for (const way of WAYS) {
    // (Plans with nothing made for them: this may run while the file is not there to read.)
    for (const plan of tablePlans({ ...way, bare: true })) {
      if (plan.unknown === "skip") fileUnder(walkers, plan.made, plan.name, () => walkerOf(plan));
      if (plan.steps.length > 0) fileUnder(steppers, plan.stepsMade, plan.name, () => stepperOf(plan));
    }
  }
  const body = [...walkers.values(), ...steppers.values()].map((f) => f.code).join("");
  const used = ["along1", "by1", "down1", "held", "up1", "upTo1"].filter((name) => body.includes(`${name}(`));
  const lines = [
    "/**",
    " * The game's records read by name (net/delta-record.ts, net/delta-steps.ts): a walker for every plan of a state as",
    " * a client may know it, a stepper for every list of steps — each under the hash of what it was made of",
    " * (net/delta-plan.ts `Plan.made`, `Plan.stepsMade`).",
    " *",
    " * Made from the sim's tables by `bun tools/wire-walkers.ts --write`: never edited, and made again whenever a field's",
    " * group, step or precision changes (tests/net-walkers.test.ts holds this file against what the tool makes).",
    " */",
    `import { ${used.join(", ")}${used.length > 0 ? ", " : ""}type Stepper, type Walker } from "./delta-plan";`,
    "",
    "// prettier-ignore",
    "export const WALKERS: ReadonlyMap<number, Walker> = new Map<number, Walker>([",
  ];
  for (const [hash, f] of walkers) lines.push(`  // ${f.plans.join(", ")}`, `  [${hex(hash)}, (r, v, P, E, R, T, M, B, m) => {${f.code}}],`);
  lines.push("]);", "", "// prettier-ignore", "export const STEPPERS: ReadonlyMap<number, Stepper> = new Map<number, Stepper>([");
  for (const [hash, f] of steppers) lines.push(`  // ${f.plans.join(", ")}`, `  [${hex(hash)}, (r, R) => {${f.code}}],`);
  lines.push("]);", "");
  return lines.join("\n");
}

if (import.meta.main) {
  const text = walkersSource();
  const file = Bun.file(FILE);
  const had = (await file.exists()) ? await file.text() : "";
  const count = (text.match(/^ {2}\[0x/gm) ?? []).length;
  if (process.argv.includes("--write")) {
    await Bun.write(FILE, text);
    console.log(`src/net/walkers.ts written: ${count} walkers and steppers, ${(text.length / 1024).toFixed(1)} KB${had === text ? " (as it was)" : ""}`);
  } else if (had === text) console.log(`src/net/walkers.ts is what the tables make (${count} walkers and steppers, ${(text.length / 1024).toFixed(1)} KB)`);
  else {
    console.log("src/net/walkers.ts is not what the tables make: bun tools/wire-walkers.ts --write");
    process.exit(1);
  }
}
