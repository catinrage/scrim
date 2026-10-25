/**
 * The page's console on a server (client/console/server-lines.ts; client/net/server-console.ts): the real console over
 * the real session, joined to a real dedicated server (server/dedicated.ts) over a link that delivers when the test
 * says. The operator's lines that name the server's commands and variables go to the server as typed, and what it
 * printed comes back into the scrollback; a guest's are judged there; `rcon_password` (a secret: dots, no history)
 * and `rcon`; and in a match of the page's own the server's names are said to be a server's.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer } from "../src/client/join/join";
import type { JoinPort } from "../src/client/session/session";
import { loopback, type Loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { sessionConsole } from "./console-fixtures";
import { endSessions } from "./session-fixtures";

afterEach(endSessions);

type Wire = Loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>;

/** A dedicated server, a page's session joined to it as `name` (`token`: as its operator), and the way to let the link deliver. */
function onServer(name: string, token?: string) {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "1v1", adminToken: "sesame" });
  const log: string[] = [];
  const dedicated = new Dedicated(made.config, { log: (line) => void log.push(line) });
  const links: Wire[] = [];
  const port: JoinPort = {
    join: (request, hear) =>
      joinServer(request, hear, {
        link: () => {
          const link: Wire = loopback({ deferred: true, copy: "json" });
          links.push(link);
          dedicated.open(link.server as DoorEnd, "127.0.0.1");
          return link.client;
        },
        timed: false,
      }),
    show: () => {},
  };
  const c = sessionConsole({ join: { address: "my-host:4500", name, side: "auto", ...(token ? { token } : {}) } }, { join: port });
  const flush = (): void => {
    for (let i = 0; i < 8; i++) for (const link of links) link.flush();
  };
  flush();
  /** A line run, answered: the server's turn runs it, the answer arrives. */
  const ask = (line: string): string[] => {
    c.run(line);
    flush();
    dedicated.advance(0);
    flush();
    return c.more();
  };
  return { c, dedicated, log, flush, ask };
}

describe("what the server's console does to a page on it", () => {
  test("a change of map: the page joins the server again at once, on the side it had; a kick: the failure screen says so", () => {
    const w = onServer("Ada", "sesame");
    w.flush();
    const before = w.c.game();
    const seat = (): number => w.dedicated.match.joined[0]?.soldier ?? -1;
    const team = w.dedicated.match.sim.soldier(seat())!.team;
    w.dedicated.run("changelevel dust-valley");
    for (let i = 0; i < 6; i++) {
      w.flush();
      w.dedicated.advance(0);
    }
    const after = w.c.game();
    expect([w.c.h.session.screen, after === before, after.sim.map.data.def.id]).toEqual(["playing", false, "dust-valley"]);
    expect(w.dedicated.match.sim.soldier(seat())?.team).toBe(team);
    expect([after.guest, w.dedicated.match.joined[0]?.operator]).toEqual([false, true]);
    // Put out: the failure screen, with the operator's words.
    const bo = onServer("Bo");
    bo.dedicated.run("kick Bo enough");
    bo.flush();
    expect([bo.c.h.session.screen, bo.c.h.session.failed]).toEqual(["failed", { kind: "kicked", title: "Kicked", message: "Kicked: enough." }]);
    // (Two pages and three games built: more than the default's few seconds on a busy machine.)
  }, 30_000);

  test("the server's say: a line of everyone's chat, as Console (its words as text)", () => {
    const w = onServer("Bo");
    w.dedicated.run("say <b>gg</b> all");
    w.flush();
    const chat = w.c.game().chat!;
    expect(chat.lines.map((l) => [l.from, l.name, l.text])).toEqual([["console", "Console", "<b>gg</b> all"]]);
    expect(w.log.some((l) => l.includes("say: <b>gg</b> all"))).toBe(true);
  });
});

describe("the page's console on a server", () => {
  test("as its operator: the server's commands and variables run on the server, and their output comes back", () => {
    const w = onServer("Ada", "sesame");
    expect([w.c.game().remote, w.c.game().guest]).toEqual([true, false]);
    const status = w.ask("status");
    expect(status[0]).toBe('head "Scrim server"');
    expect(status.some((l) => l.startsWith("row #1 | ") && l.includes('"Ada" (operator) (you)'))).toBe(true);
    expect(w.ask("mp_friendlyfire 1").some((l) => l.includes("On  ·  from now on"))).toBe(true);
    expect(w.dedicated.match.sim.rules.friendlyFire).toBe(true);
    // The page's own `mp.*` stands for the server's: the server's answers.
    expect(w.ask("mp.friendly_fire").some((l) => l.includes("1  (On)"))).toBe(true);
    expect(w.ask("hostname Lab").some((l) => l.includes('"Lab"'))).toBe(true);
    // `map` is the server's to do on a server: changelevel.
    expect(w.ask("map depot")[0]).toContain("Team Deathmatch is not played on Depot");
    // help lists the server's commands too; the completion offers them.
    expect(w.c.run("help").some((l) => l.startsWith("head Server · Players"))).toBe(true);
    expect(w.c.core.complete("kic", 3).candidates.map((x) => x.value)).toContain("kick");
    expect(w.c.core.complete("sv_ch", 5).candidates.map((x) => x.value)).toContain("sv_cheats");
  });

  test("as a guest: status and help; the rest refused by the server in words", () => {
    const w = onServer("Bo");
    expect(w.c.game().guest).toBe(true);
    expect(w.ask("status").some((l) => l.includes('"Bo" (you)'))).toBe(true);
    expect(w.ask("kick Bo")).toEqual(["error kick: only the server's operator may do that."]);
    expect(w.ask("sv_cheats 1")).toEqual(["error sv.cheats: only the server's operator may do that."]);
    expect(w.dedicated.settings.cheats).toBe(false);
  });

  test("with the server's cheats on, a guest's console has the sandbox's tools: the server takes them of its own soldier", () => {
    const w = onServer("Bo");
    w.c.game().advance(0, false);
    expect(w.c.run("give medkit")[0]).toBe("error give is for whoever runs the match: you are a guest in it.");
    w.dedicated.run("sv_cheats 1");
    w.flush();
    w.c.run("give medkit");
    w.flush();
    const me = w.dedicated.match.sim.soldier(w.dedicated.match.joined[0]!.soldier)!;
    expect(me.items.some((i) => i.def === "medkit")).toBe(true);
  });

  test("rcon: the password is a secret — dots in the scrollback, nothing in the history; with it, a line runs as the operator", () => {
    const w = onServer("Bo");
    expect(w.ask("rcon status")).toEqual(["error rcon needs the server's password first: rcon_password <password>."]);
    w.c.run("rcon_password wrong");
    expect(w.c.core.log.lines.some((l) => l.text.includes("wrong"))).toBe(false);
    expect(w.ask("rcon sv_cheats 1")[0]).toBe("error rcon: wrong password (2 more tries this minute).");
    w.c.run("rcon_password sesame");
    expect(w.ask("rcon sv_cheats 1").some((l) => l.includes("everyone may use the sandbox's tools"))).toBe(true);
    expect(w.dedicated.settings.cheats).toBe(true);
    expect([...w.c.core.history.lines].some((l) => l.includes("sesame") || l.includes("wrong"))).toBe(false);
    expect(w.c.core.log.lines.some((l) => l.text.includes("sesame"))).toBe(false);
    expect(w.log.join("\n")).not.toContain("sesame");
  });

  test("rcon's line completes as the server's operator types it: its names, then their arguments", () => {
    const w = onServer("Bo");
    const values = (line: string, caret = line.length): string[] => w.c.core.complete(line, caret).candidates.map((x) => x.value);
    // A guest's own line offers only what it may run; after rcon, every name of the server's — its variables too.
    expect(values("kic")).not.toContain("kick");
    expect(values("rcon kic")).toContain("kick");
    expect(values("rcon sv_ch")).toContain("sv_cheats");
    expect(values("rcon ma")).toContain("map");
    const at = w.c.core.complete("rcon kic", 8);
    expect([at.start, at.end, at.typed]).toEqual([5, 8, "kic"]);
    // The arguments: a map, a switch, a player, a difficulty.
    expect(values("rcon changelevel dust-v")).toEqual(["dust-valley"]);
    expect(values("rcon map dust-yard ")).toContain("sandbox");
    expect(values("rcon sv_cheats ")).toEqual(["1", "0"]);
    expect(values("rcon kick ")).toContain("Bo");
    expect(values("rcon bot_difficulty ")).toContain("hard");
    expect(w.c.core.complete("rcon kick ", 10).usage).toBe("kick <player> [reason…]");
    // Nothing past a word that is none of the server's; and the operator's own line completes the arguments too.
    expect(values("rcon nonsense ")).toEqual([]);
    expect(onServer("Ada", "sesame").c.core.complete("changelevel dep", 15).candidates.map((x) => x.value)).toEqual(["depot"]);
  });

  test("in a match of the page's own the server's names are a server's: said so", () => {
    const c = sessionConsole();
    expect(c.run("status")).toEqual(["error status is a server's: this match is not on one (the server's console is reached on a server — connect <address>)."]);
    expect(c.run("rcon status")[0]).toContain("this match is not on one");
    // An rcon password is for the server the page is on: none here.
    expect(c.run("rcon_password x")).toEqual(["error rcon_password is for the server you are on: join it first (connect <address>)."]);
  });

  test("the rcon password is the server's it was given on: leaving that server forgets it", () => {
    const w = onServer("Bo");
    w.c.run("rcon_password sesame");
    expect(w.ask("rcon sv_cheats 1").some((l) => l.includes("everyone may use"))).toBe(true);
    w.c.run("disconnect");
    w.flush();
    // (Back on the same server: it is asked for again.)
    w.c.h.session.join({ address: "my-host:4500", name: "Bo", side: "auto" });
    w.flush();
    expect(w.c.h.session.screen).toBe("playing");
    expect(w.ask("rcon status")).toEqual(["error rcon needs the server's password first: rcon_password <password>."]);
  });
});
