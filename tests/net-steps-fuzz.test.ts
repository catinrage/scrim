/**
 * The delta and its steps over records that hold anything at all (net/delta.ts, net/delta-record.ts,
 * net/delta-steps.ts): a soldier, a weapon on the floor and an item whose fields are set to any value, a little off,
 * taken away and put back, whose steps are kept and broken, with one tick gone by, none or several — and at every
 * round the client's copy is what its server holds that it has. Seeded: the same rounds every run.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { applyPatch, diffInto, plainOf, shadowOf, type Plain } from "../src/net/delta";
import { along1, by1, down1, up1, type Plan } from "../src/net/delta-plan";
import { tablePlans, type PlanWay } from "../src/net/state-plan";
import { createMatch } from "../src/sim/recipe";
import { clonePlain } from "../src/sim/snapshot";
import type { SimState } from "../src/sim/state";
import { MATCHES } from "./wire-matches";

type Rec = Record<string, unknown>;

const none = new Map<number, never>();

/** A match a second in: a record of each sort. */
function records(): { soldier: Rec; pickup: Rec; item: Rec } {
  const { sim } = createMatch({ mode: "tdm", map: MATCHES[0]!.recipe.map, bots: [2, 2], seed: 9 });
  for (let t = 0; t < 64; t++) sim.step(none);
  const state = clonePlain(sim.state) as SimState;
  const soldier = state.soldiers[0] as unknown as Rec;
  const pickup = state.entities.find((e) => e.kind === "pickup") as unknown as Rec;
  if (!pickup) throw new Error("The match has no weapon on the floor");
  return { soldier, pickup, item: (soldier.items as Rec[])[0]! };
}

function planOf(name: string, way: PlanWay): Plan {
  const plan = tablePlans(way).find((p) => p.name === name);
  if (!plan) throw new Error(`No plan of a ${name}`);
  return plan;
}

/** JSON, but a number that JSON has no word for written out. (A zero's sign is nobody's: the delta's equality is the canonical hash's.) */
const text = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? `#${v}` : v));

/** What a field may come to hold, whatever it held. */
const ODD: readonly Plain[] = [0, -0, 1, -1, 0.5, 1e-9, 1e9, Number.NaN, Number.POSITIVE_INFINITY, null, true, false, "", "x", [], [1, 2], { a: 1 }];

describe("a record that holds anything at all", () => {
  const sorts = [
    { what: "a soldier", plan: "soldier", pick: () => records().soldier, way: { known: true } },
    { what: "another's soldier, at precision", plan: "soldier (another's)", pick: () => records().soldier, way: { known: true, precise: true } },
    { what: "a weapon on the floor", plan: "entity pickup", pick: () => records().pickup, way: { known: true } },
    { what: "a weapon on the floor, at precision", plan: "entity pickup", pick: () => records().pickup, way: { known: true, precise: true } },
    { what: "an item", plan: "item", pick: () => records().item, way: { known: true } },
    { what: "a soldier, whole", plan: "soldier", pick: () => records().soldier, way: {} },
  ] as const;
  for (const sort of sorts) {
    test(`${sort.what}: its fields set to anything, taken away and put back, its steps kept and broken — the client's copy is what its server holds that it has`, () => {
      const rng = new Rng(0x5eed + sort.what.length);
      const plan = planOf(sort.plan, sort.way);
      // (A client has one plan of a soldier, whoever's it is: the steps are the same.)
      const steps = planOf(sort.plan.startsWith("soldier") ? "soldier" : sort.plan, {});
      const live = sort.pick();
      const shadow = shadowOf(live, plan);
      const copy = plainOf(shadow) as object;
      const fields = Object.keys(plan.fields);
      let said = 0;
      let whole = 0;
      for (let t = 1; t <= 4000; t++) {
        // (A tick gone by, mostly; none, or several, now and then.)
        const gone = rng.chance(0.9) ? 1 : rng.pick([0, 2, 3]);
        // Its steps, mostly kept: each field that moves by itself moves as its step says, tick after tick, or stays —
        // one that moves along a path by how far its axes went in the tick.
        const kept = plan.steps.map(() => rng.chance(0.8));
        for (let g = 0; g < Math.max(1, gone); g++) {
          const before = { ...live };
          plan.steps.forEach(({ key, step }, i) => {
            const a = live[key];
            if (typeof a !== "number" || !kept[i]) return;
            const by = step.by === undefined ? undefined : live[step.by];
            if (step.while !== undefined && !live[step.while]) return;
            if (step.kind === "up") live[key] = step.cap === undefined ? up1(a) : Math.min(step.cap, up1(a));
            else if (step.kind === "down") live[key] = down1(a);
            else if (step.kind === "count") live[key] = a + 1;
            else if (step.kind === "by" && typeof by === "number") live[key] = by1(a, by);
            else if (step.kind === "path") {
              const [x0, y0, x1, y1] = [before[step.of![0]], before[step.of![1]], live[step.of![0]], live[step.of![1]]];
              if (typeof x0 === "number" && typeof y0 === "number" && typeof x1 === "number" && typeof y1 === "number") live[key] = along1(a, x0, y0, x1, y1);
            }
          });
        }
        // Now and then, anything: a field set to something odd, a little off, taken away, put back (at its record's end).
        const changes = rng.chance(0.5) ? 0 : rng.int(1, 4);
        for (let c = 0; c < changes; c++) {
          const key = rng.pick(fields);
          const how = rng.next();
          const was = live[key];
          if (how < 0.35) live[key] = clonePlain(rng.pick(ODD));
          else if (how < 0.7 && typeof was === "number") live[key] = was + rng.pick([1 / 64, -1 / 64, 1 / 4096, 1e-7, 0.37, -3]);
          else if (how < 0.8) delete live[key];
          else if (how < 0.9) live[key] = rng.pick([0, 1.5, 12.25, -7]);
          else live[key] = rng.chance(0.5) ? 0 : 1;
        }
        const patch = diffInto(shadow, live, gone);
        if (patch !== null) said++;
        if (patch !== null && "w" in patch) whole++;
        applyPatch(copy, patch, steps, gone);
        const held = plainOf(shadow);
        if (text(copy) !== text(held)) expect({ what: sort.what, round: t, copy }).toEqual({ what: sort.what, round: t, copy: held as object });
      }
      // (It did say things, and now and then the record whole: its keys had changed.)
      expect(said).toBeGreaterThan(1000);
      expect(whole).toBeGreaterThan(10);
    });
  }
});
