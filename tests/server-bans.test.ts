/**
 * Persistent server ban list tests (`server/admin/bans.ts`, `server/bans-file.ts`, `server/config.ts`, `server/dedicated.ts`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bans, BANS_MOST, parseBansJson, serializeBansJson } from "../server/admin/bans";
import { fileBansStore } from "../server/bans-file";
import { configOf, parseArgs } from "../server/config";
import { Dedicated } from "../server/dedicated";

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
});
