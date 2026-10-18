import { expect, test } from "bun:test";
import { mapById } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { mayAct } from "../src/server/policy";
import { hostedMatch, source } from "./script-host-fixtures";

const RECIPE = { mode: "tdm", map: "dust-yard", bots: [1, 1], seed: 21, options: { rules: { botsAi: false } } } as const;

test("suicide is an ordinary self death, counted once, without scoring an enemy kill", () => {
  const { sim } = createMatch({ ...RECIPE, map: mapById(RECIPE.map) });
  const s = sim.state.soldiers[0]!;
  const other = sim.state.soldiers[1]!;
  expect(sim.dispatch({ type: "suicide", id: s.id })).toBe("");
  expect(s.alive).toBe(false);
  expect(s.hp).toBe(0);
  expect(s.deaths).toBe(1);
  expect(other.kills).toBe(0);
  expect(sim.dispatch({ type: "suicide", id: s.id })).not.toBe("");
  expect(s.deaths).toBe(1);
});

test("the server accepts a guest's own suicide and refuses another soldier's", () => {
  const { sim } = createMatch({ ...RECIPE, map: mapById(RECIPE.map) });
  const [s, other] = sim.state.soldiers;
  const who = { operator: false, soldier: s!.id };
  expect(mayAct(who, { type: "suicide", id: s!.id }, sim.state, { playing: false })).toBe(true);
  expect(mayAct(who, { type: "suicide", id: other!.id }, sim.state, { playing: false })).toBe(false);
});

test("a custom game can veto suicide before any death or inventory change", async () => {
  const h = await hostedMatch(RECIPE, [source("no-suicide", `import { hook } from "scrim"; hook("suicide", () => null);`)]);
  try {
    const s = h.sim.state.soldiers[0]!;
    const hp = s.hp, inventory = JSON.stringify(s.items);
    expect(h.sim.dispatch({ type: "suicide", id: s.id })).not.toBe("");
    expect(s.alive).toBe(true);
    expect(s.hp).toBe(hp);
    expect(s.deaths).toBe(0);
    expect(JSON.stringify(s.items)).toBe(inventory);
  } finally { h.host.close(); }
});

test("a suicide hook can give its own refusal and the death hook still applies", async () => {
  const h = await hostedMatch(RECIPE, [source("block-suicide", `import { hook } from "scrim"; hook("suicide", () => ({ refusal: "Finish the puzzle first" }));`)]);
  try {
    const s = h.sim.state.soldiers[0]!;
    expect(h.sim.dispatch({ type: "suicide", id: s.id })).toBe("Finish the puzzle first");
    expect(s.alive).toBe(true);
  } finally { h.host.close(); }
  const { sim } = createMatch({ ...RECIPE, map: mapById(RECIPE.map) });
  sim.hooks.death.add(() => null);
  const s = sim.state.soldiers[0]!;
  expect(sim.dispatch({ type: "suicide", id: s.id })).not.toBe("");
  expect(s.alive).toBe(true);
});
