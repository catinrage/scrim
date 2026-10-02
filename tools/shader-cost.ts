/**
 * What every shader program costs FXC (ANGLE's D3D compiler: Chrome on Windows), against its budget, and where a
 * program's cost is — before a feature is written, and when the budget test (tests/shader-budget.test.ts) fails:
 *
 *   bun tools/shader-cost.ts                         every program FXC's backend builds: estimate, budget, room
 *   bun tools/shader-cost.ts scene-works             that program's cost by module (the feature a function belongs
 *                                                    to) and by function: copies, loop weight, what it would save
 *   bun tools/shader-cost.ts scene-works --top=60    more functions (default 30)
 *   bun tools/shader-cost.ts scene-works --without=rockSurface,strataH
 *                                                    the estimate with those functions' code in another variant
 *   bun tools/shader-cost.ts scene-works --plus=1500 the estimate with 1500 more weighted tokens (a feature's size:
 *                                                    count them in a function like it; twice inside a loop)
 *
 * The estimate is tools/glsl-cost.ts (the weight squared); the budgets are tools/shader-budgets.ts. A label is a
 * program's name in the table; a part of one matches every program that contains it.
 */
import { Glob } from "bun";
import { fxcSeconds, glslCost } from "./glsl-cost";
import { functionModules, glslProfile, secondsAt, weightFor, withoutFunctions } from "./glsl-profile";
import { budgetFor, OVER_BUDGET } from "./shader-budgets";
import { D3D11_RENDERER, rendererPrograms } from "../tests/null-renderer";

const args = process.argv.slice(2);
const value = (name: string): string | null => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : null;
};
const labels = args.filter((a) => !a.startsWith("--"));
const top = Number(value("top") ?? 30);
const plus = Number(value("plus") ?? 0);
const without = (value("without") ?? "").split(",").filter(Boolean);

const specs = rendererPrograms(D3D11_RENDERER);
const pad = (s: string | number, n: number): string => String(s).padStart(n);
const secs = (s: number): string => s.toFixed(2);

interface Row {
  readonly label: string;
  readonly stage: string;
  readonly weighted: number;
  readonly seconds: number;
  readonly budget: number;
}

/** Each program's heavier shader (the one nearer its budget). */
function table(): Row[] {
  return specs.map(({ label, vs, fs }) => {
    const v = glslCost(vs);
    const f = glslCost(fs);
    const stage = v.weighted > f.weighted ? "vertex" : "fragment";
    const c = stage === "vertex" ? v : f;
    return { label, stage, weighted: c.weighted, seconds: fxcSeconds(c), budget: budgetFor(label) };
  });
}

function printTable(): void {
  const rows = table().sort((a, b) => b.seconds / b.budget - a.seconds / a.budget);
  console.log(`${"program".padEnd(34)} ${pad("est. s", 7)} ${pad("budget", 7)} ${pad("free", 6)} ${pad("weight", 8)} ${pad("room", 7)}`);
  let total = 0;
  let over = 0;
  for (const r of rows) {
    total += r.seconds;
    const free = 1 - r.seconds / r.budget;
    if (free < 0) over++;
    const room = Math.floor(weightFor(r.budget) - r.weighted);
    console.log(`${r.label.padEnd(34)} ${pad(secs(r.seconds), 7)} ${pad(r.budget, 7)} ${pad(`${Math.round(free * 100)} %`, 6)} ${pad(r.weighted, 8)} ${pad(room, 7)}${free < 0 ? "  OVER" : free < 0.25 ? "  tight" : ""}${r.stage === "vertex" ? "  (vertex)" : ""}`);
  }
  console.log(`\n${rows.length} programs, ~${total.toFixed(0)} s of FXC in all. "room": weighted tokens left under the budget; "tight": under a quarter of it free.`);
  if (over > 0) console.log(`\n${OVER_BUDGET}`);
}

/** The modules of shared helpers: a copy of one of their functions counts for the feature that calls it. */
const HELPERS = ["glsl/common.ts"];
let homes: Map<string, string> | null = null;

/** The module (a path under src/render) each GLSL function is written in. */
async function modules(): Promise<Map<string, string>> {
  if (homes) return homes;
  const files = new Map<string, string>();
  const root = `${import.meta.dir}/../src/render`;
  for await (const path of new Glob("**/*.ts").scan(root)) files.set(path, await Bun.file(`${root}/${path}`).text());
  homes = functionModules(new Map([...files].sort((a, b) => a[0].localeCompare(b[0]))));
  return homes;
}

async function printProgram(label: string, src: string, stage: string): Promise<void> {
  const budget = budgetFor(label);
  const home = await modules();
  const p = glslProfile(src, (name) => (HELPERS.includes(home.get(name) ?? "") ? undefined : home.get(name)));
  const total = p.weighted;
  console.log(`\n== ${label} (${stage}): weight ${total}, ~${secs(secondsAt(total))} s of its ${budget} s (${Math.round((1 - secondsAt(total) / budget) * 100)} % free; room for ${Math.floor(weightFor(budget) - total)} more weighted tokens)`);
  if (plus !== 0) console.log(`   with ${plus} more weighted tokens: ~${secs(secondsAt(total + plus))} s (${Math.round((1 - secondsAt(total + plus) / budget) * 100)} % free)`);
  if (without.length > 0) {
    const lean = glslCost(withoutFunctions(src, without));
    console.log(`   without ${without.join(", ")}: weight ${lean.weighted}, ~${secs(fxcSeconds(lean))} s (${Math.round((1 - fxcSeconds(lean) / budget) * 100)} % free)`);
  }
  console.log(`\n   by feature (the module its code is written in; the shared helpers of ${HELPERS.join(", ")} — noises, hashes, tile reads —`);
  console.log(`   count for whoever calls them):`);
  for (const g of p.groups) console.log(`   ${pad(g.weighted, 7)} ${pad(((100 * g.weighted) / total).toFixed(1), 5)} %  ${g.group}`);
  console.log(`\n   by function, the heaviest first (own: one copy; sites: copies; weight: copies by their loops; alone: its own code over all copies;`);
  console.log(`   with callees: what the program loses without it; saves: the seconds that is):`);
  console.log(`   ${pad("alone", 7)} ${pad("%", 5)} ${pad("own", 5)} ${pad("sites", 5)} ${pad("weight", 6)} ${pad("with callees", 12)} ${pad("saves s", 7)}  function`);
  for (const f of p.functions.slice(0, top)) {
    const saves = secondsAt(total) - secondsAt(total - Math.min(total, f.inclusive));
    console.log(`   ${pad(f.exclusive, 7)} ${pad(((100 * f.exclusive) / total).toFixed(1), 5)} ${pad(f.own, 5)} ${pad(f.sites, 5)} ${pad(f.weight, 6)} ${pad(f.inclusive, 12)} ${pad(secs(saves), 7)}  ${f.name}${home.has(f.name) ? `  (${home.get(f.name)})` : ""}`);
  }
  if (p.functions.length > top) console.log(`   … ${p.functions.length - top} more (--top=${p.functions.length})`);
}

if (labels.length === 0) printTable();
else {
  for (const want of labels) {
    const found = specs.filter((s) => s.label === want);
    const picked = found.length > 0 ? found : specs.filter((s) => s.label.includes(want));
    if (picked.length === 0) console.log(`No program named "${want}" (bun tools/shader-cost.ts lists them).`);
    for (const s of picked) {
      const stage = glslCost(s.vs).weighted > glslCost(s.fs).weighted ? "vertex" : "fragment";
      await printProgram(s.label, stage === "vertex" ? s.vs : s.fs, stage);
    }
  }
}
