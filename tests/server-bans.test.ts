/**
 * Persistent server ban list tests (`server/admin/bans.ts`, `server/bans-file.ts`, `server/config.ts`, `server/dedicated.ts`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bans, BANS_FILE_BYTES_MOST, BANS_MOST, parseBansJson, serializeBansJson } from "../server/admin/bans";
import { TERMINAL } from "../server/admin";
import { fileBansStore } from "../server/bans-file";
import { configOf, parseArgs } from "../server/config";
import { Dedicated } from "../server/dedicated";
import { loopback } from "../src/net/loopback";
import { PROTOCOL, type ClientMessage, type JoinMessage, type RefusedMessage, type ServerMessage } from "../src/net/protocol";
import { contentHash } from "../src/sim/content";

const tempDirs: string[] = [];
afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function mkTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), "scrim-bans-"));
  tempDirs.push(dir);
  return dir;
}

describe("persistent server ban list (bans.json)", () => {
  test("parses and serializes bans strictly, deduplicating and sanitizing control chars", () => {
    const raw = JSON.stringify([
      { address: "10.0.0.1", reason: "griefing\nnewline", name: "Troll", at: "2026-12-08T00:00:00Z" },
      { address: "10.0.0.1", reason: "duplicate" },
      { address: "bad addr with spaces", reason: "ignored" },
      { address: "", reason: "empty" },
      "not-an-object",
      { address: "2001:db8::1", reason: "", name: "" },
    ]);
    const parsed = parseBansJson(raw);
    expect(parsed).toEqual([
      { address: "10.0.0.1", reason: "griefing newline", name: "Troll", at: "2026-12-08T00:00:00Z" },
      { address: "2001:db8::1", reason: "", name: "" },
    ]);
    expect(parseBansJson(serializeBansJson(parsed))).toEqual(parsed);
    expect(() => parseBansJson("{}")).toThrow();
  });

  test("fileBansStore persists bans atomically across Dedicated restarts and handles corrupt files safely", () => {
    const dir = mkTemp();
    const file = join(dir, "bans.json");
    const logs: string[] = [];

    // 1. Fresh server bans an address -> written to disk.
    const cfg = configOf({}, { mode: "tdm", map: "dust-yard" }).config;
    const s1 = new Dedicated(cfg, { log: (l) => void logs.push(l), bansStore: fileBansStore(file, (l) => void logs.push(l)) });
    expect(s1.bans.add("192.168.1.44", "aimbot", "Cheater")).toBe(true);
    expect(existsSync(file)).toBe(true);
    expect(existsSync(`${file}.tmp`)).toBe(false);
    const saved = JSON.parse(readFileSync(file, "utf8")) as Array<{ address: string; reason: string; name: string; at?: string }>;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ address: "192.168.1.44", reason: "aimbot", name: "Cheater" });
    expect(typeof saved[0]!.at).toBe("string");

    // 2. Restarted server reloads the ban automatically and enforces it, then unbanning updates disk.
    const s2 = new Dedicated(cfg, { log: (l) => void logs.push(l), bansStore: fileBansStore(file, (l) => void logs.push(l)) });
    expect(s2.bans.has("192.168.1.44")).toBe(true);
    expect(s2.bans.remove("#1")?.address).toBe("192.168.1.44");
    expect(parseBansJson(readFileSync(file, "utf8"))).toEqual([]);

    // 3. Corrupt JSON file logs a warning and starts empty instead of crashing.
    writeFileSync(file, "not valid json", "utf8");
    const warnLogs: string[] = [];
    expect(fileBansStore(file, (l) => void warnLogs.push(l)).load()).toEqual([]);
    expect(warnLogs.some((l) => l.includes("could not read"))).toBe(true);
  });

  test("Bans respects BANS_MOST cap and fires onChange only on mutations (not initial load)", () => {
    let saves = 0;
    const bans = new Bans({ initial: [{ address: "1.2.3.4", reason: "old", name: "" }], onChange: () => void saves++ });
    expect(saves).toBe(0);
    expect(bans.has("1.2.3.4")).toBe(true);
    expect(bans.add("5.6.7.8", "spam")).toBe(true);
    expect(saves).toBe(1);
    expect(bans.remove("9.9.9.9")).toBeNull();
    expect(saves).toBe(1);
    expect(bans.remove("1.2.3.4")?.address).toBe("1.2.3.4");
    expect(saves).toBe(2);
    expect(BANS_MOST).toBe(1024);
  });

  test("CLI --bans and server.json bans config support custom path and off", () => {
    expect(configOf({}).config.bans).toBe("bans.json");
    expect(configOf({}, parseArgs(["--bans=custom-bans.json"]).values).config.bans).toBe("custom-bans.json");
    expect(configOf({}, parseArgs(["--bans=off"]).values).config.bans).toBe("");
    expect(configOf({ bans: false }).config.bans).toBe("");
    expect(configOf({ bans: "" }).errors.length).toBeGreaterThan(0);
  });

  test("normalizes IPv4-mapped IPv6 and uppercase IPv6 addresses, rejects prototype pollution and oversized ban files", () => {
    const bans = new Bans();
    expect(bans.add("::ffff:10.0.0.5", "wallhack")).toBe(true);
    expect(bans.has("10.0.0.5")).toBe(true);
    expect(bans.has("::ffff:10.0.0.5")).toBe(true);
    expect(bans.add("2001:DB8::A", "spam")).toBe(true);
    expect(bans.has("2001:db8::a")).toBe(true);
    expect(bans.add("   ")).toBe(false);
    expect(bans.add("bad addr")).toBe(false);
    expect(bans.remove("::ffff:10.0.0.5")?.address).toBe("10.0.0.5");

    expect(() => parseBansJson('[{"address":"1.1.1.1","__proto__":{"polluted":true}}]')).toThrow(/reserved key/i);
    expect(() => parseBansJson("x".repeat(BANS_FILE_BYTES_MOST + 1))).toThrow(/size limit/i);

    const dir = mkTemp();
    const hugeFile = join(dir, "huge-bans.json");
    writeFileSync(hugeFile, " ".repeat(BANS_FILE_BYTES_MOST + 16), "utf8");
    const warns: string[] = [];
    expect(fileBansStore(hugeFile, (l) => void warns.push(l)).load()).toEqual([]);
    expect(warns.some((l) => l.includes("exceeds limit"))).toBe(true);
  });

  test("enforces persisted bans at the door across Dedicated restarts and exposes sv.ban_file", () => {
    const dir = mkTemp();
    const file = join(dir, "bans.json");
    const cfg = configOf({}, { mode: "tdm", map: "dust-yard", bans: file }).config;

    const runLine = (server: Dedicated, line: string): string[] => {
      const out: string[] = [];
      server.run(line, (l) => void out.push(l.text), TERMINAL);
      return out;
    };

    const tryJoin = (server: Dedicated, addr: string): ServerMessage | RefusedMessage | undefined => {
      const { client, server: host } = loopback<ClientMessage | JoinMessage, ServerMessage | RefusedMessage>();
      let first: ServerMessage | RefusedMessage | undefined;
      client.receive((m) => {
        if (!first) first = m;
      });
      server.open(host, `${addr}:5555`, addr);
      client.send({ t: "hello", protocol: PROTOCOL, content: contentHash(), name: "Guest" });
      return first;
    };

    // 1. Server 1 exposes sv.ban_file as startup-only and bans an address via console.
    const s1 = new Dedicated(cfg, { log: () => {}, bansStore: fileBansStore(file, () => {}) });
    expect(runLine(s1, "sv.ban_file")[0]).toContain(file);
    expect(runLine(s1, "sv.ban_file other.json")[0]).toContain("start");
    runLine(s1, "ban 198.51.100.9 griefing");
    expect(tryJoin(s1, "198.51.100.9")).toMatchObject({ t: "refused", reason: "banned" });

    // 2. Server 2 restarts from bans.json and rejects both plain IPv4 and IPv4-mapped IPv6 forms.
    const s2 = new Dedicated(cfg, { log: () => {}, bansStore: fileBansStore(file, () => {}) });
    expect(tryJoin(s2, "198.51.100.9")).toMatchObject({ t: "refused", reason: "banned" });
    expect(tryJoin(s2, "::ffff:198.51.100.9")).toMatchObject({ t: "refused", reason: "banned" });

    // 3. Unban persists removal so Server 3 admits the client again.
    runLine(s2, "unban 198.51.100.9");
    const s3 = new Dedicated(cfg, { log: () => {}, bansStore: fileBansStore(file, () => {}) });
    expect(tryJoin(s3, "198.51.100.9")).toMatchObject({ t: "hello" });
  });
});
