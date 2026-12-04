/**
 * Regression tests for `RconGuard` (`server/admin/rcon.ts`):
 * filling the guard's table with other addresses must never evict actively locked attackers,
 * expired entries are pruned first, and a table full of active entries fails closed.
 */
import { describe, expect, test } from "bun:test";
import { RconGuard, RCON_LOCK_MS, RCON_TRIES, RCON_WINDOW_MS } from "../server/admin/rcon";

const TOKEN = "s3cr3t-adm1n";

describe("RconGuard eviction hardening", () => {
  test("flooding >1024 distinct IPs never evicts an actively locked attacker and fails closed when full", () => {
    let now = 1_000;
    const guard = new RconGuard(() => now);
    const attacker = "198.51.100.9";

    // Lock the attacker.
    for (let i = 0; i < RCON_TRIES; i++) guard.wrong(attacker);
    expect(guard.locked(attacker)).toBeGreaterThan(0);

    // Flood with 1100 other distinct IPs within the same window.
    for (let i = 0; i < 1100; i++) {
      const ip = `203.0.${(i >> 8) & 255}.${i & 255}`;
      guard.wrong(ip);
    }

    // Attacker MUST still be locked, even with the right token.
    expect(guard.locked(attacker)).toBeGreaterThan(0);
    expect(guard.judge(attacker, TOKEN, TOKEN)).toMatchObject({ ok: false, why: "locked" });

    // A brand-new unknown IP must fail closed while all slots are actively in-window/locked.
    const newcomer = "192.0.2.250";
    expect(guard.locked(newcomer)).toBeGreaterThan(0);
    expect(guard.judge(newcomer, TOKEN, TOKEN)).toMatchObject({ ok: false, why: "locked" });
  });

  test("expired entries are pruned to make room while still-locked attackers remain locked", () => {
    let now = 1_000;
    const guard = new RconGuard(() => now);
    const attacker = "198.51.100.9";

    // Lock attacker (locked for 5 min = 300s).
    for (let i = 0; i < RCON_TRIES; i++) guard.wrong(attacker);

    // Fill the remaining 1023 slots with single wrong guesses (window = 60s).
    for (let i = 0; i < 1023; i++) {
      guard.wrong(`203.0.${(i >> 8) & 255}.${i & 255}`);
    }
    const newcomer = "192.0.2.77";
    expect(guard.locked(newcomer)).toBeGreaterThan(0);

    // Advance past the 60s window (but still inside the 300s lock).
    now += RCON_WINDOW_MS + 1;
    // Expired 1-try entries are pruned, so the newcomer is allowed again...
    expect(guard.locked(newcomer)).toBe(0);
    expect(guard.judge(newcomer, TOKEN, TOKEN)).toEqual({ ok: true });
    // ...while the locked attacker is STILL locked.
    expect(guard.locked(attacker)).toBeGreaterThan(0);
    expect(guard.judge(attacker, TOKEN, TOKEN)).toMatchObject({ ok: false, why: "locked" });

    // After the full lock expires, the attacker is unlocked too.
    now += RCON_LOCK_MS;
    expect(guard.locked(attacker)).toBe(0);
  });

  test("IPv4-mapped IPv6 addresses share the same lockout bucket as IPv4", () => {
    let now = 1_000;
    const guard = new RconGuard(() => now);
    for (let i = 0; i < RCON_TRIES; i++) guard.wrong("198.51.100.42");
    expect(guard.locked("::ffff:198.51.100.42")).toBeGreaterThan(0);
    expect(guard.judge("::ffff:198.51.100.42", TOKEN, TOKEN)).toMatchObject({ ok: false, why: "locked" });
  });
});
