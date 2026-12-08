/**
 * Strike's bomb over a link: a dedicated server, an attacker (Ada, the only one: the bomb is hers) and a defender (Bo)
 * on real sockets of this machine, each acting by its own commands — key 8 and the draw, Fire held in a site, G, E
 * held at the bomb — and each told what it may know of the bomb (sim/interest/kinds.ts, event-classes.ts):
 *
 * - carried: on its carrier, known to his side, and to an enemy while he sees the carrier;
 * - dropped: to its side, and to whoever sees the place; taken up again by the attacker walking over it;
 * - planted: to everyone, wherever they are — the defender hears its beeps through the walls;
 * - defused bare-handed in ten seconds, with the kit in five; or its blast, at the fuse's end.
 *
 * Each told once of each thing that happens to it, every replica its seat's share all along.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { BUTTON, type Command } from "../src/sim/command";
import { BOMB_ITEM } from "../src/sim/content/strike-bomb";
import { BOMB_KIND, BOMB_STATE, type BombEntity } from "../src/sim/strike/bomb-types";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import type { Sim } from "../src/sim/sim";
import { TICK_DT } from "../src/sim/types";
import type { HeadlessClient } from "../tools/net-client";
import type { TestServer } from "./net-fixtures";
import { endAll, heard, joined, NET_QUICK, same, strikeIn, strikeServer, ticks, ticksUntil, type Players } from "./net-strike-fixtures";
import { BOMB_SLOT } from "./strike-bomb-fixtures";

afterEach(endAll);

/** Site A of the yard, clear of its floodlight; the arcade, out of the site's sight; the defenders' spawn room. */
const SITE = { x: 42.5, y: 16.5 };
const ARCADE = { x: 28.5, y: 6.5 };

/** The bomb as `sim` holds it in the world (undefined: none lies there). */
const bombIn = (sim: Pick<Sim, "state">): BombEntity | undefined => sim.state.entities.find((e) => e.kind === BOMB_KIND) as BombEntity | undefined;
/** Does `c`'s replica have soldier `id` carrying the bomb (undefined: it knows nothing of his body)? */
const carrying = (c: HeadlessClient, id: number): boolean | undefined => c.sim.state.soldiers.find((s) => s.id === id)?.items.some((i) => i.def === BOMB_ITEM.id);

/** A match of Strike with Ada attacking alone (she carries the bomb) and Bo defending, live; what each will do, set by the test. */
async function match() {
  const s = strikeServer({ modeOptions: { ...NET_QUICK, roundTime: 90, freezeTime: 2 } });
  const ada = await joined(s, "Ada", 0);
  const bo = await joined(s, "Bo", 1);
  const sim = s.dedicated.match.sim;
  const does = { ada: {} as Partial<Command>, bo: {} as Partial<Command> };
  const players: Players = [
    [ada, () => does.ada],
    [bo, () => does.bo],
  ];
  const told = { ada: heard<{ what: string; note: string }>(ada, "bomb"), bo: heard<{ what: string; note: string }>(bo, "bomb") };
  return { s, sim, ada, bo, does, players, told };
}

const put = (sim: Sim, id: number, at: { x: number; y: number }): void => void sim.dispatch({ type: "teleport", id, x: at.x, y: at.y });

/** `n` ticks, each client's replica its seat's share after each. */
async function shared(s: TestServer, players: Players, n: number): Promise<void> {
  await ticks(s, players, n, () => {
    for (const [c] of players) if (!same(s, c)) throw new Error(`${c.name}'s replica is not its share at tick ${s.dedicated.match.sim.state.tick}`);
  });
}

/** Ada takes the bomb in hand (key 8, the draw waited out). */
async function inHand(m: Awaited<ReturnType<typeof match>>): Promise<void> {
  m.does.ada = { slot: BOMB_SLOT };
  await shared(m.s, m.players, 1);
  m.does.ada = {};
  await shared(m.s, m.players, Math.ceil((BOMB_ITEM.drawTime + 0.05) / TICK_DT));
}

/** Ada plants where she stands: the bomb in hand, Fire held through the plant. Returns her own soldier's channel as her replica showed it, tick by tick. */
async function plant(m: Awaited<ReturnType<typeof match>>): Promise<{ left: number; total: number }[]> {
  await inHand(m);
  const seen: { left: number; total: number }[] = [];
  m.does.ada = { buttons: BUTTON.Fire };
  await ticks(m.s, m.players, Math.ceil(3.3 / TICK_DT), () => {
    const b = m.ada.me?.busy;
    if (b) seen.push({ left: b.left, total: b.total });
  });
  m.does.ada = {};
  await shared(m.s, m.players, 2);
  return seen;
}

describe("the bomb over a link", () => {
  test("carried, dropped and taken up, planted where its planter's channel ran smooth, defused bare-handed: each told what it may know, once", async () => {
    const m = await match();
    const { s, sim, ada, bo, told, players } = m;
    await shared(s, players, 2);
    // Carried: hers, and her side's to be told — Bo, far off, knows nothing of it.
    expect([carrying(ada, ada.you), carrying(bo, ada.you)]).toEqual([true, undefined]);
    expect([told.ada.map((t) => t.e.what), told.bo.map((t) => t.e.what)]).toEqual([["issued"], []]);
    // Bo in plain sight of her: he sees it on her back.
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the round's start");
    put(sim, ada.you, { x: 36.5, y: 16.5 });
    put(sim, bo.you, { x: 40.5, y: 16.5 });
    await shared(s, players, 3);
    expect(carrying(bo, ada.you)).toBe(true);
    // Dropped (G, the bomb in hand) with Bo off in the arcade: her side knows where it lies; Bo is told nothing.
    put(sim, bo.you, ARCADE);
    await inHand(m);
    m.does.ada = { buttons: BUTTON.Drop };
    await shared(s, players, 1);
    m.does.ada = {};
    await shared(s, players, 2);
    expect([bombIn(sim)?.state, bombIn(ada.sim)?.state, bombIn(bo.sim), carrying(ada, ada.you)]).toEqual([BOMB_STATE.Dropped, BOMB_STATE.Dropped, undefined, false]);
    // Bo comes to see the place: it is in his share then, and out of it again once he goes.
    put(sim, bo.you, { x: 40.5, y: 16.5 });
    await shared(s, players, 3);
    expect(bombIn(bo.sim)?.state).toBe(BOMB_STATE.Dropped);
    put(sim, bo.you, ARCADE);
    await shared(s, players, 3);
    expect(bombIn(bo.sim)).toBeUndefined();
    // Standing on it, she takes it up again once her own drop's moment has passed.
    await ticksUntil(s, players, () => carrying(ada, ada.you) === true, "Ada taking the bomb up again", 3);
    expect([bombIn(sim), bombIn(ada.sim), told.ada.map((t) => t.e.what), told.bo.map((t) => t.e.what)]).toEqual([undefined, undefined, ["issued", "dropped", "taken"], []]);
    // Planted in site A, Bo still in the arcade: her own channel as her replica showed it ran down without a jump,
    // and everyone knows the bomb, where it is and how long it has.
    put(sim, ada.you, SITE);
    await shared(s, players, 2);
    const channel = await plant(m);
    const bomb = bombIn(sim)!;
    expect(bomb.state).toBe(BOMB_STATE.Planted);
    expect(channel.length).toBeGreaterThan(190);
    expect(channel.every((b) => b.total === channel[0]!.total)).toBe(true);
    expect(channel.every((b, i) => i === 0 || b.left <= channel[i - 1]!.left)).toBe(true);
    // Attacker Ada knows where her side planted it immediately; defender Bo in the arcade does not see it until spotted (CS rules).
    const adaBomb = bombIn(ada.sim);
    expect([adaBomb?.state, Math.abs(adaBomb!.x - bomb.x) < 0.01, Math.abs(adaBomb!.y - bomb.y) < 0.01, adaBomb?.site]).toEqual([BOMB_STATE.Planted, true, true, "A"]);
    expect(bombIn(bo.sim)).toBeUndefined();
    expect([told.ada.filter((t) => t.e.what === "planted").length, told.bo.filter((t) => t.e.what === "planted").length]).toEqual([1, 1]);
    // Its beeps reach Bo through the arcade's walls, eighteen metres off.
    const beeps = { noise: heard<{ source: string }>(bo, "noise"), heard: heard<{ of: string }>(bo, "heard") };
    await shared(s, players, Math.round(3 / TICK_DT));
    expect(beeps.noise.filter((n) => n.e.source === "c4").length + beeps.heard.length).toBeGreaterThanOrEqual(3);
    // Bo comes to Site A, spots the planted bomb, and holds E at it bare-handed: ten seconds, and the round is the defenders'.
    put(sim, bo.you, { x: bomb.x + 0.8, y: bomb.y });
    put(sim, ada.you, { x: 36.5, y: 6.5 });
    await shared(s, players, 2);
    expect(bombIn(bo.sim)).toMatchObject({ state: BOMB_STATE.Planted, site: "A" });
    const won = heard<{ what: string; note: string; team: number }>(ada, "strike");
    m.does.bo = { buttons: BUTTON.Use, aimAngle: Math.PI };
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Over, "the defuse", 11);
    m.does.bo = {};
    expect(sim.state.time - strikeIn(sim).phaseAt).toBeLessThan(0.1);
    await shared(s, players, 2);
    expect(won.map((w) => [w.e.what, w.e.note, w.e.team])).toEqual([["won", "defused", 1]]);
    for (const c of [ada, bo]) expect([c.name, bombIn(c.sim)?.state, (told[c === ada ? "ada" : "bo"]).filter((t) => t.e.what === "defused").length]).toEqual([c.name, BOMB_STATE.Defused, 1]);
  }, 60_000);

  test("with the kit bought over the link, a defuse takes five seconds; a bomb left alone goes off at its fuse's end, told to everyone", async () => {
    const m = await match();
    const { s, sim, ada, bo, told, players } = m;
    const answers: string[] = [];
    (bo.driver as unknown as { request: (a: unknown, f: (r: unknown, e?: string) => void) => void }).request({ type: "buy", id: bo.you, item: "defuse-kit" }, (r, e) => void answers.push(e ?? String(r)));
    await shared(s, players, 2);
    expect([answers, bo.me!.items.some((i) => i.def === "defuse-kit")]).toEqual([[""], true]);
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Live, "the round's start");
    put(sim, ada.you, SITE);
    put(sim, bo.you, ARCADE);
    await shared(s, players, 2);
    await plant(m);
    const bomb = bombIn(sim)!;
    put(sim, bo.you, { x: bomb.x + 0.8, y: bomb.y });
    put(sim, ada.you, { x: 36.5, y: 6.5 });
    await shared(s, players, 2);
    m.does.bo = { buttons: BUTTON.Use, aimAngle: Math.PI };
    const from = sim.state.time;
    await shared(s, players, 2);
    // His own channel, as his replica has it: five seconds of it.
    expect(bo.me!.busy?.total).toBe(5);
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Over, "the defuse", 6);
    m.does.bo = {};
    expect(sim.state.time - from).toBeGreaterThan(4.9);
    expect(sim.state.time - from).toBeLessThan(5.2);
    expect(strikeIn(bo.sim).reason || strikeIn(sim).reason).toBe("defused");
    // The next round: planted again, and left alone.
    await ticksUntil(s, players, () => strikeIn(sim).round === 2 && strikeIn(sim).phase === STRIKE_PHASE.Live, "the second round");
    put(sim, ada.you, SITE);
    put(sim, bo.you, ARCADE);
    await shared(s, players, 2);
    await plant(m);
    put(sim, ada.you, { x: 4.5, y: 17.5 });
    const blasts = { ada: heard<{ item: string }>(ada, "explode"), bo: heard<{ item: string }>(bo, "explode") };
    await ticksUntil(s, players, () => strikeIn(sim).phase === STRIKE_PHASE.Over, "the blast", 41);
    await shared(s, players, 2);
    for (const c of [ada, bo]) {
      const st = strikeIn(c.sim);
      const k = c === ada ? "ada" : "bo";
      expect([c.name, st.winner, st.reason, told[k].filter((t) => t.e.what === "exploded").length, blasts[k].length, bombIn(c.sim)]).toEqual([c.name, 0, "exploded", 1, 1, undefined]);
    }
  }, 60_000);
});
