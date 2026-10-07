/**
 * The server's console over a client's link (net/protocol.ts `console`; server/dedicated.ts): the operator's lines
 * run as the server's terminal's, their output back to it alone; a guest's `status` and `help`, and nothing else —
 * refused in words; `rcon` with the admin token, a wrong word counted and an address locked after a few; `kick`,
 * `ban`; `changelevel` (everyone told to join again, and put back on its side); `sv.cheats` giving a guest the tools.
 */
import { describe, expect, test } from "bun:test";
import { RCON_TRIES } from "../server/admin";
import { pack, unpack } from "../src/net/wire";
import { CLOSE } from "../src/net/ws-link";
import { strikeOf } from "../src/sim/strike/state";
import { consoleServer, texts } from "./server-console-fixtures";

describe("the console's messages on the wire", () => {
  test("a line, its answer, a word to everyone and what the server says of itself travel as they are; a hello's password too", () => {
    const messages = [
      { t: "console", seq: 3, line: 'kick "Bo B" spamming', rcon: "sesame" },
      { t: "console", n: 9, seq: 3, lines: [{ kind: "row", text: "1 (On)", name: "mp.friendly_fire" }, { kind: "error", text: "no" }] },
      { t: "say", n: 10, text: "Round two — gg" },
      { t: "server", n: 11, server: { name: "Lab", mapHash: 7, players: 2, maxPlayers: 6, cheats: true } },
    ];
    for (const m of messages) expect(unpack(pack(m)).message).toEqual(m);
  });
});

describe("the operator's console over its link", () => {
  test("runs what the terminal runs, and its output comes back to it alone", () => {
    const s = consoleServer();
    const ada = s.join("Ada", { token: "sesame" });
    const bo = s.join("Bo");
    const out = texts(ada.console("status"));
    expect(out[0]).toBe('-- "Scrim server"');
    expect(out.some((l) => l.startsWith("#1") && l.includes('"Ada" (operator) (you)') && l.endsWith("127.0.0.1"))).toBe(true);
    expect(out.some((l) => l.startsWith("#2") && l.includes('"Bo"'))).toBe(true);
    expect(texts(ada.console("mp_friendlyfire 1"))[0]).toContain("On  ·  from now on");
    expect(s.dedicated.match.sim.rules.friendlyFire).toBe(true);
    expect(s.log).toContain('console ("Ada" (client 1)): mp_friendlyfire 1');
    expect(s.log).toContain('mp.friendly_fire is On, from now on ("Ada" (client 1))');
    // (Bo heard nothing of it but the state.)
    expect(bo.inbox.some((m) => m.t === "console")).toBe(false);
  });
});

describe("a guest", () => {
  test("may run status (no addresses) and help; anything else is refused in words, and changes nothing", () => {
    let quits = 0;
    const s = consoleServer({}, { quit: () => void quits++ });
    s.join("Ada", { token: "sesame" });
    const bo = s.join("Bo");
    const status = texts(bo.console("status"));
    expect(status.some((l) => l.includes('"Bo"') && l.includes("(you)"))).toBe(true);
    expect(status.join("\n")).not.toContain("127.0.0.1");
    expect(texts(bo.console("help")).some((l) => l.startsWith("status"))).toBe(true);
    expect(texts(bo.console("help")).some((l) => l.startsWith("kick"))).toBe(false);
    for (const line of ["kick Ada", "quit", "sv_cheats 1", "mp_friendlyfire 1", "changelevel dust-valley", "mp_restartgame", "bot_kick all", "sv.name Mine", "exec server.cfg", "say hi"]) {
      const out = texts(bo.console(line));
      expect({ line, out: out.length, refused: /^error: [\w.]+: only the server's operator may do that\.$/.test(out[0] ?? "") }).toEqual({ line, out: 1, refused: true });
    }
    expect([quits, s.dedicated.match.clients, s.dedicated.match.sim.rules.friendlyFire, s.dedicated.settings.name]).toEqual([0, 2, false, "Scrim server"]);
  });

  test("with sv.cheats on, a guest may use the sandbox's tools on itself; with it off, not", () => {
    const s = consoleServer({ mode: "sandbox", bots: "1v1" });
    const bo = s.join("Bo");
    s.pass(0.1);
    const me = s.dedicated.match.joined[0]!.soldier;
    const give = (seq: number): void => bo.send({ t: "act", tick: 0, seq, action: { type: "give", id: me, item: "medkit" } });
    give(1);
    const has = (): boolean => s.dedicated.match.sim.soldier(me)!.items.some((i) => i.def === "medkit");
    expect(has()).toBe(false);
    s.run("sv_cheats 1");
    give(2);
    expect(has()).toBe(true);
    expect(bo.inbox.some((m) => m.t === "server" && m.server.cheats === true)).toBe(true);
  });
});

describe("rcon", () => {
  test("a wrong password is said and counted, never logged; the right one runs as the operator", () => {
    const s = consoleServer();
    s.join("Ada", { token: "sesame" });
    const bo = s.join("Bo");
    expect(texts(bo.console("sv.name Mine", "guess"))).toEqual([`error: rcon: wrong password (${RCON_TRIES - 1} more tries this minute).`]);
    expect(texts(bo.console("sv.name Mine", "sesame"))[0]).toContain('"Mine"');
    expect(s.dedicated.settings.name).toBe("Mine");
    expect(s.log.join("\n")).not.toContain("guess");
    expect(s.log.join("\n")).not.toContain("sesame");
    expect(s.log.some((l) => l.startsWith("rcon from 127.0.0.1") && l.endsWith("a wrong password"))).toBe(true);
    // Its status has the addresses: rcon is the operator.
    expect(texts(bo.console("status", "sesame")).some((l) => l.endsWith("127.0.0.1"))).toBe(true);
  });

  test("after a few wrong words a minute the address is refused a while — the right word too; a server with no token has no rcon", () => {
    const s = consoleServer();
    const bo = s.join("Bo");
    for (let i = 1; i < RCON_TRIES; i++) bo.console("status", `nope${i}`);
    expect(texts(bo.console("status", "nope"))[0]).toMatch(/^error: rcon: too many wrong passwords from here — refused for \d+ s\.$/);
    expect(texts(bo.console("status", "sesame"))[0]).toContain("refused for");
    // Another address is its own.
    expect(texts(s.join("Cy", { from: "10.0.0.2" }).console("status", "sesame"))[0]).toBe('-- "Scrim server"');
    const open = consoleServer({ adminToken: "" });
    expect(texts(open.join("Bo").console("status", "x"))).toEqual(["error: rcon: this server has no admin token, so no rcon."]);
  });
});

describe("kick and ban", () => {
  test("kick puts a player out with the operator's words; a bot, the operator itself: said", () => {
    const s = consoleServer();
    s.join("Ada", { token: "sesame" });
    const bo = s.join("Bo");
    expect(s.run("kick Ada")[0]).toContain("is the server's operator");
    expect(s.run("kick Bo spamming")).toEqual(['"Bo" is out.']);
    expect(bo.closed()).toEqual({ code: CLOSE.Kicked, reason: "Kicked: spamming" });
    expect(s.dedicated.match.clients).toBe(1);
    expect(s.log.some((l) => l.startsWith('kicked: "Bo" (client 2, 127.0.0.1): spamming'))).toBe(true);
    const bot = s.dedicated.match.sim.state.soldiers.find((x) => x.isBot)!;
    expect(s.run(`kick ${bot.name}`)[0]).toBe(`error: "${bot.name}" is a bot: bot.kick takes it out.`);
    expect(s.run("kick #9")[0]).toBe("error: No player is #9: status lists them.");
  });

  test("ban keeps the address out for the server's life; banlist lists it; unban lets it in again", () => {
    const s = consoleServer();
    const bo = s.join("Bo", { from: "10.0.0.7" });
    s.run("ban #1 cheating");
    expect(bo.closed()?.code).toBe(CLOSE.Kicked);
    expect(s.join("Bo again", { from: "10.0.0.7" }).inbox[0]).toMatchObject({ t: "refused", reason: "banned" });
    expect(s.join("Cy", { from: "10.0.0.8" }).inbox[0]?.t).toBe("hello");
    expect(s.run("banlist")).toEqual(['#1                     10.0.0.7 · "Bo" · cheating']);
    s.run("ban 10.0.0.9");
    expect(s.dedicated.bans.has("10.0.0.9")).toBe(true);
    s.run("unban #1");
    expect(s.join("Bo", { from: "10.0.0.7" }).inbox[0]?.t).toBe("hello");
    expect(s.run("unban 1.2.3.4")[0]).toContain("is no banned address");
  });
});

describe("changelevel", () => {
  test("a new match on that map and mode; everyone is told to join again, and joining is put back on its side", () => {
    const s = consoleServer({ idle: "run" });
    const ada = s.join("Ada", { side: 1 });
    s.pass(0.1);
    expect(s.run("changelevel depot")[0]).toBe("error: Team Deathmatch is not played on Depot: name the mode too (changelevel depot <mode>).");
    expect(s.run("map dust-valley tdm")[0]).toBe("Changing to Dust Valley, Team Deathmatch: everyone joins it again.");
    expect(ada.closed()).toEqual({ code: CLOSE.Changing, reason: "Changing map: Dust Valley" });
    expect([s.dedicated.map, s.dedicated.mode, s.dedicated.match.sim.map.data.def.id]).toEqual(["dust-valley", "tdm", "dust-valley"]);
    // Ada joins again, asking no side: hers.
    s.join("Ada");
    s.pass(0.1);
    const seat = s.dedicated.match.joined[0]!;
    expect(s.dedicated.match.sim.soldier(seat.soldier)!.team).toBe(1);
    s.run("changelevel dust-strike strike");
    expect(strikeOf(s.dedicated.match.sim.state)).not.toBeNull();
    expect(s.run("changelevel depot")[0]).toContain("Strike is not played on Depot");
    expect(s.run("changelevel nowhere")[0]).toContain('"nowhere" is no map');
  });

  test("the rules set carry over to the next match where its mode has them", () => {
    const s = consoleServer();
    s.run("mp_friendlyfire 1");
    s.run("changelevel dust-valley");
    expect(s.dedicated.match.sim.rules.friendlyFire).toBe(true);
  });
});
