/**
 * Regression tests for datagram framing and replay window (`src/net/datagram.ts`):
 * sequence-jump bounding (`NUMBER_MOST` / absurd initial sequence poisoning) and round-trip encoding.
 */
import { describe, expect, test } from "bun:test";
import { DATAGRAM_MOST, PROBE_SIZE, readDatagram, Seen, TOKEN_MOST, writeDatagram } from "../src/net/datagram";

const NUMBER_MOST = 2 ** 48 - 1;

describe("Seen sequence window", () => {
  test("accepts sequential and modestly out-of-order packets within the 64-packet window and rejects duplicates", () => {
    const seen = new Seen();
    expect(seen.take(1)).toBe(true);
    expect(seen.take(1)).toBe(false);
    expect(seen.take(5)).toBe(true);
    expect(seen.take(3)).toBe(true);
    expect(seen.take(3)).toBe(false);
    expect(seen.take(2)).toBe(true);
    expect(seen.take(4)).toBe(true);
    expect(seen.highest).toBe(5);
    // Older than 64 behind highest is rejected.
    expect(seen.take(70)).toBe(true);
    expect(seen.take(6)).toBe(false);
    expect(seen.take(7)).toBe(true);
  });

  test("rejects NUMBER_MOST and oversized forward jumps so one packet cannot permanently kill the window", () => {
    const seen = new Seen();
    expect(seen.take(1)).toBe(true);
    expect(seen.take(NUMBER_MOST)).toBe(false);
    expect(seen.highest).toBe(1);
    expect(seen.take(1 + 4097)).toBe(false);
    expect(seen.highest).toBe(1);
    // Subsequent valid packets continue to be accepted.
    expect(seen.take(2)).toBe(true);
    expect(seen.take(4098)).toBe(true);
    expect(seen.highest).toBe(4098);
  });

  test("rejects absurd initial sequence numbers on the very first packet", () => {
    const seen = new Seen();
    expect(seen.take(NUMBER_MOST)).toBe(false);
    expect(seen.take(4097)).toBe(false);
    expect(seen.take(0)).toBe(false);
    expect(seen.take(-1)).toBe(false);
    expect(seen.highest).toBe(0);
    expect(seen.take(1)).toBe(true);
    expect(seen.highest).toBe(1);
  });

  test("datagram codec still encodes and decodes full 48-bit sequence numbers and tokens", () => {
    const raw = writeDatagram(3, false, TOKEN_MOST, NUMBER_MOST, [1234, 1200], Uint8Array.from([1, 2, 3]))!;
    const parsed = readDatagram(raw)!;
    expect(parsed.token).toBe(TOKEN_MOST);
    expect(parsed.number).toBe(NUMBER_MOST);
    expect(parsed.highest).toBe(1234);
    expect(parsed.taken).toBe(1200);
    expect([...parsed.payload]).toEqual([1, 2, 3]);
    expect(writeDatagram(1, false, 1, 1, null, null, PROBE_SIZE)!.length).toBeGreaterThanOrEqual(PROBE_SIZE);
    expect(writeDatagram(3, true, 1, 1, null, new Uint8Array(DATAGRAM_MOST))).toBeNull();
  });
});
