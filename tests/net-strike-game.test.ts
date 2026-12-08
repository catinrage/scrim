/**
 * Strike in the real `Game`, a guest of a dedicated server over a link of ping 100 ± 10 (what `?join=…` opens: the
 * game's own join, a driver that keeps time, its own soldier predicted — tests/net-join-game.test.ts is the same for
 * Team Deathmatch). What a player sees of the round is checked frame by frame:
 *
 * - the freeze holds the predicted soldier, which runs on the tick the server's does;
 * - the buy list asks the server and shows its answer, money and all, never before it comes;
 * - the bomb planted by the player's own keys: the dial and the keypad run once, smoothly, never back, never twice;
 * - down, the player watches a living team mate, and is up again with the next round.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { WorkSounds } from "../src/audio/work-sounds";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { joinServer, type JoinFailure, type JoinedMatch } from "../src/client/join/join";
import { LagHost, lagLink, type LagOptions } from "../src/client/net/lag";
import { loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { applyDamage } from "../src/sim/damage/damage";
import { OWN_DROP_WAIT } from "../src/sim/pickup";
import type { SimEventMap } from "../src/sim/events";
import { BOMB_KIND, BOMB_STATE } from "../src/sim/strike/bomb-types";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, STRIKE_PHASE, type StrikeState } from "../src/sim/strike/types";
import { modeHudOf } from "../src/client/looks/mode-huds";
import { blow } from "./damage-fixtures";
import { gamesToEnd } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;

/** The match's state as a sim holds it. */
const strike = (sim: { readonly state: { readonly mode: { readonly state: unknown } } }): StrikeState => strikeOf(sim.state as never)!;

/** A dedicated server of Strike on the yard (`config` over its own), and a page's game that joined it as "Ada" on side `side` over a link of ping 100 ± 10 — ready, and seated. */
function joined(config: Readonly<Record<string, unknown>>, side: number, lag: LagOptions = { ping: 100, jitter: 10, seed: 11 }) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, mode: "strike", map: "dust-yard", idle: "run", rules: { botsAi: false }, ...config });
  if (made.errors.length > 0) throw new Error(made.errors.join("; "));
  const link = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>({ ...lagLink(lag), copy: "wire" });
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line), now: () => link.now });
  const host = new LagHost({ link, server: dedicated });
  let match: JoinedMatch | null = null;
  let failed: JoinFailure | null = null;
  joinServer(
    { address: "my-host:4500", name: "Ada" },
    { joined: (m) => void (match = m), failed: (why) => void (failed = why) },
    {
      link: () => {
        dedicated.open(link.server as DoorEnd, "test");
        return link.client;
      },
      later: () => () => {},
      now: host.now,
    },
  );
  host.pass(0.2);
  const opened = match as JoinedMatch | null;
  if (!opened) throw new Error(`The server's match was not joined: ${(failed as JoinFailure | null)?.message ?? "no answer"}`);
  const { game, renderer, input } = games.make({ map: opened.map, mode: opened.mode, open: opened.open });
  input.mouseInside = true;
  /** Frames whose view wiped the decal map (a round's reset). */
  const wiped = { n: 0 };
  const frames = (n: number, each?: () => void): void => {
    for (let f = 0; f < n; f++) {
      host.pass(1 / FPS);
      game.advance(1 / FPS);
      wiped.n += renderer.frames.filter((v) => v.clearDecals).length;
      renderer.frames.length = 0;
      each?.();
    }
  };
  const framesUntil = (done: () => boolean, most = 600, each?: () => void): number => {
    for (let f = 0; f < most; f++) {
      frames(1, each);
      if (done()) return f;
    }
    throw new Error(`not done in ${most} frames`);
  };
  game.enter(side);
  framesUntil(() => game.localId >= 0, 60);
  return { dedicated, sim: dedicated.match.sim, log, game, input, frames, framesUntil, wiped };
}

type Helper = (...args: unknown[]) => unknown;
const ext = (track: string, name: string): Helper => DEBUG_EXT[track]![name] as unknown as Helper;
/** The Strike HUD's own reading (client/systems/strike: the purse, the list, what the server said). */
const shown = (): { money: number | null; said: string; buy: boolean } => ext("strike", "state")() as { money: number | null; said: string; buy: boolean };
/** The bodies the soldiers' system keeps lying. */
const corpses = (): number => ext("soldier", "corpses")() as number;

describe("Strike in a game joined over a link of ping 100 ± 10", () => {
  test("the freeze holds the predicted soldier, and lets it run on the server's tick; the buy list shows the server's answer when it comes", () => {
    const w = joined({ bots: "1v1", maxPlayers: 2, modeOptions: { freezeTime: 4, roundTime: 60, overTime: 1, buyTime: 5 } }, 0);
    const { game, input, sim } = w;
    const me = game.localId;
    expect([sim.soldier(me)!.team, strike(game.sim).phase]).toEqual([0, STRIKE_PHASE.Freeze]);
    // Leaning on a key through the freeze: the picture of the player's own soldier stands where the server's does.
    const at = { x: sim.soldier(me)!.x, y: sim.soldier(me)!.y };
    input.move = { x: 1, y: 0 };
    w.frames(30);
    expect([game.sim.soldier(me)!.x, game.interp.own?.predicted]).toEqual([at.x, true]);
    // A purchase from the list: the money the HUD shows is the server's, and changes when its answer comes.
    expect(shown()).toMatchObject({ money: 800, said: "", buy: true });
    ext("strike", "buy")("kevlar");
    w.frames(1);
    expect(shown().money).toBe(800);
    const answered = w.framesUntil(() => shown().money === 150, 30);
    expect(answered).toBeGreaterThanOrEqual(4);
    expect([game.sim.soldier(me)!.armour, sim.soldier(me)!.money]).toEqual([100, 150]);
    // A refusal is said in words, once the server has said it.
    ext("strike", "buy")("ak47");
    w.frames(1);
    expect(shown().said).toBe("");
    w.framesUntil(() => shown().said !== "", 30);
    expect(shown().said).toBe("Not enough money");
    // Let go as the round goes live: the server's soldier and the predicted one move from the same tick on.
    const live = w.framesUntil(() => sim.soldier(me)!.x !== at.x, 400);
    expect(strike(sim).phase).toBe(STRIKE_PHASE.Live);
    expect(live).toBeGreaterThan(30);
    w.frames(60);
    const net = game.net()!;
    expect([net.exact > 0.97, net.held]).toEqual([true, 0]);
    expect(game.sim.soldier(me)!.x).toBeGreaterThan(at.x + 1);
  }, 60_000);

  /** Links the plant is tried on: the usual one, and one that loses 2 % each way with its states as datagrams (the desktop app's). */
  const LINKS: readonly (readonly [string, LagOptions])[] = [
    ["ping 100 ± 10", { ping: 100, jitter: 10, seed: 11 }],
    ["ping 100 ± 10, 2 % lost, datagrams", { ping: 100, jitter: 10, loss: 0.02, lanes: "datagram", seed: 12 }],
  ];

  test.each(LINKS)("the bomb planted by the player's own keys (%s): the dial and the keypad run once, smoothly, never back, never twice — and everyone is told", (_name, lag) => {
    const w = joined({ bots: "1v1", maxPlayers: 2, modeOptions: { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 5 } }, 0, lag);
    const { game, input, sim } = w;
    const me = game.localId;
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    // She carries the bomb (the only attacker); in site A, facing east.
    expect(game.sim.soldier(me)!.items.some((i) => i.def === "c4")).toBe(true);
    sim.dispatch({ type: "teleport", id: me, x: 42.5, y: 16.5 });
    game.aimOverride = { x: 46.5, y: 16.5 };
    w.frames(30);
    const busy: SimEventMap["busy"][] = [];
    game.sim.events.on("busy", (e) => {
      if (e.soldierId === me) busy.push(e);
    });
    const planted: string[] = [];
    game.sim.events.on("bomb", (e) => void planted.push(e.what));
    // Key 8, the draw, then Fire held through the plant: the dial as the frames show it, and the keypad as the audio would play it.
    input.pressedNow.add("slot8");
    w.frames(45);
    const dial: { left: number; total: number }[] = [];
    const keys = new WorkSounds();
    let presses = 0;
    input.down.add("fire");
    let frame = 0;
    let first = -1;
    let last = -1;
    w.framesUntil(
      () => sim.state.entities.some((e) => e.kind === BOMB_KIND),
      400,
      () => {
        const b = game.sim.soldier(me)!.busy;
        if (b && first < 0) first = frame;
        if (b) last = frame;
        frame++;
        if (b) dial.push({ left: b.left, total: b.total });
        const s = game.sim.soldier(me)!;
        keys.follow(game.sim.state.soldiers, me, s.x, s.y, 1 / FPS, () => void presses++);
      },
    );
    w.frames(40, () => {
      const s = game.sim.soldier(me)!;
      keys.follow(game.sim.state.soldiers, me, s.x, s.y, 1 / FPS, () => void presses++);
    });
    input.down.delete("fire");
    // The dial: on in the frame Fire went down (predicted: not a round trip later); from its first frame to its last,
    // one channel of 3.2 s that only ever ran down.
    expect(first).toBeLessThanOrEqual(1);
    expect([dial.length > 3 * FPS, last - first + 1]).toEqual([true, dial.length]);
    expect(dial.every((d) => d.total === 3.2)).toBe(true);
    expect(dial.every((d, i) => i === 0 || d.left <= dial[i - 1]!.left)).toBe(true);
    // Once begun, once done; the keypad's seven presses, each once.
    expect(busy.map((e) => e.state)).toEqual(["start", "done"]);
    expect(presses).toBe(7);
    // Planted, as the server has it, and told once.
    expect(game.sim.state.entities.find((e) => e.kind === BOMB_KIND)).toMatchObject({ state: BOMB_STATE.Planted, site: "A" });
    expect(planted.filter((x) => x === "planted")).toHaveLength(1);
    expect(game.net()!.held).toBe(0);
  }, 60_000);

  test("key 8 raises the bomb in the frame it is pressed; G lets go of it — gone from her hands at once, lying where she stood with the server's word —, and she takes it up again by walking over it, once", () => {
    const w = joined({ bots: "1v1", maxPlayers: 2, modeOptions: { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 5 } }, 0);
    const { game, input, sim } = w;
    const me = game.localId;
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    const mine = () => game.sim.soldier(me)!;
    const carried = (): boolean => mine().items.some((i) => i.def === "c4");
    const inHand = (): boolean => mine().items.find((i) => i.uid === mine().hand)?.def === "c4";
    input.pressedNow.add("slot8");
    w.frames(1);
    expect([inHand(), sim.soldier(me)!.items.find((i) => i.uid === sim.soldier(me)!.hand)?.def === "c4"]).toEqual([true, false]);
    w.frames(45);
    const told: string[] = [];
    game.sim.events.on("bomb", (e) => void told.push(e.what));
    // G: out of her hands in the frame; on the floor once the server says so; never back in her hands meanwhile.
    input.pressedNow.add("drop");
    w.frames(1);
    expect(carried()).toBe(false);
    const flicker: boolean[] = [];
    w.framesUntil(() => game.sim.state.entities.some((e) => e.kind === BOMB_KIND), 30, () => void flicker.push(carried()));
    expect(flicker.every((c) => !c)).toBe(true);
    expect(game.sim.state.entities.find((e) => e.kind === BOMB_KIND)).toMatchObject({ state: BOMB_STATE.Dropped });
    // Standing on it, she has it again once her own drop's moment has passed — and from then on, without a flicker.
    const back = w.framesUntil(carried, 3 * FPS);
    expect(back).toBeGreaterThan(OWN_DROP_WAIT * FPS - 20);
    const after: boolean[] = [];
    w.frames(30, () => void after.push(carried()));
    expect([after.every((c) => c), game.sim.state.entities.some((e) => e.kind === BOMB_KIND)]).toEqual([true, false]);
    expect(told).toEqual(["dropped", "taken"]);
  }, 60_000);

  test("a defuse by the player's own held E, at a bomb a bot planted: its dial runs once, ten seconds bare-handed, never back — and the round is the defenders'", () => {
    // The attacker is a bot that thinks and does not shoot: it takes the bomb to a site and plants it.
    const w = joined({ bots: "1v1", maxPlayers: 2, rules: { botsAi: true, botsFire: false }, modeOptions: { freezeTime: 1, roundTime: 115, overTime: 1, buyTime: 5 } }, 1);
    const { game, input, sim } = w;
    const me = game.localId;
    // Out of the way meanwhile, in the south tunnel: hears that it is planted without leaking its entity/site until spotted.
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    sim.dispatch({ type: "teleport", id: me, x: 24.5, y: 30.5 });
    w.framesUntil(() => strike(game.sim).objective.what === "planted", 60 * FPS);
    expect(game.sim.state.entities.some((e) => e.kind === BOMB_KIND)).toBe(false);
    const bomb = sim.state.entities.find((e) => e.kind === BOMB_KIND)!;
    // Beside it, facing it; the planter sent away.
    const planter = sim.state.soldiers.find((s) => s.team === 0)!;
    sim.dispatch({ type: "teleport", id: planter.id, x: 4.5, y: 17.5 });
    sim.dispatch({ type: "teleport", id: me, x: bomb.x + 0.9, y: bomb.y });
    game.aimOverride = { x: bomb.x, y: bomb.y };
    w.frames(30);
    const busy: SimEventMap["busy"][] = [];
    game.sim.events.on("busy", (e) => {
      if (e.soldierId === me) busy.push(e);
    });
    const told: string[] = [];
    game.sim.events.on("bomb", (e) => void told.push(e.what));
    const dial: { left: number; total: number; what: string }[] = [];
    let frame = 0;
    let first = -1;
    let last = -1;
    input.down.add("use");
    w.framesUntil(
      () => strike(game.sim).phase === STRIKE_PHASE.Over,
      12 * FPS,
      () => {
        const b = game.sim.soldier(me)!.busy;
        if (b && first < 0) first = frame;
        if (b) last = frame;
        frame++;
        if (b) dial.push({ left: b.left, total: b.total, what: b.what });
      },
    );
    input.down.delete("use");
    w.frames(10);
    // (A held E at a thing in the world is the server's to start: the dial comes with its word, a round trip after the
    // press — and from then on in every frame, without a gap, until it is done.)
    expect(first).toBeLessThanOrEqual(12);
    expect(last - first + 1).toBe(dial.length);
    expect(dial.length).toBeGreaterThan(9.5 * FPS);
    expect(dial.every((d) => d.total === 10 && d.what === "defuse-bomb")).toBe(true);
    expect(dial.every((d, i) => i === 0 || d.left <= dial[i - 1]!.left)).toBe(true);
    expect(busy.map((e) => e.state)).toEqual(["start", "done"]);
    expect([told.filter((x) => x === "defused").length, strike(game.sim).winner, strike(game.sim).reason]).toEqual([1, 1, "defused"]);
    expect(game.net()!.held).toBe(0);
  }, 120_000);

  test("down, the player watches a living team mate — sent its side's eyes, and nothing of the other side's purse — and plays again with the next round, its marks gone", () => {
    const w = joined({ bots: "2v2", maxPlayers: 2, modeOptions: { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 5 } }, 0);
    const { game, input, sim } = w;
    const me = game.localId;
    const watch = (): { watched: number; mates: number[] } => ext("spectate", "state")() as { watched: number; mates: number[] };
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    // A round's marks: her shots' holes in the yard's south wall.
    const marks = (): number => (DEBUG_EXT.effects as unknown as { stats(): { wallMarks: number } }).stats().wallMarks;
    const resets = { n: 0 };
    game.sim.events.on("roundReset", () => void resets.n++);
    sim.dispatch({ type: "teleport", id: me, x: 22.5, y: 21.5 });
    game.aimOverride = { x: 19.5, y: 27 };
    w.frames(20);
    input.down.add("fire");
    w.frames(2);
    input.down.delete("fire");
    w.framesUntil(() => marks() > 0, 60);
    game.aimOverride = null;
    const wipedBefore = w.wiped.n;
    const mate = sim.state.soldiers.find((s) => s.team === 0 && s.id !== me)!;
    // The mate off in the courtyard, out of her sight; she falls at her spawn.
    sim.dispatch({ type: "teleport", id: mate.id, x: 24.5, y: 13.5 });
    w.frames(20);
    applyDamage(sim, me, blow({ damage: 500 }));
    w.framesUntil(() => watch().watched === mate.id, 60);
    w.frames(10);
    // The camera on the mate; its body in her share, where the server has it.
    expect(game.camera.follow).toMatchObject({ x: expect.closeTo(24.5, 1), y: expect.closeTo(13.5, 1) });
    const seen = game.sim.soldier(mate.id)!;
    expect([Math.abs(seen.x - sim.soldier(mate.id)!.x) < 0.5, seen.alive]).toEqual([true, true]);
    // Nothing of the other side's: its total, the enemies' purses.
    expect(strike(game.sim).funds[1]).toBe(0);
    expect(game.sim.state.soldiers.filter((s) => s.team === 1).every((s) => s.money === 0 && s.bought.length === 0)).toBe(true);
    // The round ends (the defenders take it); the next freeze has her up, at her spawn, her camera her own.
    for (const s of sim.state.soldiers) if (s.team === 0 && s.alive) applyDamage(sim, s.id, blow({ damage: 500 }));
    w.framesUntil(() => strike(game.sim).round === 2, 400);
    w.frames(20);
    expect([game.sim.soldier(me)!.alive, watch().watched, game.camera.follow]).toEqual([true, -1, null]);
    expect(game.interp.own).toMatchObject({ id: me, predicted: true });
    // The round's world reset reached her once: the wall's holes wiped with the decal map, her body of the round
    // before no longer lying; she is drawn at her spawn.
    expect([resets.n, w.wiped.n - wipedBefore, corpses()]).toEqual([1, 1, 0]);
    const drawn = game.interp.pose(me, game.sim.soldier(me)!.x, game.sim.soldier(me)!.y, 0, 0, game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
    expect(Math.hypot(drawn.x - sim.soldier(me)!.x, drawn.y - sim.soldier(me)!.y)).toBeLessThan(0.05);
  }, 60_000);

  test("the half and the match's end as she sees them: her team's side and look exchanged, the results up, the next match on the same teams", () => {
    const w = joined({ bots: "2v2", maxPlayers: 2, restartAfter: 1, modeOptions: { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 5, scoreLimit: 2 } }, 0);
    const { game, sim } = w;
    const me = game.localId;
    const hud = () => modeHudOf(STRIKE_MODE).model(game.sim.state, me)!;
    expect(hud().scores.map((t) => [t.label, t.mine, t.note?.split(" · ")[0]])).toEqual([
      ["Raiders", true, "Attack"],
      ["Task Force", false, "Defend"],
    ]);
    // Her side takes the first round; the half: her team is the Task Force now, defending, in its look.
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    for (const s of sim.state.soldiers) if (s.team === 1) applyDamage(sim, s.id, blow({ damage: 500 }));
    w.framesUntil(() => strike(game.sim).round === 2, 400);
    w.frames(10);
    expect(hud().scores.map((t) => [t.label, t.value, t.mine, t.note?.split(" · ")[0]])).toEqual([
      ["Task Force", 1, true, "Defend"],
      ["Raiders", 0, false, "Attack"],
    ]);
    const mine = game.sim.soldier(me)!;
    expect([mine.team, game.sim.state.teams[0]!.def, mine.money, mine.items.some((i) => i.def === "c4")]).toEqual([0, "taskforce", 800, false]);
    expect(game.interp.own).toMatchObject({ id: me, predicted: true });
    // The other side takes the second: one each of two — a draw, and the results are up.
    w.framesUntil(() => strike(game.sim).phase === STRIKE_PHASE.Live, 200);
    for (const s of sim.state.soldiers) if (s.team === 0) applyDamage(sim, s.id, blow({ damage: 500 }));
    w.framesUntil(() => game.matchOver, 400);
    expect(hud().banner).toMatchObject({ eyebrow: "Match over", title: "Draw", outcome: "draw" });
    // The next match, a moment later: she plays on the team she had, its first side again, up and predicted.
    w.framesUntil(() => !game.matchOver, 3 * FPS);
    w.frames(20);
    // (A match begun again deals its seats again: her soldier is a new one, of her team.)
    const now = game.localId;
    expect([now >= 0, strike(game.sim).round, strike(game.sim).phase, game.sim.soldier(now)?.name, game.sim.soldier(now)?.team, game.sim.soldier(now)?.alive, game.sim.state.teams[0]!.def]).toEqual([true, 1, STRIKE_PHASE.Freeze, "Ada", 0, true, "raiders"]);
    expect(game.interp.own).toMatchObject({ id: now, predicted: true });
    expect(w.log.some((l) => l.includes("starts over"))).toBe(true);
  }, 60_000);
});
