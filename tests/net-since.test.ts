/**
 * A state's patch for a client that is some states behind (net/delta-since.ts): the shadow moves on a state at a
 * time, its walks stamping what they change, and `since(shadow, base)` is one patch against an older state — which
 * must leave the copy of a client that holds that state, or any state after it, exactly what the shadow holds.
 * Checked on records that hold anything at all, and on whole bot matches, with clients that lose states, hold old
 * ones and say late what they hold.
 */
import { describe, expect, test } from "bun:test";
import { Rng } from "../src/core/rng";
import { applyPatch, diffInto, plainOf, shadowOf, type Plain, type Shadow, type StatePatch } from "../src/net/delta";
import { along1, by1, down1, TICKS_MOST, up1, type Plan, type View } from "../src/net/delta-plan";
import { since } from "../src/net/delta-since";
import { statePlan, stepsPlan, tablePlans, type PlanWay } from "../src/net/state-plan";
import { pack, unpack } from "../src/net/wire";
import { createMatch } from "../src/sim/recipe";
import { clonePlain } from "../src/sim/snapshot";
import type { SimState } from "../src/sim/state";
import { MATCHES } from "./wire-matches";

type Rec = Record<string, unknown>;

const none = new Map<number, never>();
/** JSON, but a number that JSON has no word for written out. (A zero's sign is nobody's: the delta's equality is the canonical hash's.) */
const text = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (typeof v === "number" && !Number.isFinite(v) ? `#${v}` : v));
/** A patch as it arrives: through the wire. */
const sent = (patch: StatePatch | null): StatePatch | null => (patch === null ? null : (unpack<{ p: StatePatch }>(pack({ p: patch })).message!.p));

/**
 * A client that is sent a server's states as datagrams: it holds a copy of state `have`, and the server knows of
 * state `said` (what the client told it, a while ago). `ticks`: the sim's ticks its copy stands at.
 */
interface Client {
  readonly shadow: Shadow;
  readonly copy: object;
  have: number;
  said: number;
  ticks: number;
  /** Shares: of states lost on the way, and of states after which the server hears what the client holds. */
  readonly loss: number;
  readonly tells: number;
}

/** One state made for `c` (its number `now`, the sim `ticks` on): diffed, sent against what the server knows it holds, and — unless lost — applied. True when the client took it. */
function state(c: Client, live: object, now: number, gone: number, ticks: number, steps: Plan, view: View | undefined, rng: Rng, mustFit = true): boolean {
  diffInto(c.shadow, live, gone, view, now, c.said);
  const patch = sent(since(c.shadow, c.said));
  if (rng.chance(c.loss)) return false;
  const behind = ticks - c.ticks;
  // (Too far behind to step: a server sends such a client the state whole — not this test's.)
  if (behind > TICKS_MOST) throw new Error("the fixture let a client fall too far behind");
  applyPatch(c.copy, patch, steps, behind, view);
  c.have = now;
  c.ticks = ticks;
  if (rng.chance(c.tells)) c.said = now;
  if (mustFit && text(c.copy) !== text(plainOf(c.shadow))) expect({ state: now, copy: c.copy }).toEqual({ state: now, copy: plainOf(c.shadow) as object });
  return true;
}

function client(live: object, plan: Plan, view: View | undefined, loss: number, tells: number): Client {
  const shadow = shadowOf(live, plan, view);
  return { shadow, copy: plainOf(shadow) as object, have: 0, said: 0, ticks: 0, loss, tells };
}

/** The clients a fixture plays to: one that loses nothing and says at once what it holds, and ever worse ones. */
const LINKS = [
  { loss: 0, tells: 1 },
  { loss: 0, tells: 0.2 },
  { loss: 0.05, tells: 0.5 },
  { loss: 0.3, tells: 0.15 },
  { loss: 0.6, tells: 0.6 },
] as const;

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

/** States a record is played for. */
const STATES = 2000;

const ODD: readonly Plain[] = [0, -0, 1, -1, 0.5, 1e-9, 1e9, Number.NaN, Number.POSITIVE_INFINITY, null, true, false, "", "x", [], [1, 2], { a: 1 }, [{ id: 1, v: 2 }, { id: 2, v: 3 }], [{ id: 2, v: 5 }]];

describe("a record that holds anything at all, sent to clients that are some states behind", () => {
  const sorts = [
    { what: "a soldier", plan: "soldier", pick: () => records().soldier, way: { known: true } },
    { what: "another's soldier, at precision", plan: "soldier (another's)", pick: () => records().soldier, way: { known: true, precise: true } },
    { what: "a weapon on the floor, at precision", plan: "entity pickup", pick: () => records().pickup, way: { known: true, precise: true } },
    { what: "an item", plan: "item", pick: () => records().item, way: { known: true } },
    { what: "a soldier, whole", plan: "soldier", pick: () => records().soldier, way: {} },
  ] as const;
  for (const sort of sorts) {
    test(`${sort.what}: whatever was lost on the way and however late the server hears what a client holds, a state taken leaves its copy what the server holds that it has`, () => {
      const rng = new Rng(0xacc + sort.what.length);
      const plan = planOf(sort.plan, sort.way);
      const steps = planOf(sort.plan.startsWith("soldier") ? "soldier" : sort.plan, {});
      const live = sort.pick();
      const clients = LINKS.map((l) => client(live, plan, undefined, l.loss, l.tells));
      const fields = Object.keys(plan.fields);
      let ticks = 0;
      const taken = clients.map(() => 0);
      for (let now = 1; now <= STATES; now++) {
        const gone = rng.chance(0.9) ? 1 : rng.pick([0, 2, 3]);
        const kept = plan.steps.map(() => rng.chance(0.85));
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
        const changes = rng.chance(0.6) ? 0 : rng.int(1, 3);
        for (let c = 0; c < changes; c++) {
          const key = rng.pick(fields);
          const how = rng.next();
          const was = live[key];
          if (how < 0.3) live[key] = clonePlain(rng.pick(ODD));
          else if (how < 0.7 && typeof was === "number") live[key] = was + rng.pick([1 / 64, -1 / 64, 1 / 4096, 1e-7, 0.37, -3]);
          else if (how < 0.78) delete live[key];
          else if (how < 0.9) live[key] = rng.pick([0, 1.5, 12.25, -7]);
          else live[key] = rng.chance(0.5) ? 0 : 1;
        }
        ticks += gone;
        clients.forEach((c, i) => {
          // (One that would fall too far behind to step is sent the next state for sure: a server would send it whole.)
          const must = ticks - c.ticks > TICKS_MOST - 4;
          if (state(must ? { ...c, loss: 0 } : c, live, now, gone, ticks, steps, undefined, rng)) {
            taken[i]!++;
            if (must) Object.assign(c, { have: now, ticks, said: now });
          }
        });
      }
      // (Each took states, the worse links fewer.)
      expect(taken[0]).toBe(STATES);
      expect(taken[3]).toBeLessThan(STATES * 0.8);
      expect(taken[4]).toBeGreaterThan(STATES * 0.3);
    }, 120_000);
  }
});

describe("whole matches, sent to clients that are some states behind", () => {
  for (const match of MATCHES.slice(0, 2)) {
    test(`${match.name}: each client's copy is what its server holds that it has, after every state it takes`, () => {
      const rng = new Rng(77);
      const { sim } = createMatch(match.recipe);
      const plan = statePlan({ known: true, precise: true });
      const steps = stepsPlan();
      const views = sim.state.soldiers.slice(0, LINKS.length).map((s) => ({ you: s.id }));
      const clients = LINKS.map((l, i) => client(sim.state, plan, views[i], l.loss, l.tells));
      const said = clients.map(() => 0);
      const ticks = Math.round(match.seconds * 64);
      for (let now = 1; now <= ticks; now++) {
        sim.step(none);
        clients.forEach((c, i) => {
          const must = now - c.ticks > TICKS_MOST - 4;
          if (must) said[i]!++;
          if (state(must ? { ...c, loss: 0 } : c, sim.state, now, 1, now, steps, views[i], rng) && must) Object.assign(c, { have: now, ticks: now, said: now });
        });
      }
      // (The links did lose and lag: the worst was let catch up now and then, the best never.)
      expect(said[0]).toBe(0);
      expect(clients[4]!.have).toBeGreaterThan(ticks - TICKS_MOST);
    }, 120_000);
  }
});
