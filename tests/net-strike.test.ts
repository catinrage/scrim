/**
 * Strike over a link (sim/teams/mode-strike.ts `link`: a game hosted for friends offers it): a dedicated server playing
 * it as `bun run server --mode=strike` does, its players on real sockets of this machine — each replica its seat's
 * share at every tick (tests/net-strike-fixtures.ts `same`):
 *
 * - the ready step's team pick names Strike's sides, and each player keeps its team — its seat — through the half's
 *   swap, while what the team is (its side, its look, its spawns) changes; money and the loss ladder start again;
 * - the freeze holds every player, and a purchase is asked of the server and answered: its money and what it bought are
 *   its own, its side's total its side's, the other side's never on the wire; nor is a bot's mind;
 * - the match's end, told to everyone, and the next match after it, on the same teams.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { STRIKE_TEAMS } from "../src/sim/content/strike";
import { TEAMS } from "../src/sim/content";
import { sideOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { modeLinks } from "../src/sim/teams/modes";
import type { ReplicaDriver } from "../src/client/replica-driver";
import type { BotScript, HeadlessClient } from "../tools/net-client";
import { arrive, driverOf, endAll, heard, joined, killTeam, NET_QUICK, same, strikeIn, strikeServer, ticks, ticksUntil, type Players } from "./net-strike-fixtures";
import { until } from "./net-fixtures";

afterEach(endAll);

describe("Strike over a link", () => {
  test("a hosted game offers it, and its practice", () => {
    expect([modeLinks("strike"), modeLinks("strike-practice")]).toEqual([true, true]);
  });

  test("the team pick names its sides; each player keeps its team through the half's swap, its side and look exchanged; money starts again", async () => {
    // First to two of two rounds: the sides swap after the first.
    const s = strikeServer({ bots: "2v2", maxPlayers: 4, modeOptions: { freezeTime: 1, roundTime: 20, overTime: 1, buyTime: 2, scoreLimit: 2 } });
    const sim = s.dedicated.match.sim;
    const ada = await arrive(s, "Ada");
    await until(() => driverOf(ada).sides !== null, "the sides at the ready step");
    // The ready step: a pick, Strike's two sides by name, each with its bots and its seats.
    expect(driverOf(ada).sides).toMatchObject({ pick: true, sides: [{ team: 0, people: 0, bots: 2, seats: 2 }, { team: 1, people: 0, bots: 2, seats: 2 }] });
    expect(ada.sim.state.teams.map((t) => TEAMS.get(t.def).name)).toEqual(["Raiders", "Task Force"]);
    // Ada asks for the Task Force, Bo for the Raiders: each is given it.
    ada.enter(1);
    await until(() => ada.you >= 0, "Ada's seat");
    const bo = await arrive(s, "Bo");
    bo.enter(0);
    await until(() => bo.you >= 0, "Bo's seat");
    const players: Players = [[ada], [bo]];
    expect([sim.soldier(ada.you)!.team, sim.soldier(bo.you)!.team]).toEqual([1, 0]);
    expect([sideOf(sim.state, 1), sideOf(sim.state, 0)]).toEqual([1, 0]);
    await ticks(s, players, 2);
    for (const c of [ada, bo]) expect([c.name, same(s, c)]).toEqual([c.name, true]);
    const swaps = heard<{ what: string; value: number }>(ada, "strike");
    // Round one: the Raiders (Bo's) take it.
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the first round's start");
    killTeam(sim, 1);
    await ticksUntil(s, players, () => strikeIn(sim).round === 2, "the second round");
    await ticks(s, players, 1);
    // The half: each keeps its team (its index, its seat, its rounds won); the teams exchanged what they are.
    expect(swaps.map((x) => x.e.what)).toEqual(["live", "won", "swap", "freeze"]);
    for (const c of [ada, bo]) {
      const st = c.sim.state;
      // (Each knows the other by the roster: the enemy's body is not sent while it is out of sight.)
      const row = (id: number) => st.roster?.find((r) => r.id === id);
      expect([c.name, row(ada.you)?.team, row(bo.you)?.team, c.sim.soldier(c.you)!.team]).toEqual([c.name, 1, 0, c === ada ? 1 : 0]);
      expect([c.name, st.teams.map((t) => t.def), st.teams.map((t) => t.score), sideOf(st, 1), sideOf(st, 0)]).toEqual([c.name, [...STRIKE_TEAMS].reverse(), [1, 0], 0, 1]);
      expect([c.name, same(s, c)]).toEqual([c.name, true]);
    }
    // Ada attacks now, in a Raider's look; her money and her ladder are a half's first.
    const me = ada.sim.soldier(ada.you)!;
    expect([ada.sim.state.teams[me.team]!.def, me.skin >= 0 && me.skin < TEAMS.get("raiders").skins]).toEqual(["raiders", true]);
    expect([me.money, strikeIn(ada.sim).losses]).toEqual([800, strikeIn(sim).losses]);
    expect(strikeIn(ada.sim).half).toBe(2);
    // Round two to Ada's side, now the Raiders: one round each of two — a draw.
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the second round's start");
    killTeam(sim, 0);
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.End, "the match's end");
    await ticks(s, players, 1);
    for (const c of [ada, bo]) {
      const st = strikeIn(c.sim);
      expect([c.name, st.phase, st.champion, c.sim.state.teams.map((t) => t.score)]).toEqual([c.name, STRIKE_PHASE.End, -1, [1, 1]]);
    }
    expect(swaps.at(-1)!.e).toMatchObject({ what: "match", team: -1, note: "rounds" });
    // The next match, a moment later: the same teams, the Raiders on their first side again.
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Freeze, "the next match", 5);
    await ticks(s, players, 2);
    for (const c of [ada, bo]) {
      expect([c.name, c.sim.state.roster?.find((r) => r.name === "Ada")?.team, c.sim.state.roster?.find((r) => r.name === "Bo")?.team, c.sim.state.teams.map((t) => t.def), strikeIn(c.sim).round]).toEqual([c.name, 1, 0, [...STRIKE_TEAMS], 1]);
      expect([c.name, same(s, c)]).toEqual([c.name, true]);
    }
  }, 60_000);

  test("the freeze holds both; a purchase is asked and answered — its money its own, its side's total its side's, nothing of the other side's or of a bot's mind on the wire", async () => {
    const s = strikeServer({ bots: "2v2", maxPlayers: 4, modeOptions: { ...NET_QUICK, freezeTime: 3, buyTime: 1 } });
    const sim = s.dedicated.match.sim;
    const ada = await joined(s, "Ada", 0);
    const bo = await joined(s, "Bo", 1);
    // Both lean on their keys from the first tick.
    const run: BotScript = () => ({ moveX: 1, moveY: 0.3 });
    const players: Players = [
      [ada, run],
      [bo, run],
    ];
    await ticks(s, players, 3);
    const at = { ada: { ...sim.soldier(ada.you)! }, bo: { ...sim.soldier(bo.you)! } };
    // Standing by: the status on each one's own soldier, as its replica has it; nobody has moved.
    for (const c of [ada, bo]) expect([c.name, c.me!.status.some((x) => x.id === "standby"), c.me!.x, c.me!.y]).toEqual([c.name, true, sim.soldier(c.you)!.x, sim.soldier(c.you)!.y]);
    // A purchase: asked of the server, which judges it, and answered; a mate's money and a foe's are no part of it.
    const answers: string[] = [];
    const ask = (c: HeadlessClient, action: Parameters<ReplicaDriver["request"]>[0]): void => driverOf(c).request(action, (result, error) => void answers.push(`${c.name}:${error ?? String(result)}`));
    ask(ada, { type: "buy", id: ada.you, item: "kevlar" });
    ask(bo, { type: "buy", id: bo.you, item: "ak47" });
    ask(bo, { type: "buy", id: bo.you, item: "defuse-kit" });
    ask(ada, { type: "buy", id: bo.you, item: "kevlar" });
    await ticks(s, players, 3);
    expect(answers.sort()).toEqual(["Ada:", "Ada:refused", "Bo:", "Bo:side"].sort());
    expect([sim.soldier(ada.you)!.money, sim.soldier(bo.you)!.money]).toEqual([150, 400]);
    expect([ada.me!.money, ada.me!.armour, ada.me!.bought.map((p) => p.buy), bo.me!.money, bo.me!.items.some((i) => i.def === "defuse-kit")]).toEqual([150, 100, ["kevlar"], 400, true]);
    // Its side's total is its side's: Ada's team holds its own, nothing of the Task Force's — and the other way round.
    const total = (team: number): number => sim.state.soldiers.filter((o) => o.team === team).reduce((n, o) => n + o.money, 0);
    expect(strikeIn(ada.sim).funds).toEqual([total(0), 0]);
    expect(strikeIn(bo.sim).funds).toEqual([0, total(1)]);
    for (const c of [ada, bo]) {
      const text = JSON.stringify(c.sim.state);
      // The only purse in what it holds is its own; no soldier has a mind.
      expect([c.name, [...text.matchAll(/"money":(\d+)/g)].map((m) => Number(m[1])).filter((n) => n !== 0)]).toEqual([c.name, [c.me!.money]]);
      expect([c.name, c.sim.state.soldiers.filter((o) => o.isBot).length > 0, c.sim.state.soldiers.every((o) => o.bot === null)]).toEqual([c.name, true, true]);
      expect([c.name, same(s, c)]).toEqual([c.name, true]);
    }
    // Let go on the tick the round goes live: the first tick after the freeze, nobody before.
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the round's start");
    expect([sim.soldier(ada.you)!.x, sim.soldier(bo.you)!.x]).toEqual([at.ada.x, at.bo.x]);
    await ticks(s, players, 2);
    expect([sim.soldier(ada.you)!.x > at.ada.x, sim.soldier(bo.you)!.x > at.bo.x]).toEqual([true, true]);
    for (const c of [ada, bo]) expect([c.name, c.me!.x, c.me!.status.some((x) => x.id === "standby")]).toEqual([c.name, sim.soldier(c.you)!.x, false]);
    // Buy time runs out a second into the round: a purchase after it is refused, and said why.
    await ticks(s, players, 70);
    ask(ada, { type: "buy", id: ada.you, item: "flash" });
    await ticks(s, players, 2);
    expect(answers.at(-1)).toBe("Ada:time");
  }, 60_000);

  test("a player who leaves leaves its body to the bot whose place it took, as it stands — the bomb on its back, down if it was down; nobody left, the match waits; one back takes a bot's place", async () => {
    const s = strikeServer({ modeOptions: { ...NET_QUICK, roundTime: 60 } });
    const sim = s.dedicated.match.sim;
    const ada = await joined(s, "Ada", 0);
    const bo = await joined(s, "Bo", 1);
    const replaced = s.log.find((l) => l.startsWith('ready: "Ada"'))!.match(/in (.+)'s place/)![1]!;
    await ticksUntil(s, [[ada], [bo]], () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the round's start");
    // Ada, alive and carrying the bomb, leaves mid-round: the bot has her body where it stands, the bomb on its back.
    const body = sim.soldier(ada.you)!;
    const at = { x: body.x, y: body.y };
    expect(body.items.some((i) => i.def === "c4")).toBe(true);
    ada.leave();
    await until(() => s.dedicated.match.clients === 1, "the server to hear Ada leave");
    await ticks(s, [[bo]], 2);
    expect([sim.soldier(body.id) === body, body.isBot, body.name, body.alive, body.x, body.y, body.items.some((i) => i.def === "c4")]).toEqual([true, true, replaced, true, at.x, at.y, true]);
    expect(s.log.some((l) => l.startsWith('leave: "Ada"') && l.includes(`${replaced} has its body`))).toBe(true);
    expect(sim.state.soldiers.map((o) => o.team).sort()).toEqual([0, 1]);
    expect(bo.sim.state.roster?.map((r) => [r.name, r.isBot])).toEqual([
      [replaced, true],
      ["Bo", false],
    ]);
    // Bo falls, and leaves while down: his body stays down — nobody comes back inside a round — and the round is the Raiders'.
    killTeam(sim, 1);
    await ticks(s, [[bo]], 2);
    const fallen = sim.soldier(bo.you)!;
    bo.leave();
    await until(() => s.dedicated.match.clients === 0, "the server to hear Bo leave");
    // Nobody plays: the match waits where it stands.
    const tick = sim.state.tick;
    for (let i = 0; i < 64; i++) s.dedicated.advance(1 / 64);
    expect([sim.state.tick, s.dedicated.status().paused, fallen.isBot, fallen.alive, strikeIn(sim).winner]).toEqual([tick, true, true, false, 0]);
    // Ada again, mid-round: she watches with the Raiders — the match goes on for her — and takes a Raiders bot's place
    // at the next freeze, never a living bot's mid-round (sim/teams/mode-strike.ts \`late\`).
    const back = await arrive(s, "Ada");
    back.enter(0);
    await until(() => driverOf(back).watch === 0, "Ada watching with the Raiders");
    expect([back.you, s.dedicated.status().watchers]).toEqual([-1, 1]);
    await ticksUntil(s, [[back]], () => back.you >= 0, "Ada's seat at the next freeze", 30);
    expect([sim.state.tick > tick, strikeIn(sim).phase, sim.soldier(back.you)!.team, sim.state.soldiers.length]).toEqual([true, STRIKE_PHASE.Freeze, 0, 2]);
    await ticks(s, [[back]], 2);
    expect(same(s, back)).toBe(true);
  }, 60_000);
});
