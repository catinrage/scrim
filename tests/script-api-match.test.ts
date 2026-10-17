/**
 * The API's match, rules and items (M10 SC3, layers 1 and 3: src/script/guest/match.ts, rules.ts over
 * src/script/host/natives/match.ts): teams and scores, a match ended at a script's word (its matchEnd hooks asked as
 * ever), Strike's rounds moved on, the match's rules read and set (held to their ranges), the items' definitions read
 * whole and tuned — for everyone and for one player — where the sim fires and sells them.
 */
import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { askBuy } from "../src/sim/hooks/economy";
import { askFire } from "../src/sim/hooks/items";
import { strikeOf } from "../src/sim/strike/state";
import { matchOf } from "../src/sim/teams/match";
import type { ReplayRecipe } from "../src/sim/replay";
import { hostedMatch, run, source } from "./script-host-fixtures";

const TDM: ReplayRecipe = { mode: "tdm", map: "dust-yard", bots: [2, 2], seed: 0x31, options: { rules: { botsAi: false } } };
const STRIKE: ReplayRecipe = { mode: "strike", map: "dust-strike", bots: [2, 2], seed: 0x32, options: { rules: { botsAi: false } } };

async function probe(recipe: ReplayRecipe, body: string, ticks = 3) {
  const code = `import * as s from "scrim"; const { players, match, rules, items, store, hook } = s; const out = {};
    ${body}; store.set("out", out);`;
  const h = await hostedMatch(recipe, [source("probe", code)]);
  run(h.sim, ticks);
  const errors = h.lines().filter((l) => l.includes(" error: "));
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { out: h.sim.state.scripts!.bags.probe!.data.out as Record<string, unknown>, sim: h.sim, h };
}

describe("the match", () => {
  test("its mode, teams, scores and knobs; whom each team fights", async () => {
    const { out, sim } = await probe(TDM, `out.mode = match.mode; out.teams = match.teams().map((t) => [t.index, t.id]); out.set = match.setScore(1, 9); out.score = match.score(1); out.enemies = [match.enemies(0, 1), match.enemies(0, 0)]; out.limit = match.option("scoreLimit"); out.none = match.option("noSuchKnob") ?? null; out.round = match.round; out.phase = match.phase;`);
    expect(out).toEqual({ mode: "tdm", teams: sim.state.teams.map((t, i) => [i, t.def]), set: true, score: 9, enemies: [true, false], limit: 25, none: null, round: 0, phase: "" });
    expect(sim.state.teams[1]!.score).toBe(9);
  });

  test("ended at a script's word: its matchEnd hooks are asked as ever (one may play on), then it is over, won by the team named", async () => {
    const code = `let asked = 0; hook("matchEnd", (p) => { asked++; store.set("asked", asked); return asked === 1 ? null : undefined; });
      s.after(2 / 64, () => { out.first = match.end(1); out.second = match.end(1); out.over = match.over; store.set("out", out); });`;
    const { sim } = await probe(TDM, code, 4);
    const bag = sim.state.scripts!.bags.probe!.data;
    expect(bag.out).toEqual({ first: false, second: true, over: true });
    expect(bag.asked).toBe(2);
    expect(matchOf(sim.state)).toMatchObject({ phase: "over", winner: 1, endedBy: "script" });
  });

  test("Strike's rounds at a script's word: the freeze ended, the round won, the next round, the match ended", async () => {
    const code = `s.after(2 / 64, () => {
        out.phase0 = match.phase; out.round0 = match.round; out.live = match.startRound(); out.phase1 = match.phase;
        out.won = match.endRound(0, "bombed"); out.phase2 = match.phase; out.next = match.nextRound(); out.round1 = match.round;
        out.ended = match.end(1); out.phase3 = match.phase; store.set("out", out); });`;
    const { sim } = await probe(STRIKE, code, 4);
    expect(sim.state.scripts!.bags.probe!.data.out).toEqual({ phase0: "freeze", round0: 1, live: true, phase1: "live", won: true, phase2: "over", next: true, round1: 2, ended: true, phase3: "end" });
    expect(strikeOf(sim.state)!.champion).toBe(1);
    expect(sim.state.teams[0]!.score).toBe(1);
  });
});

describe("the rules", () => {
  test("read and set as the setRules action writes them: held to their ranges, refused for no such rule or a wrong kind", async () => {
    const { out, sim } = await probe(TDM, `out.ff = rules.get("friendlyFire"); out.set = rules.set("friendlyFire", true); out.scale = rules.set("damageScale", 99); out.bad = [rules.set("noSuchRule", 1), rules.set("friendlyFire", "yes")]; out.none = rules.get("noSuchRule") ?? null; out.all = Object.keys(rules.all()).length;`);
    expect(out).toEqual({ ff: false, set: true, scale: true, bad: [false, false], none: null, all: Object.keys(sim.state.rules).length });
    expect([sim.state.rules.friendlyFire, sim.state.rules.damageScale]).toEqual([true, 10]);
  });
});

describe("the items", () => {
  test("every definition read whole; tuned for everyone and for one player where it fires (damage, spread) and where it is sold (price)", async () => {
    const code = `const a = players.all()[0];
      out.listed = items.list().includes("ak47"); const d = items.def("ak47"); out.def = [d.id, d.category]; out.none = items.def("no-such-item");
      items.tune("deagle", { damage: 2, spread: 0.5, price: 100 }); items.tuneFor(a.id, "deagle", { damage: 3 });
      out.mine = items.tuning("deagle", a.id); out.everyone = items.tuning("deagle");
      out.bad = (() => { try { items.tune("deagle", { recoil: 2 }); return "taken"; } catch (e) { return e.message; } })();`;
    const { out, sim } = await probe(TDM, code, 2);
    expect(out).toMatchObject({ listed: true, def: ["ak47", ITEMS.get("ak47").category], none: null, mine: { damage: 3, spread: 0.5, price: 100 }, everyone: { damage: 2, spread: 0.5, price: 100 } });
    expect(out.bad).toContain(`no "recoil"`);
    // Where the sim asks: a round about to go off, a purchase about to be made.
    const [a, b] = [sim.state.soldiers[0]!, sim.state.soldiers[1]!];
    const action = { damage: 50, spread: { base: 0.1, scoped: 0.1, moving: 0.2 } };
    const deagle = ITEMS.get("deagle");
    let fired = null as { a: unknown; b: unknown; ak: unknown } | null;
    let price: unknown = null;
    sim.hooks.postStep.add((ctx) => {
      fired = { a: askFire(ctx, ctx.hooks.fire, a.id, deagle, 1, action), b: askFire(ctx, ctx.hooks.fire, b.id, deagle, 2, action), ak: askFire(ctx, ctx.hooks.fire, b.id, ITEMS.get("ak47"), 3, action) };
      price = askBuy(ctx, ctx.hooks.buy, b.id, "deagle", 700);
    });
    run(sim, 1);
    expect(fired).toEqual({ a: { damage: 150, spread: { base: 0.05, scoped: 0.05, moving: 0.1 } }, b: { damage: 100, spread: { base: 0.05, scoped: 0.05, moving: 0.1 } }, ak: action });
    expect(price).toBe(100);
  });
});
