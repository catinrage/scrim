/**
 * A seat outlives its link (docs/plan M8.8; CS the yardstick): a dedicated server (server/dedicated.ts) holds the seat
 * of a client whose link drops (src/server/holding.ts, src/server/people.ts) — its body its mode's meanwhile
 * (sim/presence.ts: Strike's bot plays it) — and gives it back, whole, to the client that comes back with its seat's
 * word: the same soldier, its money, its kit, the bomb its bot kept, and a replica that is the server's share again.
 * A link that never comes back is a leave; a goodbye is one at once; a word that is not its seat's is refused.
 */
import { describe, expect, test } from "bun:test";
import type { RefusedMessage } from "../src/net/protocol";
import { HOLD_S, TOKEN_LENGTH } from "../src/server/holding";
import { SILENT_MS } from "../src/server/people";
import { CLOSE } from "../src/net/ws-link";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { printed } from "../server/admin";
import { held, type Held } from "./holding-fixtures";
import { killTeam } from "./net-strike-fixtures";
import { mapById } from "../src/maps";
import { decodeTape } from "../src/replay/tape";
import { playReplay } from "../src/sim/replay";

/** Short clocks: a second of freeze, a long round, a second of its end. */
const QUICK = { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 2 } as const;
const strike = (more: Readonly<Record<string, unknown>> = {}): Held => held({ mode: "strike", map: "dust-yard", bots: "1v1", maxPlayers: 2, modeOptions: QUICK, ...more });
const phase = (h: Held): string => strikeOf(h.dedicated.match.sim.state)!.phase;
/** What `status` prints, line by line. */
function status(h: Held): string[] {
  const out: string[] = [];
  h.dedicated.run("status", (l) => void out.push(printed(l)));
  return out;
}

describe("a seat outlives its link", () => {
  test("held, a bot plays the body; back with its word, the player has it whole — money, kit, the bomb its bot kept — and its replica is the server's share again", () => {
    const h = strike();
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready(0);
    bo.ready(1);
    expect([ada.hello.hold, typeof ada.hello.resume, ada.hello.resume?.length]).toEqual([HOLD_S, "string", TOKEN_LENGTH]);
    for (let i = 0; i < 300 && phase(h) !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
    const body = sim.soldier(ada.you)!;
    const kept = { id: body.id, money: body.money, items: body.items.map((i) => i.def), x: body.x, y: body.y };
    expect(kept.items).toContain("c4");
    const word = ada.hello.resume!;
    // The cable is pulled: no goodbye.
    ada.cut();
    h.pass(0.25);
    expect([sim.soldier(kept.id) === body, body.isBot, body.away, body.items.map((i) => i.def), body.money]).toEqual([true, true, true, kept.items, kept.money]);
    expect(h.log.some((l) => l.startsWith('away: "Ada" (client 1) lost its link (1006)') && l.includes(`its seat is held for ${HOLD_S} s; a bot plays its body meanwhile`))).toBe(true);
    // Bo's roster says so; the server's status counts it down.
    expect(bo.driver.sim.state.roster?.find((r) => r.id === kept.id)?.away).toBe(true);
    h.pass(10);
    expect(status(h).some((l) => /"Ada" · Raiders · link lost, held 1(09|10) s/.test(l))).toBe(true);
    expect([h.dedicated.status().held, h.dedicated.match.clients]).toEqual([1, 2]);
    // Back on a new link: the same soldier, its player's again, everything on it as the bot kept it.
    const answer = ada.back();
    expect(answer?.t).toBe("hello");
    expect([ada.hello.resumed, ada.hello.you, ada.hello.resume === word, ada.driver.resumes]).toEqual([true, kept.id, true, 1]);
    expect([body.isBot, body.away, body.bot, body.items.map((i) => i.def), body.money, sim.soldier(kept.id) === body]).toEqual([false, undefined, null, kept.items, kept.money, true]);
    h.pass(2 / 64);
    expect([ada.same(), ada.driver.sim.soldier(kept.id)?.items.map((i) => i.def), ada.driver.sim.soldier(kept.id)?.money]).toEqual([true, kept.items, kept.money]);
    expect(h.log.some((l) => l.startsWith('back: "Ada" (client 1)') && l.includes("has its seat again"))).toBe(true);
    expect(h.dedicated.status().held).toBe(0);
    // The word is the seat's: whoever comes with it is that seat's client, and the link before it is closed.
    const first = ada.closed.length;
    expect(ada.back(word)?.t).toBe("hello");
    expect([ada.closed.slice(first).map((c) => c.code), ada.you, h.dedicated.match.clients]).toEqual([[CLOSE.Replaced], kept.id, 2]);
  });

  test("a link that never comes back is a leave once its time is out: the bot keeps the body, under its own name", () => {
    const h = held({ reconnectTime: 10 });
    const ada = h.join("Ada");
    ada.ready();
    h.pass(0.25);
    const id = ada.you;
    ada.cut();
    h.pass(9);
    expect([h.dedicated.match.clients, h.dedicated.match.sim.soldier(id)?.away]).toEqual([1, true]);
    h.pass(1.5);
    expect(h.dedicated.match.clients).toBe(0);
    const body = h.dedicated.match.sim.soldier(id)!;
    expect([body.isBot, body.away, body.name === "Ada"]).toEqual([true, undefined, false]);
    expect(h.log.some((l) => l.startsWith('leave: "Ada" (client 1) (away: its seat is let go)') && l.includes("has its body"))).toBe(true);
    expect(ada.back()).toMatchObject({ t: "refused", reason: "resume" });
  });

  test("a goodbye is a leave at once, never held; sv.reconnect_time 0 holds nobody", () => {
    const h = held();
    const ada = h.join("Ada");
    ada.ready();
    h.pass(0.1);
    ada.leave();
    h.pass(0.1);
    expect([h.dedicated.match.clients, h.dedicated.status().held]).toEqual([0, 0]);
    h.dedicated.run("sv.reconnect_time 0");
    const bo = h.join("Bo");
    bo.ready();
    expect(bo.hello.hold).toBe(0);
    bo.cut();
    h.pass(0.1);
    expect([h.dedicated.match.clients, h.log.some((l) => l.startsWith('leave: "Bo"'))]).toEqual([0, true]);
  });

  test("a link that says nothing for a few seconds is taken for lost, whatever its socket says: its seat is held, and the link let go as stale", () => {
    const h = held();
    const ada = h.join("Ada");
    ada.ready();
    h.pass(1);
    const id = ada.you;
    ada.mute();
    h.pass(SILENT_MS / 1000 - 1);
    expect(h.dedicated.status().held).toBe(0);
    h.pass(1.5);
    expect([h.dedicated.status().held, h.dedicated.match.sim.soldier(id)?.away, ada.closed.at(-1)?.code]).toEqual([1, true, CLOSE.Stale]);
    expect(ada.back()?.t).toBe("hello");
    expect([ada.you, h.dedicated.match.sim.soldier(id)?.away]).toEqual([id, undefined]);
  });

  test("a word that is not its seat's is refused; a word names its own seat and no other", () => {
    const h = held();
    const ada = h.join("Ada");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready();
    bo.ready();
    h.pass(0.1);
    const [adaId, boId] = [ada.you, bo.you];
    ada.cut();
    bo.cut();
    h.pass(0.1);
    expect(h.dedicated.status().held).toBe(2);
    // A word of the right length that nobody was given, a word too short, a word that is no text.
    for (const word of ["0".repeat(TOKEN_LENGTH), "abc", ""]) expect([word, (h.join("Eve", "10.0.0.9").back(word) as RefusedMessage | undefined)?.reason]).toEqual([word, "resume"]);
    // Bo's word brings Bo's seat, whoever says it: Ada's stays held for her.
    expect(ada.back(bo.driver.word!)?.t).toBe("hello");
    expect([ada.hello.you, h.dedicated.status().held, h.dedicated.match.sim.soldier(adaId)?.away]).toEqual([boId, 1, true]);
  });
});

describe("late joiners by the mode's rule", () => {
  test("Strike: one who comes while a round is played watches with its side, never in a living bot's place, and plays from the next freeze", () => {
    const h = strike();
    const sim = h.dedicated.match.sim;
    const bo = h.join("Bo", "10.0.0.2");
    bo.ready(1);
    for (let i = 0; i < 300 && phase(h) !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
    const bots = sim.state.soldiers.filter((s) => s.isBot).map((s) => s.id);
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(1 / 64);
    expect([ada.you, ada.driver.watch, ada.driver.watcher, sim.state.soldiers.filter((s) => s.isBot).map((s) => s.id)]).toEqual([-1, 0, { side: 0, waits: true }, bots]);
    expect([sim.state.watchers, h.dedicated.status().watchers]).toEqual([[{ id: -3, name: "Ada", team: 0 }], 1]);
    expect(h.log.some((l) => l === 'ready: "Ada" (client 2) came late: it watches with Raiders until the mode lets it in')).toBe(true);
    expect(status(h).some((l) => l.includes('"Ada" · watching with Raiders until it may play'))).toBe(true);
    // The round is won; the next freeze lets her in, in a Raiders bot's place.
    killTeam(sim, 1);
    for (let i = 0; i < 64 * 10 && ada.you < 0; i++) h.pass(1 / 64);
    expect([phase(h), sim.soldier(ada.you)?.team, sim.soldier(ada.you)?.isBot, ada.driver.watch, sim.state.watchers]).toEqual([STRIKE_PHASE.Freeze, 0, false, undefined, undefined]);
    expect(h.log.some((l) => l.startsWith('in: "Ada" (client 2) plays for Raiders'))).toBe(true);
    h.pass(1 / 64);
    expect(ada.same()).toBe(true);
  });

  test("Team Deathmatch: a late joiner plays at once", () => {
    const h = held();
    const bo = h.join("Bo");
    bo.ready();
    h.pass(5);
    const ada = h.join("Ada", "10.0.0.2");
    ada.ready();
    expect([ada.you >= 0, ada.driver.watch, h.dedicated.status().watchers]).toEqual([true, undefined, 0]);
  });
});

describe("a held seat in the match's tape", () => {
  test("the commands as the server ran them, the bot's play of the body while its player was away, the player's again: the tape replays to the server's own state", async () => {
    const h = held({ mode: "tdm", map: "dust-yard", bots: "2v2", rules: {} });
    const ada = h.join("Ada");
    ada.ready();
    h.pass(1);
    const id = ada.you;
    // Away: a bot plays her body (Team Deathmatch's `away`), with its own mind.
    ada.cut();
    h.pass(4);
    expect([h.dedicated.match.sim.soldier(id)?.isBot, h.dedicated.match.sim.soldier(id)?.away]).toEqual([true, true]);
    ada.back();
    h.pass(2);
    expect([ada.you, h.dedicated.match.sim.soldier(id)?.isBot]).toEqual([id, false]);
    const file = await h.dedicated.sitting.file();
    if (file.refused !== undefined) throw new Error(file.refused);
    const read = await decodeTape(file.bytes);
    if (read.refused !== undefined) throw new Error(read.refused);
    const actions = read.replay.actions.map(([, a]) => (a as { type: string }).type);
    expect(actions).toEqual(expect.arrayContaining(["away", "back"]));
    expect(read.replay.final).toBe(h.dedicated.match.sim.stateHash());
    expect(playReplay(read.replay, mapById)).toEqual({ ok: true, differsAt: -1, steps: read.replay.steps, final: read.replay.final });
  }, 60_000);
});
