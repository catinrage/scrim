/**
 * The server's console at its own terminal (server/admin/, server/dedicated.ts `run`; src/server/admin/defs.ts: the
 * registry): every command and variable is in the registry with a behaviour, found by its name, a CS2 spelling or
 * its first `_` for a dot; `sv.*` live (or refused, set only as the server starts); `mp.*` through the sim's actions —
 * a rule at once, Strike's knobs from the next round; `mp.restartgame`, the pause, the bots, `exec`.
 */
import { describe, expect, test } from "bun:test";
import { ADMIN_RUNS } from "../server/admin/console";
import "../server/admin";
import { commandLines } from "../server/admin/runs-console";
import { ADMIN_COMMANDS, adminVariables, lookup } from "../src/server/admin/defs";
import { strikeOf } from "../src/sim/strike/state";
import { players } from "../src/sim/summons/bond";
import { consoleServer } from "./server-console-fixtures";

describe("the registry", () => {
  test("every command has its behaviour; every name it answers to is found — its id, a CS2 spelling, its first _ for a dot", () => {
    for (const d of ADMIN_COMMANDS.all) expect({ id: d.id, run: typeof ADMIN_RUNS[d.id] }).toEqual({ id: d.id, run: "function" });
    expect(lookup("mp.friendly_fire")?.variable?.rule).toBe("friendlyFire");
    expect(lookup("mp_friendlyfire")?.variable?.id).toBe("mp.friendly_fire");
    expect(lookup("MP_FRIENDLY_FIRE")?.variable?.id).toBe("mp.friendly_fire");
    expect(lookup("sv_cheats")?.variable?.id).toBe("sv.cheats");
    expect(lookup("hostname")?.variable?.id).toBe("sv.name");
    expect(lookup("mp_roundtime")?.alias).toEqual({ name: "mp_roundtime", factor: 60 });
    expect(lookup("map")?.command?.id).toBe("changelevel");
    expect(lookup("bot_add")?.command?.id).toBe("bot.add");
    expect(lookup("mp_restartgame")?.command?.id).toBe("mp.restartgame");
    expect(lookup("no_such_thing")).toBeNull();
    // Names are one each: no two definitions answer to the same.
    const names = [...ADMIN_COMMANDS.all.flatMap((d) => [d.id, ...(d.aliases ?? [])]), ...adminVariables().flatMap((v) => [v.id, ...(v.aliases ?? []).map((a) => a.name)])];
    expect(names.length).toBe(new Set(names).size);
  });

  test("every variable reads (cvarlist), and help, find and echo answer", () => {
    const s = consoleServer();
    const list = s.run("cvarlist");
    expect(list.at(-1)).toBe(`${adminVariables().filter((v) => !v.id.startsWith("test-")).length} variables.`);
    expect(list.some((l) => l.startsWith("sv.name (also hostname)") && l.includes('"Scrim server"'))).toBe(true);
    expect(list.some((l) => l.startsWith("mp.friendly_fire") && l.includes("Off"))).toBe(true);
    expect(s.run("cvarlist bot.")).toHaveLength(3);
    expect(s.run("help").some((l) => l.startsWith("kick <player> [reason…]"))).toBe(true);
    expect(s.run("help mp_roundtime")[0]).toContain("not a rule of Team Deathmatch");
    expect(s.run("find cheat").some((l) => l.startsWith("sv.cheats"))).toBe(true);
    expect(s.run('echo "hello there"')).toEqual(["hello there"]);
    expect(s.run("sv_chets 1")[0]).toBe('error: "sv_chets" is no command and no variable of the server. The nearest is sv_cheats.');
  });
});

describe("sv.*", () => {
  test("live: the name, the most players, the empty-server pause, the restart's wait — told to the clients, in the log", () => {
    const s = consoleServer();
    const guest = s.join("Bo");
    s.run('hostname "Friday night"');
    expect([s.dedicated.status().name, s.log.at(-1)]).toEqual(["Friday night", 'sv.name is "Friday night" (the console)']);
    expect(guest.inbox.some((m) => m.t === "server" && m.server.name === "Friday night")).toBe(true);
    s.run("maxplayers 1");
    expect(s.dedicated.status().maxPlayers).toBe(1);
    expect(s.join("Cy").inbox[0]).toMatchObject({ t: "refused", reason: "full" });
    s.run("sv_hibernate_when_empty 0");
    expect(s.dedicated.settings.idle).toBe("run");
    expect(s.run("sv.restart_after 5")[0]).toContain("5 s");
  });

  test("set only at the start: refused with the flag that sets it; the admin token is never printed", () => {
    const s = consoleServer();
    expect(s.run("sv.port 9999")[0]).toBe("error: sv.port is set only as the server starts (--port, or its configuration file).");
    expect(s.run("sv.admin_token")[0]).toContain("set");
    expect(s.run("sv.admin_token").join(" ")).not.toContain("sesame");
    expect(s.run("sv.admin_token x")[0]).toContain("--admin-token, or SCRIM_ADMIN_TOKEN");
    expect(s.run("cvarlist").join("\n")).not.toContain("sesame");
  });

  test("sv.cheats: on and off where the mode has the tools; competitive Strike refuses (D22)", () => {
    const s = consoleServer();
    expect(s.run("sv_cheats 1")[0]).toContain("everyone may use the sandbox's tools");
    expect(s.dedicated.settings.cheats).toBe(true);
    const strike = consoleServer({ mode: "strike", bots: "1v1" });
    expect(strike.run("sv_cheats 1")[0]).toBe("error: sv.cheats: Strike has no sandbox tools — not for its operator, not for anyone.");
    // As it starts: --cheats, refused for the competitive game too.
    expect(consoleServer({ cheats: true }).dedicated.settings.cheats).toBe(true);
    expect(() => consoleServer({ mode: "strike", cheats: true })).toThrow("cheats: Strike has no sandbox tools");
  });

  test("sv.password: kept a secret, and asked of whoever joins from then on", () => {
    // (Set as it starts too: --password, server.json's "password".)
    expect(consoleServer({ password: "x" }).join("Bo").inbox[0]).toMatchObject({ t: "refused", reason: "password" });
    const s = consoleServer();
    expect(s.run("sv_password hunter2")[0]).toContain("set");
    expect(s.run("sv.password")[0]).not.toContain("hunter2");
    expect(s.join("Bo").inbox[0]).toMatchObject({ t: "refused", reason: "password", message: "This server asks for a password." });
    expect(s.join("Bo", { password: "hunter" }).inbox[0]).toMatchObject({ t: "refused", reason: "password", message: "The password is wrong." });
    expect(s.join("Bo", { password: "hunter2" }).inbox[0]?.t).toBe("hello");
    // (The operator's token lets it in without one.)
    expect(s.join("Ada", { token: "sesame" }).inbox[0]?.t).toBe("hello");
    s.run('sv.password ""');
    expect(s.join("Cy").inbox[0]?.t).toBe("hello");
  });
});

describe("mp.*", () => {
  test("a rule changes the server's sim at once, by a logged action; a CS2 spelling does the same", () => {
    const s = consoleServer();
    const sim = s.dedicated.match.sim;
    expect(s.run("mp.friendly_fire 1")[0]).toContain("On  ·  from now on");
    expect(sim.rules.friendlyFire).toBe(true);
    expect(sim.actionLog.at(-1)?.action).toEqual({ type: "setRules", rules: { friendlyFire: true } });
    s.run("mp_friendlyfire 0");
    expect(sim.rules.friendlyFire).toBe(false);
    expect(s.run("mp.friendly_fire")[0]).toContain("0  (Off)");
    expect(s.log.some((l) => l === "mp.friendly_fire is Off, from now on (the console)")).toBe(true);
    // A match's limit: at once, its clock re-reads it.
    expect(s.run("mp_timelimit 3")[0]).toContain("3 min  ·  from now on");
    expect(sim.modeOptions.timeLimit).toBe(180);
    expect(s.run("mp.friendly_fire maybe")[0]).toBe('error: mp.friendly_fire takes on or off: "maybe" is none.');
  });

  test("the spectate rules: through the same machinery — CS2's mp_forcecamera, at once by setRules; competitive Strike's are fixed", () => {
    const s = consoleServer({ idle: "run" });
    const sim = s.dedicated.match.sim;
    expect(s.run("mp_forcecamera 2")[0]).toContain("from now on");
    expect(sim.rules.spectate).toBe(2);
    expect(sim.actionLog.at(-1)?.action).toEqual({ type: "setRules", rules: { spectate: 2 } });
    s.run("mp.free_camera 0");
    expect(sim.rules.freeCamera).toBe(false);
    expect(lookup("mp_forcecamera")?.variable?.id).toBe("mp.spectate");
    expect(consoleServer({ mode: "strike", bots: "1v1" }).run("mp_forcecamera 0")[0]).toBe("error: mp.spectate is not a rule of Strike.");
  });

  test("Strike's knobs: from the next round (mp_roundtime in minutes, as CS2's); a competitive game's limits are none of its rules", () => {
    const s = consoleServer({ mode: "strike", bots: "1v1", idle: "run" });
    const sim = s.dedicated.match.sim;
    expect(s.run("mp_roundtime 1.5")[0]).toContain("90 sec  ·  from the next round");
    expect(s.run("mp_roundtime")[0]).toContain("1.5  (90 sec)");
    expect(sim.actionLog.at(-1)?.action).toEqual({ type: "setModeOptions", options: { roundTime: 90 } });
    expect(strikeOf(sim.state)!.roundTime).toBe(115);
    expect(s.run("mp.fog_of_war 0")[0]).toBe("error: mp.fog_of_war is not a rule of Strike.");
  });

  test("mp.restartgame: told to everyone, the match again after its seconds, every rule as it stands", () => {
    const s = consoleServer({ idle: "run" });
    const guest = s.join("Bo");
    s.run("mp.friendly_fire 1");
    s.pass(1);
    expect(s.dedicated.match.sim.state.tick).toBeGreaterThan(30);
    s.run("mp_restartgame 2");
    expect(guest.said()).toContain("The match restarts in 2 seconds.");
    s.pass(1.5);
    expect(s.dedicated.match.sim.state.tick).toBeGreaterThan(100);
    s.pass(0.6);
    expect(s.dedicated.match.sim.state.tick).toBeLessThan(10);
    expect(s.dedicated.match.sim.rules.friendlyFire).toBe(true);
    expect(guest.said()).toContain("The match has restarted.");
    expect(s.run("mp_restartgame 99")[0]).toContain("seconds is 0 to 60");
  });

  test("mp.pause_match: the clock stands for everyone until mp.unpause_match; in Strike, from the next freeze", () => {
    const s = consoleServer({ idle: "run" });
    s.run("mp_pause_match");
    expect(s.dedicated.match.timeScale).toBe(0);
    const tick = s.dedicated.match.sim.state.tick;
    s.pass(0.5);
    expect(s.dedicated.match.sim.state.tick).toBe(tick);
    expect(s.run("mp.pause_match")[0]).toBe("warning: The match is paused already.");
    s.run("mp_unpause_match");
    s.pass(0.5);
    expect(s.dedicated.match.sim.state.tick).toBeGreaterThan(tick);

    const strike = consoleServer({ mode: "strike", bots: "1v1", idle: "run", rules: { freezeTime: 1, roundTime: 5 } });
    const st = () => strikeOf(strike.dedicated.match.sim.state)!;
    strike.pass(2);
    expect(st().phase).toBe("live");
    expect(strike.run("mp_pause_match")[0]).toBe("The match pauses at the next freeze.");
    expect(strike.dedicated.match.timeScale).toBe(1);
    // (The round runs out by its clock, its end plays, and the next round's freeze holds.)
    for (let i = 0; i < 20 && st().phase !== "freeze"; i++) strike.pass(1);
    strike.pass(3);
    expect([st().round, st().phase, strike.dedicated.match.timeScale]).toEqual([2, "freeze", 0]);
    strike.run("mp_unpause_match");
    strike.pass(2);
    expect(st().phase).toBe("live");
  });
});

describe("the bots", () => {
  test("bot.add puts one on a side (the smaller unless said), bot.kick takes one or all out, bot.quota keeps a count", () => {
    const s = consoleServer({ idle: "run" });
    const sim = (): ReturnType<typeof players> => players(s.dedicated.match.sim.state);
    expect(sim().map((x) => x.team)).toEqual([1, 0, 1, 0]);
    expect(s.run("bot_add 1")[0]).toMatch(/^\w+ joins Task Force\.$/);
    expect(sim().filter((x) => x.team === 1).length).toBe(3);
    expect(s.dedicated.seats).toEqual([2, 3]);
    expect(s.run("bot.kick all")[0]).toBe("5 bots are out.");
    expect([sim().length, s.dedicated.seats]).toEqual([0, [0, 0]]);
    s.run("bot_quota 6");
    expect([sim().length, s.dedicated.seats]).toEqual([6, [3, 3]]);
    expect(s.run("bot_quota")[0]).toContain("6");
    s.run("bot_difficulty 3");
    expect(s.dedicated.match.sim.rules.botDifficulty).toBe("expert");
    expect(s.run("bot.kick Nobody")[0]).toContain('No bot is called "Nobody"');
  });
});

describe("exec", () => {
  const files: Record<string, string> = {
    "server.cfg": 'hostname "From a file" // the name\n# a comment\nmp_friendlyfire 1\n\nexec more\n',
    "more.cfg": "bot_quota 2\nexec loop",
    "loop.cfg": "exec loop",
  };
  test("runs a file beside the server a line each (comments left out); a name that leaves the folder, a loop, a missing file: said", () => {
    const s = consoleServer({ idle: "run" }, { readFile: (name) => files[name] ?? null });
    const out = s.run("exec server.cfg");
    expect(s.dedicated.settings.name).toBe("From a file");
    expect(s.dedicated.match.sim.rules.friendlyFire).toBe(true);
    expect(s.dedicated.seats).toEqual([1, 1]);
    expect(out.some((l) => l.includes("files run each other 4 deep at most"))).toBe(true);
    expect(out.at(-1)).toBe("exec server.cfg: 3 lines run.");
    expect(s.run("exec ../etc/passwd")[0]).toContain("no file's name beside the server");
    expect(s.run("exec nothing")[0]).toBe('error: exec: no file "nothing.cfg" beside the server.');
    expect(commandLines("a // b\n  # c\n\nd")).toEqual(["a", "d"]);
  });
});
