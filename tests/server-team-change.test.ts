/**
 * The team menu as a dedicated server takes it (server/team-change.ts; CS's jointeam and spectate), with real clients'
 * drivers at the other end of loopback links through the wire's bytes: a client that has its seat asks to watch or to
 * play elsewhere and is put there as its mode says — its old place left as a leaver leaves one, its soldier fallen on
 * another side, nobody's kill —, or told why not in words, with nothing changed. A spectator is sent the whole match,
 * Strike's too.
 */
import { describe, expect, test } from "bun:test";
import type { SimEventMap } from "../src/sim/events";
import type { SimState } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { teamDef } from "../src/sim/teams/teams";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { held, type Held } from "./holding-fixtures";
import { killTeam } from "./net-strike-fixtures";

/** Short clocks: a second of freeze, a long round, a second of its end. */
const QUICK = { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 2 } as const;
const strike = (more: Readonly<Record<string, unknown>> = {}): Held => held({ mode: "strike", map: "dust-yard", bots: "2v2", maxPlayers: 4, modeOptions: QUICK, ...more });
const phase = (h: Held): string => strikeOf(h.dedicated.match.sim.state)!.phase;
/** Through the freeze: the round is live. */
function live(h: Held): void {
  for (let i = 0; i < 300 && phase(h) !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
}
/** What the server holds that `name`'s seat has of the match. */
const shareOf = (h: Held, name: string): SimState => h.dedicated.match.heldBy(h.seat(name)) as SimState;
/** The deaths the server's sim says, from now on. */
function deaths(h: Held): SimEventMap["death"][] {
  const out: SimEventMap["death"][] = [];
  h.dedicated.match.sim.events.on("death", (e) => void out.push(e));
  return out;
}

describe("in Team Deathmatch", () => {
  test("play, then watch, then play: a bot keeps the body, the spectator is sent everything, and it is back on the side it asks for at once", () => {
    const h = held();
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(0.1);
    const body = ada.you;
    ada.driver.change(undefined, true);
    h.pass(1 / 64);
    expect([ada.you, ada.driver.watcher, ada.driver.team.pending, ada.driver.team.refused]).toEqual([-1, { side: -1, waits: false }, false, null]);
    // Its body is a bot's now, alive where it stood, under the bot's name; Ada is a watcher on the roster.
    expect([sim.soldier(body)?.isBot, sim.soldier(body)?.alive, h.soldier("Ada"), sim.state.watchers]).toEqual([true, true, undefined, [{ id: -2, name: "Ada", team: -1 }]]);
    expect(h.log.some((l) => /^team: "Ada" \(client 1\) leaves its place; .+ has its body; 0 playing$/.test(l))).toBe(true);
    expect(h.log).toContain('team: "Ada" (client 1) watches; 1 watching');
    // Sent everything: every body in the match is in her share, and her replica is it.
    h.pass(0.5);
    expect([shareOf(h, "Ada").soldiers.length, ada.same()]).toEqual([sim.state.soldiers.length, true]);
    ada.driver.change(1);
    h.pass(1 / 64);
    const back = sim.soldier(ada.you);
    expect([ada.you >= 0, back?.team, back?.alive, back?.name, ada.driver.watcher, sim.state.watchers]).toEqual([true, 1, true, "Ada", null, undefined]);
  });

  test("another side while alive: the soldier falls — nobody's kill, nothing scored, no row in the feed —, its bot has the body, and the player is on the new side at once", () => {
    const h = held();
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(0.1);
    const body = ada.you;
    const said = deaths(h);
    const kills = (): number => sim.state.soldiers.reduce((n, s) => n + s.kills, 0);
    const scores = sim.state.teams.map((t) => t.score);
    const before = kills();
    ada.driver.change(1);
    h.pass(1 / 64);
    expect([sim.soldier(body)?.alive, sim.soldier(body)?.isBot, sim.soldier(body)?.team, said.map((e) => [e.victimId, e.killerId, e.switched])]).toEqual([false, true, 0, [[body, -1, true]]]);
    expect([kills(), sim.state.teams.map((t) => t.score)]).toEqual([before, scores]);
    expect([sim.soldier(ada.you)?.team, sim.soldier(ada.you)?.alive, ada.driver.watcher]).toEqual([1, true, null]);
    expect(h.log.some((l) => l.startsWith('team: "Ada" (client 1) leaves its place, its soldier fallen;'))).toBe(true);
    // (Whoever does not see it fall is told no kill: nothing for a feed.)
    expect(h.log.some((l) => l.startsWith('team: "Ada" (client 1) plays for'))).toBe(true);
  });

  test("refused in words, nothing changed: its own side, a full side, a side that is none — and to watch where the match allows no spectators", () => {
    const h = held({ bots: "1v1", maxPlayers: 2 });
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready(0);
    bo.ready(1);
    h.pass(0.1);
    const me = ada.you;
    const ask = (side?: number, watch = false): string | null => {
      ada.driver.change(side, watch);
      h.pass(1 / 64);
      return ada.driver.team.refused;
    };
    const [ours, theirs] = [teamDef(sim.state, 0).name, teamDef(sim.state, 1).name];
    expect(ask(0)).toBe(`You are playing for ${ours} already.`);
    expect(ask(1)).toBe(`${theirs} is full: 1 of 1 are playing for it. Pick another side.`);
    expect(ask(7)).toBe("There is no such side in this game.");
    // Auto counts her out: her side is the smaller one, and she stays.
    expect(ask()).toBe(`You are playing for ${ours} already.`);
    h.dedicated.run("mp.allow_spectators 0");
    expect(ask(undefined, true)).toBe("This match allows no spectators.");
    expect([ada.you, sim.soldier(me)?.isBot, ada.driver.watcher, ada.driver.waiting, ada.driver.team.said]).toEqual([me, false, null, false, 5]);
  });

  test("a spectator stays one when spectators are turned off (as in CS) and comes back to play by its menu; one already watching is told so", () => {
    const h = held();
    const ada = h.join("Ada");
    ada.watch();
    h.pass(0.1);
    ada.driver.change(undefined, true);
    h.pass(1 / 64);
    expect(ada.driver.team.refused).toBe("You are spectating already.");
    h.dedicated.run("mp.allow_spectators 0");
    h.pass(0.5);
    expect([ada.driver.watcher, shareOf(h, "Ada").soldiers.length]).toEqual([{ side: -1, waits: false }, h.dedicated.match.sim.state.soldiers.length]);
    ada.driver.change();
    h.pass(1 / 64);
    expect([ada.you >= 0, ada.driver.watcher]).toEqual([true, null]);
  });
});

describe("in Strike", () => {
  test("in Strike Practice a spectator is sent everything where a dead player of a side is sent its side's (Team only); competitive Strike refuses spectators by default", () => {
    const comp = strike();
    const compEve = comp.join("Eve", "10.0.0.4");
    compEve.watch();
    comp.pass(1 / 64);
    expect(compEve.driver.watcher).toBeNull();

    const h = strike({ mode: "strike-practice" });
    const sim = h.dedicated.match.sim;
    const bo = h.join("Bo", "10.0.0.2");
    bo.ready(0);
    live(h);
    const eve = h.join("Eve", "10.0.0.3");
    eve.watch();
    h.pass(2 / 64);
    expect([eve.driver.watcher, eve.you]).toEqual([{ side: -1, waits: false }, -1]);
    // Bo falls: his side's living eyes are his to watch through (Team only), and no more.
    const raiders = sim.state.soldiers.filter((s) => s.team === 0 && s.id !== bo.you);
    const enemy = sim.state.soldiers.find((s) => s.team === 1)!;
    applyDamage(sim, bo.you, blow({ damage: 500, source: "ak47" }));
    // The Raiders in one corner, the enemy in the far one: out of their sight.
    for (const r of raiders) sim.dispatch({ type: "teleport", id: r.id, x: 2.5, y: 2.5 });
    sim.dispatch({ type: "teleport", id: enemy.id, x: sim.map.data.w - 2.5, y: sim.map.data.h - 2.5 });
    h.dedicated.match.sync();
    h.pass(2 / 64);
    const has = (name: string): boolean => shareOf(h, name).soldiers.some((s) => s.id === enemy.id);
    expect([sim.soldier(bo.you)?.alive, has("Eve"), has("Bo"), shareOf(h, "Eve").soldiers.length]).toEqual([false, true, false, sim.state.soldiers.length]);
    expect([eve.same(), bo.same()]).toEqual([true, true]);
  });

  test("play, then spectate mid-round (with allowSpectators enabled): stays bound to own side in competitive Strike; back to play, it watches with its new side until the next freeze, then plays", () => {
    const h = strike({ rules: { botsAi: false, allowSpectators: true } });
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    ada.ready(0);
    live(h);
    const body = ada.you;
    ada.driver.change(undefined, true);
    h.pass(1 / 64);
    // Side-restricted competitive Strike binds Ada to her own side (0), never omniscient (-1).
    expect([ada.you, ada.driver.watcher, sim.soldier(body)?.isBot, sim.soldier(body)?.alive]).toEqual([-1, { side: 0, waits: false }, true, true]);
    ada.driver.change(1);
    h.pass(1 / 64);
    // Mid-round: she watches with the side she will play for, and the bots stay as they are.
    const bots = sim.state.soldiers.filter((s) => s.isBot).map((s) => s.id);
    expect([ada.you, ada.driver.watcher, sim.state.watchers]).toEqual([-1, { side: 1, waits: true }, [{ id: -2, name: "Ada", team: 1 }]]);
    expect(h.log).toContain('ready: "Ada" (client 1) came late: it watches with ' + teamDef(sim.state, 1).name + " until the mode lets it in");
    expect(sim.state.soldiers.filter((s) => s.isBot).map((s) => s.id)).toEqual(bots);
    killTeam(sim, 0);
    for (let i = 0; i < 64 * 10 && ada.you < 0; i++) h.pass(1 / 64);
    expect([phase(h), sim.soldier(ada.you)?.team, sim.soldier(ada.you)?.isBot, ada.driver.watcher]).toEqual([STRIKE_PHASE.Freeze, 1, false, null]);
  });

  test("another side mid-round: the soldier falls and stays down in its bot's hands; the player watches with its new side until the next freeze — in the freeze it simply changes", () => {
    const h = strike();
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    ada.ready(0);
    live(h);
    const body = ada.you;
    const said = deaths(h);
    ada.driver.change(1);
    h.pass(1 / 64);
    expect([sim.soldier(body)?.alive, sim.soldier(body)?.isBot, said.map((e) => e.switched), ada.driver.watcher]).toEqual([false, true, [true], { side: 1, waits: true }]);
    killTeam(sim, 0);
    for (let i = 0; i < 64 * 10 && ada.you < 0; i++) h.pass(1 / 64);
    expect([phase(h), sim.soldier(ada.you)?.team]).toEqual([STRIKE_PHASE.Freeze, 1]);
    // In the freeze nothing is lost by changing: her soldier is left to its bot as it stands, and she plays for the other side at once.
    const now = ada.you;
    ada.driver.change(0);
    h.pass(1 / 64);
    expect([said.filter((e) => e.switched).length, sim.soldier(now)?.alive, sim.soldier(now)?.isBot, sim.soldier(ada.you)?.team, sim.soldier(ada.you)?.alive]).toEqual([1, true, true, 0, true]);
  });
});
