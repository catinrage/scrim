/**
 * The records read by name (src/net/walkers.ts, made by tools/wire-walkers.ts): the file is what the sim's tables
 * make now, every plan of the tables has its walker and its stepper, and a state walked by name is walked to the
 * same end as one walked by its keys — the same patches, the same shadow, the same copy at the client's end — over
 * whole bot matches in every mode, and over records that hold anything at all.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { applyPatch, diffInto, Kept, plainOf, shadowOf, type Plain, type Shadow, type StatePatch } from "../src/net/delta";
import { by1, down1, NO_VIEW, up1, type Plan, type View } from "../src/net/delta-plan";
import { VERIFY } from "../src/net/delta-record";
import { statePlan, tablePlans, type PlanWay } from "../src/net/state-plan";
import { hashValue } from "../src/sim/hash";
import { Interest } from "../src/sim/interest/filter";
import { createMatch } from "../src/sim/recipe";
import { clonePlain } from "../src/sim/snapshot";
import type { SimState } from "../src/sim/state";
import { walkersSource } from "../tools/wire-walkers";
import { MATCHES, TDM_5V5, type WireMatch } from "./wire-matches";

type Rec = Record<string, unknown>;

describe("the walkers' file", () => {
  test("is what the sim's tables make: after a field's group, step or precision changes, `bun tools/wire-walkers.ts --write`", async () => {
    const file = await Bun.file(`${import.meta.dir}/../src/net/walkers.ts`).text();
    if (file !== walkersSource()) throw new Error("src/net/walkers.ts is not what the sim's tables make now. Run: bun tools/wire-walkers.ts --write");
  });

  test("every plan of the tables has its walker, every list of steps its stepper — and a bare plan neither", () => {
    for (const way of [{ known: true }, { known: true, precise: true }] as PlanWay[]) {
      for (const plan of tablePlans(way)) {
        // (A sighting's plan sends fields it does not know: those are found only by its keys.)
        expect({ plan: plan.name, walker: plan.walker !== null }).toEqual({ plan: plan.name, walker: plan.unknown === "skip" });
        expect({ plan: plan.name, stepper: plan.stepper !== null }).toEqual({ plan: plan.name, stepper: plan.steps.length > 0 });
      }
      for (const plan of tablePlans({ ...way, bare: true })) expect([plan.name, plan.walker, plan.stepper]).toEqual([plan.name, null, null]);
    }
    // (The client's side: the whole state's plans step by name too.)
    for (const plan of tablePlans()) expect({ plan: plan.name, stepper: plan.stepper !== null }).toEqual({ plan: plan.name, stepper: plan.steps.length > 0 });
  });
});

/** Which of a shadow's records rest what (`Kept.r`), in the walk's order. */
function rests(kept: unknown, out: number[] = []): number[] {
  if (Array.isArray(kept)) for (const member of kept) rests(member, out);
  else if (kept instanceof Kept) {
    out.push(kept.r);
    for (const value of kept.v) rests(value, out);
  }
  return out;
}

/** One state as two servers and two clients have it: read and stepped by name, and by its keys. */
class Twin {
  private readonly named: Shadow;
  private readonly keyed: Shadow;
  private readonly plan: Plan;
  /** The clients' copies: stepped by name, and by keys. */
  readonly copy: object;
  readonly plain: object;

  constructor(
    state: object,
    way: PlanWay,
    private readonly view: View = NO_VIEW,
    plans: (way: PlanWay) => Plan = statePlan,
    /** The client's plan (the same steps, whatever the way). */
    private readonly steps: (bare: boolean) => Plan = (bare) => statePlan({ bare }),
  ) {
    this.plan = plans(way);
    this.named = shadowOf(state, this.plan, view);
    this.keyed = shadowOf(state, plans({ ...way, bare: true }), view);
    this.copy = plainOf(this.named) as object;
    this.plain = plainOf(this.keyed) as object;
  }

  /** The state has moved on (`gone` ticks): both walks, both applications — which must agree. Answers the patch. */
  tick(state: object, gone: number, what: string): StatePatch | null {
    const a = diffInto(this.named, state, gone, this.view);
    const b = diffInto(this.keyed, state, gone, this.view);
    // (The same fields said, each the same to the bit — in whatever order: a walker marks by the plan's, a walk by keys by the record's.)
    if (hashValue(sorted(a)) !== hashValue(sorted(b)) || text(sorted(a)) !== text(sorted(b))) expect({ what, patch: sorted(a) }).toEqual({ what, patch: sorted(b) });
    applyPatch(this.copy, a, this.steps(false), gone, this.view);
    applyPatch(this.plain, b, this.steps(true), gone, this.view);
    return a;
  }

  /** Everything both ends hold is the same, either way — and the client's copy is what its server holds that it has. */
  check(what: string): void {
    const held = text(plainOf(this.named));
    if (held !== text(plainOf(this.keyed))) expect({ what, shadow: plainOf(this.named) }).toEqual({ what, shadow: plainOf(this.keyed) });
    expect({ what, rests: rests(this.named) }).toEqual({ what, rests: rests(this.keyed) });
    const copy = text(this.copy);
    if (copy !== text(this.plain)) expect({ what, copy: this.copy }).toEqual({ what, copy: this.plain });
    // (A copy is its server's shadow as the canonical hash has it: a zero's sign is nobody's — net/delta.ts.)
    const same = text(this.copy, false) === text(plainOf(this.named), false);
    if (!same) expect({ what, copy: this.copy }).toEqual({ what, copy: plainOf(this.named) as object });
    if (copy !== text(this.plain) || !same) throw new Error(`${what}: the two ways differ (in a key's place, a zero's sign or a number that is none)`);
  }
}

/** JSON, but a number that JSON has no word for — and a zero's sign — written out. */
const sign = (_key: string, value: unknown): unknown => (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0)) ? `#${Object.is(value, -0) ? "-0" : value}` : value);
const unsigned = (_key: string, value: unknown): unknown => (typeof value === "number" && !Number.isFinite(value) ? `#${value}` : value);
/** A value as text, to the last bit and the order of its keys (`zeros`: a zero's sign too). */
const text = (value: unknown, zeros = true): string => JSON.stringify(value, zeros ? sign : unsigned);

/** A patch with every object's keys in one order. */
function sorted(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sorted);
  const out: Rec = {};
  for (const key of Object.keys(value).sort()) out[key] = sorted((value as Rec)[key]);
  return out;
}

const none = new Map<number, never>();

describe("a state walked by name is walked as by its keys", () => {
  const matches: readonly WireMatch[] = [...MATCHES, { name: "a team deathmatch, 5 v 5 on Dust Yard", recipe: TDM_5V5, seconds: 8 }];
  for (const match of matches) {
    test(`${match.name}: single player's state, and each player's share to the bit and at precision — the same patches, shadows and copies, tick by tick`, () => {
      const { sim } = createMatch(match.recipe);
      const interest = new Interest(sim);
      const ids = [...sim.state.soldiers.map((s) => s.id), -1];
      const share = (i: number): SimState => interest.share(i, ids[i]!, []).state;
      // (The sim's own state, as the page's own client is sent it; then every player's, and a watcher's.)
      const whole = new Twin(sim.state, { known: true });
      const exact = ids.map((_, i) => new Twin(share(i), { known: true }));
      const precise = ids.map((you, i) => new Twin(share(i), { known: true, precise: true }, { you }));
      const ticks = Math.min(match.seconds, 8) * 64;
      let said = 0;
      for (let t = 1; t <= ticks; t++) {
        sim.step(match.drive?.(sim, t) ?? none);
        if (whole.tick(sim.state, 1, `tick ${t}, the whole`) !== null) said++;
        for (let i = 0; i < ids.length; i++) {
          const state = share(i);
          exact[i]!.tick(state, 1, `tick ${t}, the share of ${ids[i]}`);
          precise[i]!.tick(state, 1, `tick ${t}, the share of ${ids[i]} at precision`);
        }
        if (t % 16 !== 0 && t !== ticks) continue;
        whole.check(`tick ${t}, the whole`);
        for (let i = 0; i < ids.length; i++) {
          exact[i]!.check(`tick ${t}, the share of ${ids[i]}`);
          precise[i]!.check(`tick ${t}, the share of ${ids[i]} at precision`);
        }
      }
      expect(said).toBeGreaterThan(ticks / 2);
    }, 240_000);
  }
});

// ---------------------------------------------------------------- records that hold anything

/** A match a second in: records of every sort the walkers read. */
function records(): { soldier: Rec; pickup: Rec; item: Rec; state: SimState } {
  const { sim } = createMatch({ mode: "tdm", map: MATCHES[0]!.recipe.map, bots: [2, 2], seed: 9 });
  for (let t = 0; t < 64; t++) sim.step(none);
  const state = clonePlain(sim.state) as SimState;
  const soldier = state.soldiers[0] as unknown as Rec;
  const pickup = state.entities.find((e) => e.kind === "pickup") as unknown as Rec;
  if (!pickup) throw new Error("The match has no weapon on the floor");
  return { soldier, pickup, item: (soldier.items as Rec[])[0]!, state };
}

const planOf = (name: string) => (way: PlanWay): Plan => {
  const plan = tablePlans(way).find((p) => p.name === name);
  if (!plan) throw new Error(`No plan of a ${name}`);
  return plan;
};

/** What a field may come to hold, whatever it held. */
const ODD: readonly Plain[] = [0, -0, 1, -1, 0.5, 1e-9, 1e9, Number.NaN, Number.POSITIVE_INFINITY, null, true, false, "", "x", [], [1, 2], { a: 1 }];

describe("a record that holds anything at all", () => {
  const sorts = [
    { what: "a soldier", plan: "soldier", pick: () => records().soldier, way: { known: true } },
    { what: "another's soldier, at precision", plan: "soldier (another's)", pick: () => records().soldier, way: { known: true, precise: true } },
    { what: "a weapon on the floor", plan: "entity pickup", pick: () => records().pickup, way: { known: true } },
    { what: "a weapon on the floor, at precision", plan: "entity pickup", pick: () => records().pickup, way: { known: true, precise: true } },
    { what: "an item", plan: "item", pick: () => records().item, way: { known: true } },
  ] as const;
  for (const sort of sorts) {
    test(`${sort.what}: its fields set to anything, taken away and put back, its steps kept and broken — walked by name as by its keys`, () => {
      const rng = new Rng(0x5eed + sort.what.length);
      const plan = planOf(sort.plan);
      const live = sort.pick();
      // (A client has one plan of a soldier, whoever's it is.)
      const twin = new Twin(live, sort.way, NO_VIEW, plan, (bare) => planOf(sort.plan.startsWith("soldier") ? "soldier" : sort.plan)({ bare }));
      const table = plan(sort.way);
      // (Fields the walk passes over with nothing in the copy, and keys no table names, are let be: a walker never
      // looks at those, and what they do is nobody's — "a record whose keys were turned" has its own test.)
      const fields = table.names.filter((key) => !table.fields[key]!.skip || table.fields[key]!.rest);
      const steps = table.steps;
      for (let t = 1; t <= 3000; t++) {
        // Its steps, mostly kept: each field that moves by itself moves as its step says, or stays, or jumps.
        for (const { key, step } of steps) {
          const a = live[key];
          if (typeof a !== "number" || !rng.chance(0.8)) continue;
          const by = step.by === undefined ? undefined : live[step.by];
          if (step.while !== undefined && !live[step.while]) continue;
          if (step.kind === "up") live[key] = step.cap === undefined ? up1(a) : Math.min(step.cap, up1(a));
          else if (step.kind === "down") live[key] = down1(a);
          else if (step.kind === "count") live[key] = a + 1;
          else if (step.kind === "by" && typeof by === "number") live[key] = by1(a, by);
        }
        // Now and then, anything: a field set to something odd, a little off, taken away, put back.
        const changes = rng.chance(0.5) ? 0 : rng.int(1, 4);
        const taken = new Set<string>();
        for (let c = 0; c < changes; c++) {
          const key = rng.pick(fields);
          const how = rng.next();
          const was = live[key];
          // (Taken away and put back in one tick, a key has only changed its place: the next test's.)
          if (taken.has(key)) continue;
          if (how < 0.35) live[key] = clonePlain(rng.pick(ODD));
          else if (how < 0.7 && typeof was === "number") live[key] = was + rng.pick([1 / 64, -1 / 64, 1 / 4096, 1e-7, 0.37, -3]);
          else if (how < 0.8) {
            if (delete live[key]) taken.add(key);
          } else if (how < 0.9) live[key] = rng.pick([0, 1.5, 12.25, -7]);
          else live[key] = rng.chance(0.5) ? 0 : 1;
        }
        // (A tick gone by, mostly; none, or several, now and then.)
        const gone = rng.chance(0.9) ? 1 : rng.pick([0, 2, 3]);
        twin.tick(live, gone, `${sort.what}, round ${t}`);
        if (t % 8 === 0) twin.check(`${sort.what}, round ${t}`);
      }
    });
  }

  test("a record whose keys were turned, or that took a key no table names, is put right in its turn: within a second", () => {
    const { soldier } = records();
    const plan = planOf("soldier");
    const turned = (): unknown => plainOf(shadowOf(soldier, plan({ known: true })));
    for (const turn of ["turned", "a key more"] as const) {
      const shadow = shadowOf(soldier, plan({ known: true }));
      const copy = plainOf(shadow) as object;
      const steps = planOf("soldier")({});
      applyPatch(copy, diffInto(shadow, soldier, 1), steps, 1);
      if (turn === "turned") {
        // (The same fields, one of them last now: no value changed.)
        const aim = soldier.aim;
        delete soldier.aim;
        soldier.aim = aim;
      } else soldier.whim = 7;
      let walks = 0;
      let whole = false;
      while (!whole && walks < VERIFY + 1) {
        const patch = diffInto(shadow, soldier, 1);
        walks++;
        applyPatch(copy, patch, steps, 1);
        whole = patch !== null && "w" in patch;
      }
      expect({ turn, whole, late: walks > VERIFY }).toEqual({ turn, whole: true, late: false });
      // The copy has its keys as the server would send them whole — and never the key nobody classed.
      expect(Object.keys(copy)).toEqual(Object.keys(turned() as object));
      expect(Object.keys(copy).includes("whim")).toBe(false);
      // (What would move and does not is said once more — it rests — and then there is nothing to say.)
      applyPatch(copy, diffInto(shadow, soldier, 1), steps, 1);
      expect(diffInto(shadow, soldier, 1)).toBeNull();
      expect(text(copy)).toBe(text(plainOf(shadow)));
    }
  });
});
