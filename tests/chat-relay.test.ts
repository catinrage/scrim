/**
 * Chat on a match's server (server/chat.ts, net/protocol.ts "Chat"): a line to everyone and to a side, relayed by the
 * real `MatchServer` to real clients by CS's rules — the dead and the spectators heard by their own unless the dead
 * talk (`rules.deadTalk`, sv_deadtalk), a side's line by that side alone, a spectator's team line by spectators —,
 * cleaned, cut, held to each client's budget; the server's console's `say` as "Console"; and lines of every bad shape
 * dropped without a word.
 */
import { describe, expect, test } from "bun:test";
import type { ChatLine } from "../src/client/net/chat-inbox";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { ClientMessage } from "../src/net/protocol";
import { CHAT_TEXT_MOST } from "../src/net/protocol";
import { CHAT_FLOOD, cleanChat, hears, type ChatStanding } from "../src/server/chat";
import { MatchServer } from "../src/server/match-server";
import { CHAT_BURST } from "../src/server/seat";
import { freeForAll } from "../src/sim/teams/teams";
import { ruleById, ruleOfVariable, variableOf } from "../src/sim/match-rules";
import { DEFAULT_RULES } from "../src/sim/state";
import { join } from "./server-fixtures";

type Client = ReturnType<typeof join>;

/** A team match with four bots a side, and clients at the controls of some of them, or watching. */
function match() {
  const server = new MatchServer({ mode: "tdm", map: DUST_YARD, bots: [3, 3], seed: 4 });
  const side = (team: number): number[] => server.sim.state.soldiers.filter((s) => s.team === team).map((s) => s.id);
  const [a0, b0] = [side(0), side(1)];
  const seat = (name: string, soldier: number, watch?: number): Client => join(server, { seat: { soldier, operator: false, name, ...(watch !== undefined ? { watch } : {}) } });
  const c = {
    ada: seat("Ada", a0[0]!),
    bo: seat("Bo", a0[1]!),
    cy: seat("Cy", b0[0]!),
    dee: seat("Dee", -1, -1),
  };
  /** What each client has read, as "name: text" with its marks. */
  const read = (client: Client): string[] => client.driver.chat.lines.map(print);
  const say = (client: Client, text: unknown, team = false): void => client.link.client.send({ t: "chat", text, ...(team ? { team: true } : {}) } as ClientMessage);
  const kill = (id: number): void => {
    server.sim.soldier(id)!.alive = false;
  };
  return { server, c, read, say, kill, a0, b0 };
}

const print = (l: ChatLine): string => `${l.from === "player" ? "" : `[${l.from}] `}${l.spec ? "*SPEC* " : l.dead ? "*DEAD* " : ""}${l.team ? "(Team) " : ""}${l.name}: ${l.text}`;

describe("who hears a line", () => {
  test("the living's line to everyone reaches everyone; to its side, its side alone (its dead too)", () => {
    const w = match();
    w.kill(w.a0[1]!);
    w.say(w.c.ada, "rush b");
    w.say(w.c.ada, "I go long", true);
    expect(w.read(w.c.ada)).toEqual(["Ada: rush b", "(Team) Ada: I go long"]);
    expect(w.read(w.c.bo)).toEqual(["Ada: rush b", "(Team) Ada: I go long"]);
    expect(w.read(w.c.cy)).toEqual(["Ada: rush b"]);
    expect(w.read(w.c.dee)).toEqual(["Ada: rush b"]);
    // (The line names its side: the colour its name is printed in.)
    expect(w.c.cy.driver.chat.lines[0]!.side).toBe(0);
  });

  test("the dead's lines reach only the dead and the spectators, unless the dead talk (sv_deadtalk)", () => {
    const w = match();
    w.kill(w.a0[1]!);
    w.kill(w.b0[0]!);
    w.say(w.c.bo, "he is one hp");
    w.say(w.c.bo, "two on a", true);
    expect(w.read(w.c.ada)).toEqual([]);
    expect(w.read(w.c.bo)).toEqual(["*DEAD* Bo: he is one hp", "*DEAD* (Team) Bo: two on a"]);
    expect(w.read(w.c.cy)).toEqual(["*DEAD* Bo: he is one hp"]);
    expect(w.read(w.c.dee)).toEqual(["*DEAD* Bo: he is one hp"]);
    w.server.sim.state.rules.deadTalk = true;
    w.say(w.c.bo, "gg");
    w.say(w.c.bo, "nt", true);
    expect(w.read(w.c.ada)).toEqual(["*DEAD* Bo: gg", "*DEAD* (Team) Bo: nt"]);
    expect(w.read(w.c.cy)).toEqual(["*DEAD* Bo: he is one hp", "*DEAD* Bo: gg"]);
  });

  test("a spectator's line reaches the dead and the spectators; to its 'side', the spectators alone", () => {
    const w = match();
    const eve = join(w.server, { seat: { soldier: -1, operator: false, name: "Eve", watch: -1 } });
    w.kill(w.b0[0]!);
    w.say(w.c.dee, "nice spray");
    w.say(w.c.dee, "anyone for a coffee", true);
    expect(w.read(w.c.ada)).toEqual([]);
    expect(w.read(w.c.cy)).toEqual(["*SPEC* Dee: nice spray"]);
    expect(w.read(eve)).toEqual(["*SPEC* Dee: nice spray", "*SPEC* (Team) Dee: anyone for a coffee"]);
    expect(w.read(w.c.dee)).toEqual(["*SPEC* Dee: nice spray", "*SPEC* (Team) Dee: anyone for a coffee"]);
  });

  test("the rule itself: every pairing, and a free-for-all's side is the soldier alone", () => {
    const teams = { teams: [{ def: "a", spawns: 0, score: 0 }, { def: "b", spawns: 1, score: 0 }], relations: [0, 1, 1, 0] } as never;
    const alive = (side: number): ChatStanding => ({ living: true, spec: false, side });
    const dead = (side: number): ChatStanding => ({ living: false, spec: false, side });
    const spec: ChatStanding = { living: false, spec: true, side: -1 };
    expect([hears(alive(0), alive(1), false, false, teams), hears(alive(0), alive(1), true, false, teams), hears(alive(0), dead(0), true, false, teams), hears(alive(0), spec, true, false, teams)]).toEqual([true, false, true, false]);
    expect([hears(dead(0), alive(0), true, false, teams), hears(dead(0), dead(0), true, false, teams), hears(dead(0), dead(1), true, false, teams), hears(dead(0), alive(0), true, true, teams)]).toEqual([false, true, false, true]);
    expect([hears(spec, dead(0), true, true, teams), hears(spec, alive(0), false, true, teams), hears(spec, alive(0), false, false, teams)]).toEqual([false, true, false]);
    const ffa = { teams: [{ def: "a", spawns: 0, score: 0 }], relations: freeForAll(1) } as never;
    expect([hears(alive(0), alive(0), true, false, ffa), hears(alive(0), alive(0), false, false, ffa)]).toEqual([false, true]);
  });

  test("mp.dead_talk (sv_deadtalk): a match rule, off by default — CS's competitive way", () => {
    const def = ruleById("deadTalk")!;
    expect([variableOf(def), ruleOfVariable("sv_deadtalk")?.id, DEFAULT_RULES.deadTalk, def.host]).toEqual(["mp.dead_talk", "deadTalk", false, true]);
  });
});

describe("what a line may be", () => {
  test("control characters and the marks that turn or hide text are out, its ends trimmed, cut at the cap", () => {
    expect(cleanChat("  gg\u0000 wp\n\tall‮  ")).toBe("gg wp all");
    expect(cleanChat("a​⁦b\u0085c\u007f")).toBe("a b c");
    expect([cleanChat(""), cleanChat(" \u0001 "), cleanChat(5), cleanChat(null), cleanChat({}), cleanChat("x".repeat(CHAT_TEXT_MOST * 4 + 1))]).toEqual([null, null, null, null, null, null]);
    expect(cleanChat("y".repeat(300))).toBe("y".repeat(CHAT_TEXT_MOST));
    // (Cut by code points: no character split in two.)
    expect(Array.from(cleanChat("😀".repeat(200))!)).toHaveLength(CHAT_TEXT_MOST);
  });

  test("a line of a bad shape is dropped, the match untouched; markup travels as text", () => {
    const w = match();
    const bad: unknown[] = [{ t: "chat" }, { t: "chat", text: 7 }, { t: "chat", text: ["hi"] }, { t: "chat", text: { toString: "x" } }, { t: "chat", text: "\u0000\u0001" }, { t: "chat", text: "z".repeat(5000) }, { t: "chat", text: null, team: "yes" }];
    for (const m of bad) w.c.ada.link.client.send(m as ClientMessage);
    expect(w.read(w.c.cy)).toEqual([]);
    w.c.ada.link.client.send({ t: "chat", text: "<b>hi</b>", team: "yes" } as never);
    // (A `team` that is not true is a line to everyone.)
    expect(w.read(w.c.cy)).toEqual(["Ada: <b>hi</b>"]);
  });

  test("past a client's budget its lines are dropped and it is told once, alone; a breath later it speaks again", () => {
    const clock = { ms: 0 };
    const server = new MatchServer({ mode: "tdm", map: DUST_YARD, bots: [1, 1], seed: 2 }, { now: () => clock.ms });
    const ids = server.sim.state.soldiers.map((s) => s.id);
    const ada = join(server, { seat: { soldier: ids[0]!, name: "Ada" } });
    const bo = join(server, { seat: { soldier: ids[1]!, name: "Bo" } });
    for (let i = 0; i < CHAT_BURST + 3; i++) ada.link.client.send({ t: "chat", text: `spam ${i}` });
    expect(bo.driver.chat.lines.map((l) => l.text)).toEqual(Array.from({ length: CHAT_BURST }, (_, i) => `spam ${i}`));
    expect(ada.driver.chat.lines.filter((l) => l.from === "notice").map((l) => l.text)).toEqual([CHAT_FLOOD]);
    clock.ms += 1500;
    ada.link.client.send({ t: "chat", text: "sorry" });
    expect(bo.driver.chat.lines.at(-1)?.text).toBe("sorry");
  });

  test("the server's console says a line in everyone's chat, as Console", () => {
    const w = match();
    w.server.sayInChat("Round two in a minute");
    for (const client of Object.values(w.c)) expect(w.read(client)).toEqual(["[console] Console: Round two in a minute"]);
  });
});
