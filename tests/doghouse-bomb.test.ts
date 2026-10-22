/** The real Doghouse script runs the shared planted-bomb objective, including its end-of-round ordering. */
import { expect, test } from "bun:test";
import { BOMB } from "../src/sim/strike/bomb";
import { bombCarried } from "../src/sim/strike/bomb-read";
import { matchOf } from "../src/sim/teams/match";
import { regionsOf } from "../src/sim/map-regions";
import { idleCommand } from "../src/sim/command";
import { example, hostedMatch, run, source } from "./script-host-fixtures";
import { holdUse, plant, stand } from "./strike-bomb-fixtures";

const recipe = { mode: "tdm", map: "doghouse", bots: [2, 2], seed: 0xd096, options: { rules: { botsAi: false }, modeOptions: { scoreLimit: 0, timeLimit: 0, intermission: 1 } } } as const;
const control = source("test-control", `import { command, players } from "scrim";
 command("test.killRaiders", () => { for (const p of players.alive()) if (p.team === 0) p.damage(10000); });`);

async function scene() {
  const h = await hostedMatch(recipe, [example("doghouse.ts"), control]);
  run(h.sim, 150);
  const carrier = h.sim.state.soldiers.find(s => bombCarried(s))!;
  const site = regionsOf(h.sim.map.data, "site")[0]!;
  expect(carrier).toBeDefined();
  expect(carrier.team).toBe(0);
  expect(site.name).toBe("A");
  const initialHour = h.sim.state.env!.hour;
  stand(h.sim, carrier, site.x, site.y);
  plant(h.sim, carrier);
  const bomb = h.sim.world.all(BOMB).find(e => e.state === "planted")!;
  expect(bomb).toBeDefined();
  return { ...h, carrier, bomb, site, initialHour };
}

test("one Raiders cell has the real bomb; the marked site is in the connected arena", async () => {
  const h = await hostedMatch(recipe, [example("doghouse.ts")]);
  try {
    const bag = h.sim.state.scripts!.bags.doghouse!;
    const cells = bag.data.cells as unknown as { weapon: string; pickup: number }[];
    expect(cells.filter(c => c.weapon === "c4")).toHaveLength(1);
    expect(cells[0]!.weapon).toBe("c4");
    expect(h.sim.world.get(cells[0]!.pickup)?.kind).toBe("bomb");
    const assigned = h.sim.state.soldiers.filter(s => bag.soldiers[String(s.id)]?.cell === 0);
    expect(assigned).toHaveLength(1);
    expect(assigned[0]!.team).toBe(0);
    expect(regionsOf(h.sim.map.data, "site")).toHaveLength(1);
    expect(h.sim.map.isWalkable(48, 36)).toBe(true);
  } finally { h.host.close(); }
});

test("detonation awards Raiders before blast casualties can turn it into a draw", async () => {
  const h = await scene();
  try {
    for (const s of h.sim.state.soldiers) stand(h.sim, s, h.bomb.x, h.bomb.y);
    run(h.sim, 40 * 64);
    expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0 });
    expect(h.sim.state.scripts!.bags.doghouse!.data["wins:0"]).toBe(1);
    expect(h.reports.filter(r => r.level === "error")).toEqual([]);
  } finally { h.host.close(); }
}, 60_000);

test("a planted bomb keeps fighting for dead Raiders and outlasts the round timer", async () => {
  const h = await scene();
  try {
    expect(h.host.setRule("dh.round_time", 15)).toBe(true);
    h.host.runCommand("test.killRaiders", []);
    run(h.sim, 20 * 64);
    expect(h.sim.state.soldiers.filter(s => s.team === 0).every(s => !s.alive)).toBe(true);
    expect(matchOf(h.sim.state)?.phase).toBe("play");
    expect(h.bomb.state).toBe("planted");
    run(h.sim, 20 * 64);
    expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 0 });
  } finally { h.host.close(); }
}, 60_000);

test("Task Force can defuse; a new round clears the bomb and chooses a different hour", async () => {
  const h = await scene();
  try {
    const defender = h.sim.state.soldiers.find(s => s.team === 1)!;
    stand(h.sim, defender, h.bomb.x, h.bomb.y);
    holdUse(h.sim, defender, 10.2);
    expect(h.bomb.state).toBe("defused");
    expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 1 });
    run(h.sim, 65);
    expect(h.sim.state.scripts!.bags.doghouse!.data.round).toBe(2);
    expect(h.sim.world.get(h.bomb.id)).toBeUndefined();
    expect(h.sim.state.env!.hour).not.toBe(h.initialHour);
    expect(h.reports.filter(r => r.level === "error")).toEqual([]);
  } finally { h.host.close(); }
}, 60_000);

test("ordinary Doghouse bots plant and defuse through their normal commands", async () => {
  const h = await hostedMatch(recipe, [example("doghouse.ts")]);
  try {
    run(h.sim, 150);
    const carrier = h.sim.state.soldiers.find(s => bombCarried(s))!;
    const defender = h.sim.state.soldiers.find(s => s.team === 1 && s.isBot)!;
    for (const s of h.sim.state.soldiers) stand(h.sim, s, 7, 36);
    stand(h.sim, carrier, 48.5, 36.5);
    h.sim.dispatch({ type: "setRules", rules: { botsAi: true } });
    const onlyBot = (id: number, count: number) => {
      for (let i = 0; i < count && matchOf(h.sim.state)?.phase === "play"; i++) h.sim.step(new Map(h.sim.state.soldiers.filter(s => s.id !== id).map(s => [s.id, idleCommand(s.aim)])));
    };
    onlyBot(carrier.id, 7 * 64);
    const bomb = h.sim.world.all(BOMB).find(e => e.state === "planted")!;
    expect(bomb).toBeDefined();
    expect(bomb.by).toBe(carrier.id);
    stand(h.sim, carrier, 7, 36);
    stand(h.sim, defender, bomb.x, bomb.y);
    onlyBot(defender.id, 12 * 64);
    expect(bomb.state).toBe("defused");
    expect(matchOf(h.sim.state)).toMatchObject({ phase: "over", winner: 1 });
    expect(h.reports.filter(r => r.level === "error")).toEqual([]);
  } finally { h.host.close(); }
}, 60_000);
