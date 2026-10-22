/**
 * Auto team balance as a dedicated server keeps it (server/team-balance.ts; CS's mp_autoteambalance): off, uneven sides
 * stay so; on, a side with two players more gives its newest to the smaller one once that loses nothing — dead in Team
 * Deathmatch, in the freeze in Strike, never mid-round — and everyone is told.
 */
import { describe, expect, test } from "bun:test";
import { ruleById, variableOf, ruleOfVariable } from "../src/sim/match-rules";
import { DEFAULT_RULES } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { teamDef } from "../src/sim/teams/teams";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { held, type Held, type TestClient } from "./holding-fixtures";
import { killTeam } from "./net-strike-fixtures";

const QUICK = { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 2 } as const;
const balanced = { botsAi: false, autoTeamBalance: true };
const sides = (h: Held, names: readonly string[]): number[] => names.map((n) => h.soldier(n)?.team ?? -1);
/** Three players who all ask for the first side, past their spawn's protection. */
function three(h: Held): TestClient[] {
  const all = ["Ada", "Bo", "Cy"].map((name, i) => h.join(name, `10.0.0.${i + 1}`));
  for (const c of all) c.ready(0);
  h.pass(3);
  return all;
}
/** The lines of its HUD's feed the server said to client `c`. */
const told = (c: TestClient): string[] => c.got.flatMap((m) => (m.t === "say" ? [m.text] : []));

test("the rule: off by default, a host's, with CS's name too", () => {
  const def = ruleById("autoTeamBalance")!;
  expect([variableOf(def), ruleOfVariable("mp_autoteambalance")?.id, DEFAULT_RULES.autoTeamBalance, def.host]).toEqual(["mp.auto_team_balance", "autoTeamBalance", false, true]);
});

describe("in Team Deathmatch", () => {
  test("off: three on one side stay there, dead or alive", () => {
    const h = held({ bots: "3v3", maxPlayers: 6 });
    three(h);
    applyDamage(h.dedicated.match.sim, h.soldier("Cy")!.id, blow({ damage: 500, source: "ak47" }));
    h.pass(1);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 0, 0]);
  });

  test("on: nobody alive is moved; the newest is, once dead, and everyone is told", () => {
    const h = held({ bots: "3v3", maxPlayers: 6, rules: balanced });
    const [ada] = three(h);
    h.pass(1);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 0, 0]);
    applyDamage(h.dedicated.match.sim, h.soldier("Cy")!.id, blow({ damage: 500, source: "ak47" }));
    h.pass(0.5);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 0, 1]);
    expect(told(ada!)).toEqual([`Cy was moved to ${teamDef(h.dedicated.match.sim.state, 1).name} to balance the teams.`]);
    expect(h.log.some((l) => l.startsWith('team: "Cy" (client 3) plays for'))).toBe(true);
    // Two against one is even enough: Bo, dead too, stays.
    applyDamage(h.dedicated.match.sim, h.soldier("Bo")!.id, blow({ damage: 500, source: "ak47" }));
    h.pass(0.5);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 0, 1]);
  });

  test("turned on in play by the console", () => {
    const h = held({ bots: "3v3", maxPlayers: 6 });
    three(h);
    applyDamage(h.dedicated.match.sim, h.soldier("Bo")!.id, blow({ damage: 500, source: "ak47" }));
    h.pass(0.5);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 0, 0]);
    h.dedicated.run("mp_autoteambalance 1");
    h.pass(0.5);
    expect(sides(h, ["Ada", "Bo", "Cy"])).toEqual([0, 1, 0]);
  });
});

describe("in Strike", () => {
  test("never mid-round, dead or not; at the next freeze the newest goes to the smaller side", () => {
    const h = held({ mode: "strike", map: "dust-yard", bots: "3v3", maxPlayers: 6, modeOptions: QUICK });
    const sim = h.dedicated.match.sim;
    const phase = (): string => strikeOf(sim.state)!.phase;
    three(h);
    for (let i = 0; i < 300 && phase() !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
    h.dedicated.run("mp_autoteambalance 1");
    applyDamage(sim, h.soldier("Cy")!.id, blow({ damage: 500, source: "ak47" }));
    h.pass(1);
    expect([phase(), ...sides(h, ["Ada", "Bo", "Cy"])]).toEqual([STRIKE_PHASE.Live, 0, 0, 0]);
    killTeam(sim, 1);
    for (let i = 0; i < 64 * 10 && phase() !== STRIKE_PHASE.Freeze; i++) h.pass(1 / 64);
    h.pass(0.5);
    expect([phase(), ...sides(h, ["Ada", "Bo", "Cy"])]).toEqual([STRIKE_PHASE.Freeze, 0, 0, 1]);
  });
});
