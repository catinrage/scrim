/**
 * CS's `god` under sv_cheats, and the operator's ways in (track god-cheats): the console's `god` is the player's own
 * soldier's god mode (sim/soldier-tools.ts) — nothing hurts it, nobody else's changes, a bot's is never set; a guest
 * is refused it until the server's cheats are on, its operator is not, and competitive Strike refuses it to everyone.
 * `rcon rules.god 1` sets the match's own god mode on the server (server/admin/variables.ts: the sandbox's switches);
 * `connect <address> <token>` joins as the operator, the token kept out of the scrollback and the history.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { joinServer } from "../src/client/join/join";
import type { JoinPort } from "../src/client/session/session";
import { loopback, type Loopback } from "../src/net/loopback";
import type { ClientMessage, JoinMessage, RefusedMessage, ServerMessage } from "../src/net/protocol";
import type { DoorEnd } from "../src/server/door";
import { mayAct, type MatchOf } from "../src/server/policy";
import { applyDamage } from "../src/sim/damage/damage";
import { DEFAULT_RULES } from "../src/sim/state";
import { sessionConsole } from "./console-fixtures";
import { blow } from "./damage-fixtures";
import { endSessions } from "./session-fixtures";
import { addAt, rangeSim } from "./sim-fixtures";

afterEach(endSessions);

type Wire = Loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>;

describe("a soldier's own god mode (the god action)", () => {
  test("it flips the soldier's own, nothing hurts it then, others are hurt as ever; a bot's is refused", () => {
    const sim = rangeSim();
    const me = addAt(sim, 5.5, 5.5, { team: 0 });
    const other = addAt(sim, 8.5, 5.5, { team: 1 });
    const bot = addAt(sim, 11.5, 5.5, { team: 1, isBot: true });
    expect(sim.dispatch({ type: "god", id: me.id })).toBe("on");
    applyDamage(sim, me.id, blow({ damage: 500 }));
    applyDamage(sim, other.id, blow({ damage: 30 }));
    expect([me.alive, me.hp, other.hp < 100, other.god]).toEqual([true, 100, true, undefined]);
    expect(sim.dispatch({ type: "god", id: bot.id })).toBe("refused");
    expect(sim.dispatch({ type: "god", id: 99 })).toBe("refused");
    // Again: off — and the field gone, as before it was ever set.
    expect(sim.dispatch({ type: "god", id: me.id })).toBe("off");
    expect("god" in me).toBe(false);
    applyDamage(sim, me.id, blow({ damage: 500 }));
    expect(me.alive).toBe(false);
  });

  test("the policy: a guest's own under the server's cheats, never another's; the operator's; nobody's in Strike", () => {
    const match = (mode: string): MatchOf => ({ mode: { id: mode, state: null }, rules: { ...DEFAULT_RULES, tools: true } }) as unknown as MatchOf;
    const guest = { operator: false, soldier: 3 };
    const own = { type: "god", id: 3 } as const;
    expect(mayAct(guest, own, match("sandbox"), { playing: false })).toBe(false);
    expect(mayAct(guest, own, match("sandbox"), { playing: false, cheats: true })).toBe(true);
    expect(mayAct(guest, { type: "god", id: 4 }, match("sandbox"), { playing: false, cheats: true })).toBe(false);
    expect(mayAct({ operator: true, soldier: 3 }, own, match("sandbox"), { playing: false })).toBe(true);
    expect(mayAct({ operator: true, soldier: 3 }, own, match("strike"), { playing: false, cheats: true })).toBe(false);
  });
});

/** A dedicated server (`mode`), and a page's session joined to it as `name` (`token`: as its operator). */
function onServer(name: string, token?: string, mode = "tdm") {
  const made = configOf({ port: 0, logEvery: 0, seed: 5, bots: "1v1", adminToken: "sesame", mode });
  const dedicated = new Dedicated(made.config, { log: () => {} });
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
    for (let i = 0; i < 8; i++) {
      for (const link of links) link.flush();
      dedicated.advance(0);
    }
  };
  flush();
  // (The game takes its first state: its own soldier is known.)
  c.game().advance(0, false);
  const ask = (line: string): string[] => {
    c.run(line);
    flush();
    return c.more();
  };
  const mine = () => dedicated.match.sim.soldier(dedicated.match.joined[0]!.soldier)!;
  return { c, dedicated, flush, ask, mine };
}

describe("god on a server", () => {
  test("a guest: refused until sv.cheats is on, then its own soldier's alone — God mode on, God mode off", () => {
    const w = onServer("Bo");
    w.c.more();
    expect(w.ask("god")).toEqual(["error god is for whoever runs the match: you are a guest in it."]);
    expect(w.mine().god).toBeUndefined();
    w.dedicated.run("sv_cheats 1");
    w.flush();
    expect(w.ask("god")).toEqual(["say God mode on"]);
    expect(w.mine().god).toBe(true);
    expect(w.dedicated.match.sim.state.soldiers.filter((s) => s.god === true).length).toBe(1);
    expect(w.ask("god")).toEqual(["say God mode off"]);
    expect(w.mine().god).toBeUndefined();
  }, 30_000);

  test("the operator: always, without the server's cheats", () => {
    const w = onServer("Ada", "sesame");
    w.c.more();
    expect(w.ask("god")).toEqual(["say God mode on"]);
    expect(w.mine().god).toBe(true);
  }, 30_000);

  test("competitive Strike: refused to everyone, its operator too", () => {
    const w = onServer("Ada", "sesame", "strike");
    w.c.more();
    expect(w.ask("god")[0]).toContain("it has no sandbox tools");
    expect(w.mine().god).toBeUndefined();
  }, 30_000);
});

describe("rcon reaches the match's rules and tools", () => {
  test("rcon rules.god 1 sets the match's god mode on the server; bots.think and the page's other names alike", () => {
    const w = onServer("Bo");
    // (Typed alone by a guest, the server judges it: its operator's.)
    expect(w.ask("rules.god 1")).toEqual(["error rules.god: only the server's operator may do that."]);
    w.c.run("rcon_password sesame");
    expect(w.ask("rcon rules.god 1").some((l) => l.includes("1 (on)"))).toBe(true);
    expect(w.dedicated.match.sim.rules.godMode).toBe(true);
    w.ask("rcon bots.think 0");
    w.ask("rcon rules.infinite_ammo 1");
    w.ask("rcon bots.difficulty hard");
    const rules = w.dedicated.match.sim.rules;
    expect([rules.botsAi, rules.infiniteAmmo, rules.botDifficulty]).toEqual([false, true, "hard"]);
    expect(w.ask("rcon rules.god").some((l) => l.startsWith("row rules.god | 1 (on)"))).toBe(true);
  }, 30_000);

  test("in competitive Strike the sandbox's switches are refused: it has no tools", () => {
    const w = onServer("Ada", "sesame", "strike");
    expect(w.ask("rules.god 1")[0]).toContain("one of the sandbox's tools");
    expect(w.dedicated.match.sim.rules.godMode).toBe(false);
  }, 30_000);
});

describe("connect <address> <admin-token>", () => {
  test("joins as the server's operator; the token is dots in the scrollback and never in the history", () => {
    const w = onServer("Bo");
    expect(w.c.game().guest).toBe(true);
    w.c.run("disconnect");
    w.flush();
    w.c.more();
    expect(w.c.run("connect my-host:4500 sesame")).toEqual(["say Joining my-host:4500 as its operator …"]);
    w.flush();
    w.c.h.session.pickSide(null);
    w.flush();
    expect(w.c.h.session.screen).toBe("playing");
    expect([w.c.game().guest, w.dedicated.match.joined.some((s) => s.operator)]).toEqual([false, true]);
    expect(w.c.core.log.lines.some((l) => l.text.includes("sesame"))).toBe(false);
    expect(w.c.core.log.lines.some((l) => l.text === "connect my-host:4500 ••••••••")).toBe(true);
    expect([...w.c.core.history.lines].some((l) => l.includes("sesame"))).toBe(false);
    // Without a token: kept in the history as ever.
    w.c.run("connect other-host:4500");
    expect([...w.c.core.history.lines]).toContain("connect other-host:4500");
  }, 30_000);
});
