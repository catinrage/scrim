/**
 * The server's console, held against what a stranger sends (docs/plan track S; the security review of
 * track/server-console): a guest's sandbox tools under `sv.cheats` budgeted, and the match's hulls capped; wrong admin
 * tokens and passwords in a hello counted by address with rcon's, a locked address refused whatever word it sends; a
 * proxy's `X-Forwarded-For` believed from that proxy alone; a client's console lines budgeted; the admin token a
 * secret; names quoted whole in the log and in `status`; `exec` kept to the server's folder and to so many lines.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loggable, RCON_TRIES } from "../server/admin";
import { EXEC_LINES_MOST } from "../server/admin/console";
import { COMMAND_FILE_MOST, readCommandFile } from "../server/command-file";
import { clientAddress } from "../server/forwarded";
import { lookup } from "../src/server/admin/defs";
import { CONSOLE_BURST, GUEST_TOOLS_BURST } from "../src/server/seat";
import { VEHICLES_MOST } from "../src/sim/content/vehicles";
import { Sim } from "../src/sim/sim";
import { RANGE } from "./sim-fixtures";
import { stopHosts, testHost, until } from "./net-fixtures";
import { consoleServer, texts } from "./server-console-fixtures";

afterEach(stopHosts);

describe("a guest's tools under sv.cheats (HIGH 1)", () => {
  test("a match holds VEHICLES_MOST hulls at most, whoever asks", () => {
    const sim = new Sim(RANGE, { mode: "sandbox" });
    let made = 0;
    for (let i = 0; i < VEHICLES_MOST + 5; i++) if ((sim.dispatch({ type: "spawnVehicle", def: "pickup", x: 4 + (i % 8) * 6, y: 4 + Math.floor(i / 8) * 6, angle: 0 }) ?? -1) >= 0) made++;
    expect(made).toBe(VEHICLES_MOST);
  });

  test("a guest's tools are a few at once: past its budget they are refused", () => {
    const s = consoleServer({ mode: "sandbox", bots: "1v1", cheats: true });
    const bo = s.join("Bo");
    s.pass(0.05);
    const me = s.dedicated.match.joined[0]!.soldier;
    for (let seq = 1; seq <= 20; seq++) bo.send({ t: "act", tick: 0, seq, action: { type: "refill", id: me } });
    s.dedicated.advance(0);
    const answers = bo.inbox.flatMap((m) => (m.t === "state" ? (m.answers ?? []) : []));
    expect(answers).toHaveLength(20);
    expect(answers.filter((a) => a.result === true)).toHaveLength(GUEST_TOOLS_BURST);
    // (The operator's are its own: not budgeted.)
    const ada = s.join("Ada", { token: "sesame" });
    s.pass(0.05);
    const hers = s.dedicated.match.joined.find((x) => x.operator)!.soldier;
    for (let seq = 1; seq <= 20; seq++) ada.send({ t: "act", tick: 0, seq, action: { type: "refill", id: hers } });
    s.dedicated.advance(0);
    expect(ada.inbox.flatMap((m) => (m.t === "state" ? (m.answers ?? []) : [])).filter((a) => a.result === true)).toHaveLength(20);
  });
});

describe("guessing the secret words (HIGH 2)", () => {
  test("wrong tokens in a hello are counted by address: past a few the address is refused, the right token too; another address is its own", () => {
    const s = consoleServer();
    for (let i = 0; i < RCON_TRIES; i++) expect(s.join("Bo", { token: `guess${i}` }).inbox[0]?.t).toBe("hello");
    expect(s.join("Bo", { token: "sesame" }).inbox[0]).toMatchObject({ t: "refused", reason: "locked" });
    // (Without a word it joins as a guest; another address is not locked.)
    expect(s.join("Bo").inbox[0]?.t).toBe("hello");
    expect(s.join("Ada", { token: "sesame", from: "10.0.0.2" }).inbox[0]).toMatchObject({ t: "hello", operator: true });
    expect(s.log.join("\n")).not.toContain("guess");
  });

  test("wrong passwords count with them, and with rcon's words: one guard an address", () => {
    const s = consoleServer({ password: "hunter2" });
    expect(s.join("Bo", { password: "a" }).inbox[0]).toMatchObject({ reason: "password" });
    expect(s.join("Bo", { password: "b" }).inbox[0]).toMatchObject({ reason: "password" });
    const guest = s.join("Bo", { password: "hunter2" });
    expect(texts(guest.console("status", "nope"))[0]).toContain("too many wrong passwords");
    expect(s.join("Bo", { password: "hunter2" }).inbox[0]).toMatchObject({ t: "refused", reason: "locked" });
  });
});

describe("behind a proxy (MEDIUM 3)", () => {
  test("X-Forwarded-For is believed from the trusted proxy alone, its last entry, when that is an address", () => {
    expect(clientAddress("127.0.0.1", "203.0.113.9", "127.0.0.1")).toBe("203.0.113.9");
    expect(clientAddress("::ffff:127.0.0.1", "10.0.0.1, 203.0.113.9", "127.0.0.1")).toBe("203.0.113.9");
    expect(clientAddress("198.51.100.4", "203.0.113.9", "127.0.0.1")).toBe("198.51.100.4");
    expect(clientAddress("127.0.0.1", "203.0.113.9", "")).toBe("127.0.0.1");
    expect(clientAddress("127.0.0.1", "not an address", "127.0.0.1")).toBe("127.0.0.1");
    expect(clientAddress("127.0.0.1", null, "127.0.0.1")).toBe("127.0.0.1");
  });

  test("a socket from the trusted proxy is its client's address; the header from anyone else is ignored", async () => {
    const trusted = testHost({ trustedProxy: "127.0.0.1" });
    const plain = testHost();
    const open = (url: string): WebSocket => new WebSocket(url, { headers: { "x-forwarded-for": "203.0.113.9" } } as unknown as string[]);
    const a = open(trusted.url);
    const b = open(plain.url);
    await until(() => trusted.links.length === 1 && plain.links.length === 1, "both links");
    expect([trusted.links[0]!.peer.address, plain.links[0]!.peer.address.endsWith("127.0.0.1")]).toEqual(["203.0.113.9", true]);
    a.close();
    b.close();
  });
});

describe("a client's console lines (MEDIUM 4)", () => {
  test("a few a second: past the burst they are dropped, and the client told once", () => {
    const s = consoleServer();
    const bo = s.join("Bo");
    for (let seq = 1; seq <= 20; seq++) bo.send({ t: "console", seq, line: "status" });
    s.dedicated.advance(0);
    const answers = bo.inbox.flatMap((m) => (m.t === "console" ? [m] : []));
    const notices = answers.filter((m) => m.lines[0]?.text.startsWith("Too many console lines"));
    expect([answers.length, notices.length]).toEqual([CONSOLE_BURST + 1, 1]);
    // A moment later it may send again.
    s.tick(2000);
    expect(texts(bo.console("status"))[0]).toBe('-- "Scrim server"');
  });
});

describe("the small things (LOW 5–8)", () => {
  test("the admin token is a secret: its value is left out of the log", () => {
    expect(lookup("sv.admin_token")?.variable?.secret).toBe(true);
    expect(loggable("sv.admin_token hunter2")).toBe("sv.admin_token …");
  });

  test("names are quoted whole, quotes and all, in the log and in status", () => {
    const s = consoleServer();
    s.join('Bo" (operator) "x', { from: "10.0.0.3" });
    expect(s.log.some((l) => l.startsWith(`join: ${JSON.stringify('Bo" (operator) "x')} from`))).toBe(true);
    expect(s.run("status").some((l) => l.includes(JSON.stringify('Bo" (operator) "x')) && !l.includes('"x" (operator)'))).toBe(true);
  });

  test("exec: no device of Windows' names, nothing outside the server's folder, so many lines in all", () => {
    const files: Record<string, string> = { "big.cfg": Array.from({ length: EXEC_LINES_MOST + 40 }, () => "echo x").join("\n"), "nest.cfg": "exec big\nexec big" };
    const s = consoleServer({}, { readFile: (name) => files[name] ?? null });
    for (const name of ["CON", "nul.cfg", "com1.txt", "LPT9", "a..cfg", "../x.cfg", "dir/x.cfg"]) expect(s.run(`exec ${name}`)[0]).toContain("no file's name beside the server");
    const out = s.run("exec nest");
    // (nest.cfg's own two lines are of the same budget.)
    expect(out.filter((l) => l === "x")).toHaveLength(EXEC_LINES_MOST - 2);
    expect(out.some((l) => l.includes(`files of commands run ${EXEC_LINES_MOST} lines at most`))).toBe(true);
  });

  test("a file of commands is read from the server's folder alone, and only of a file's size", () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-cfg-"));
    const outside = mkdtempSync(join(tmpdir(), "scrim-out-"));
    try {
      writeFileSync(join(dir, "server.cfg"), "hostname x\n");
      writeFileSync(join(outside, "secret.cfg"), "hidden\n");
      symlinkSync(join(outside, "secret.cfg"), join(dir, "link.cfg"));
      writeFileSync(join(dir, "huge.cfg"), "x".repeat(COMMAND_FILE_MOST + 1));
      expect(readCommandFile(dir, "server.cfg")).toBe("hostname x\n");
      for (const name of ["link.cfg", "huge.cfg", "../secret.cfg", "missing.cfg", " server.cfg"]) expect({ name, text: readCommandFile(dir, name) }).toEqual({ name, text: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});
