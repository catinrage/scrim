/**
 * The server's console at its terminal (server/terminal.ts, server/main.ts): its input read a line at a time, each run
 * as its operator's; `server.cfg` beside it run as it starts; `quit` stopping it cleanly — and a child that stops with
 * its parent reading no console from its input, and still stopping when that input closes (server/parent.ts).
 */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configOf } from "../server/config";
import type { ParentInput } from "../server/parent";
import { watchTerminal } from "../server/terminal";

/** An input a test writes to, as a terminal's would be read. */
function input(): ParentInput & { write(text: string): void; end(): void } {
  const on: Record<string, ((x?: unknown) => void)[]> = {};
  return {
    on(event: string, listener: (x?: unknown) => void) {
      (on[event] ??= []).push(listener);
      return this;
    },
    write: (text) => on.data?.forEach((fn) => fn(new TextEncoder().encode(text))),
    end: () => on.end?.forEach((fn) => fn()),
  } as ParentInput & { write(text: string): void; end(): void };
}

describe("the terminal", () => {
  test("a line at a time, however the bytes come; blank lines left out; the last one as the input ends", () => {
    const lines: string[] = [];
    const tty = input();
    watchTerminal(tty, (l) => void lines.push(l));
    tty.write("sta");
    tty.write("tus\r\n\n  mp_friendlyfire 1  \nsay he");
    tty.write("llo");
    expect(lines).toEqual(["status", "mp_friendlyfire 1"]);
    tty.end();
    expect(lines).toEqual(["status", "mp_friendlyfire 1", "say hello"]);
    tty.write("quit\n");
    expect(lines).toHaveLength(3);
  });

  test("--console reads it, --console=off never; a server that stops with its parent refuses one", () => {
    expect(configOf(undefined, { console: "true" }).config.console).toBe(true);
    expect(configOf(undefined, { console: "off" }).config.console).toBe(false);
    expect(configOf(undefined).config.console).toBeNull();
    expect(configOf(undefined, { console: "true", stopWithParent: "true" }).errors).toEqual(["console: a server that stops with its parent has its input for that: it reads no console from it"]);
  });
});

/** The server as a program, in `dir`, with these options: its output line by line, its input to write to. */
function program(dir: string, args: readonly string[]) {
  const child = Bun.spawn(["bun", join(import.meta.dir, "../server/main.ts"), "--port=0", "--udp=off", "--log-every=0", ...args], { cwd: dir, stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, SCRIM_ADMIN_TOKEN: "" } });
  const lines: string[] = [];
  void (async () => {
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of child.stdout) {
      rest += decoder.decode(chunk, { stream: true });
      const parts = rest.split(/\r?\n/);
      rest = parts.pop() ?? "";
      lines.push(...parts);
    }
  })();
  const until = async (what: (line: string) => boolean, ms = 15_000): Promise<string> => {
    const t0 = performance.now();
    for (;;) {
      const hit = lines.find(what);
      if (hit !== undefined) return hit;
      if (performance.now() - t0 > ms) throw new Error(`Timed out waiting; the output so far:\n${lines.join("\n")}`);
      await Bun.sleep(20);
    }
  };
  return { child, lines, until, write: (text: string) => void child.stdin.write(text) };
}

describe("the program", () => {
  test("runs server.cfg as it starts, takes a line typed at its terminal, and stops on quit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-console-"));
    try {
      writeFileSync(join(dir, "server.cfg"), '// a server of ours\nhostname "From cfg"\nbot_quota 2\nmp_friendlyfire 1\n');
      const p = program(dir, ["--console"]);
      await p.until((l) => l.includes("exec server.cfg: 3 lines run."));
      expect(p.lines.some((l) => l.includes('sv.name is "From cfg" (the console)'))).toBe(true);
      p.write("status\n");
      await p.until((l) => l.includes('-- "From cfg"'));
      await p.until((l) => /players\s+0 playing, 0 joining, 2 bots/.test(l));
      p.write("quit\n");
      expect(await p.child.exited).toBe(0);
      expect(p.lines.some((l) => l.includes("asked by its console: shutting down"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  }, 30_000);

  test("a child that stops with its parent reads no console, and stops when its input closes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "scrim-child-"));
    try {
      // (Nor does it run a server.cfg beside it: what started it said what it is.)
      writeFileSync(join(dir, "server.cfg"), 'hostname "Never"\n');
      const p = program(dir, ["--hosted", "--mode=tdm"]);
      await p.until((l) => l.startsWith("scrim-server listening"));
      p.write("status\n");
      await Bun.sleep(300);
      expect(p.lines.some((l) => l.includes("-- "))).toBe(false);
      expect(p.lines.some((l) => l.includes("Never"))).toBe(false);
      void p.child.stdin.end();
      expect(await p.child.exited).toBe(0);
      expect(p.lines.some((l) => l.includes("whoever started it has gone: shutting down"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
    }
  }, 30_000);
});
