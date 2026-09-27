import { describe, expect, test } from "bun:test";
import { MAX_VOICES, MIN_STEAL_AGE, VOICE_LIMITS, VoiceBudget } from "../src/audio/voices";

describe("voice budget", () => {
  test("admits up to the kind's limit", () => {
    const b = new VoiceBudget<string>();
    for (let i = 0; i < VOICE_LIMITS.shot; i++) {
      expect(b.admit("shot", i * 0.1, 10, `s${i}`)).toBe(true);
      expect(b.stolen).toBeNull();
    }
    expect(b.active(VOICE_LIMITS.shot * 0.1, "shot")).toBe(VOICE_LIMITS.shot);
  });

  test("a full kind steals its oldest voice", () => {
    const b = new VoiceBudget<string>();
    for (let i = 0; i < VOICE_LIMITS.shot; i++) b.admit("shot", i * 0.1, 10, `s${i}`);
    expect(b.admit("shot", 5, 10, "new")).toBe(true);
    expect(b.stolen).toBe("s0");
    expect(b.admit("shot", 5.1, 10, "newer")).toBe(true);
    expect(b.stolen).toBe("s1");
    expect(b.stats.stolen).toBe(2);
    expect(b.active(5.2, "shot")).toBe(VOICE_LIMITS.shot);
  });

  test("a burst arriving at once is dropped rather than stealing voices that only just started (12 pellets)", () => {
    const b = new VoiceBudget<number>();
    let admitted = 0;
    for (let i = 0; i < 12; i++) if (b.admit("impact", 1, 1.5, i)) admitted++;
    expect(admitted).toBe(VOICE_LIMITS.impact);
    expect(b.stats.dropped).toBe(12 - VOICE_LIMITS.impact);
    expect(b.stats.stolen).toBe(0);
    // Once they are older than MIN_STEAL_AGE, a new one may steal.
    expect(b.admit("impact", 1 + MIN_STEAL_AGE, 2, 99)).toBe(true);
    expect(b.stolen).not.toBeNull();
  });

  test("finished voices free their slots", () => {
    const b = new VoiceBudget<number>();
    for (let i = 0; i < VOICE_LIMITS.whizz; i++) b.admit("whizz", 0, 0.3, i);
    expect(b.active(0.1)).toBe(VOICE_LIMITS.whizz);
    expect(b.active(0.31)).toBe(0);
    expect(b.admit("whizz", 0.31, 0.6, 7)).toBe(true);
    expect(b.stolen).toBeNull();
  });

  test("kinds do not steal from each other while the mix has room", () => {
    const b = new VoiceBudget<string>();
    for (let i = 0; i < VOICE_LIMITS.step; i++) b.admit("step", 0, 5, `step${i}`);
    expect(b.admit("shot", 1, 5, "shot")).toBe(true);
    expect(b.stolen).toBeNull();
    expect(b.active(1, "step")).toBe(VOICE_LIMITS.step);
  });

  test("the whole mix is capped: when every slot is taken the oldest voice goes", () => {
    const b = new VoiceBudget<number>(4, { ...VOICE_LIMITS, foley: 10 });
    for (let i = 0; i < 4; i++) b.admit("foley", i, 100, i);
    expect(b.admit("foley", 10, 100, 4)).toBe(true);
    expect(b.stolen).toBe(0);
    expect(b.active(10)).toBe(4);
  });

  test("the local player's own sounds are never stolen by anyone else's", () => {
    const b = new VoiceBudget<string>(MAX_VOICES, { ...VOICE_LIMITS, shot: 2 });
    b.admit("shot", 0, 10, "mine", true);
    b.admit("shot", 1, 10, "bot");
    expect(b.admit("shot", 2, 10, "bot2")).toBe(true);
    expect(b.stolen).toBe("bot");
    // Only priority voices left besides the newest normal one: a normal newcomer steals bot2, never "mine".
    expect(b.admit("shot", 3, 10, "bot3")).toBe(true);
    expect(b.stolen).toBe("bot2");
    // A priority newcomer may take the oldest of all.
    expect(b.admit("shot", 4, 10, "mine2", true)).toBe(true);
    expect(b.stolen).toBe("mine");
  });

  test("a normal sound is dropped when only priority voices could make room", () => {
    const b = new VoiceBudget<string>(MAX_VOICES, { ...VOICE_LIMITS, ui: 1 });
    b.admit("ui", 0, 10, "tick", true);
    expect(b.admit("ui", 1, 10, "other")).toBe(false);
    expect(b.stats.dropped).toBe(1);
  });

  test("a 3v3 firefight never exceeds the limits", () => {
    const b = new VoiceBudget<number>();
    let t = 0;
    for (let i = 0; i < 2000; i++) {
      t += 0.004 + (i % 7) * 0.003;
      b.admit("shot", t, t + 1.5, i);
      for (let k = 0; k < 3; k++) b.admit("impact", t, t + 0.45, i * 10 + k);
      b.admit("casing", t, t + 0.8, i);
      expect(b.active(t, "shot")).toBeLessThanOrEqual(VOICE_LIMITS.shot);
      expect(b.active(t, "impact")).toBeLessThanOrEqual(VOICE_LIMITS.impact);
      expect(b.active(t)).toBeLessThanOrEqual(MAX_VOICES);
    }
    expect(b.stats.stolen).toBeGreaterThan(0);
  });

  test("drain hands back every sounding voice and empties the budget", () => {
    const b = new VoiceBudget<string>();
    b.admit("shot", 0, 5, "a");
    b.admit("step", 0, 5, "b");
    const seen: string[] = [];
    b.drain((h) => seen.push(h));
    expect(seen.sort()).toEqual(["a", "b"]);
    expect(b.active(0.1)).toBe(0);
  });

  test("a voice that has rung out is released once (its nodes can be let go); stolen and drained ones are not", () => {
    const released: string[] = [];
    const b = new VoiceBudget<string>(MAX_VOICES, { ...VOICE_LIMITS, shot: 1 });
    b.onRelease = (h) => released.push(h);
    b.admit("step", 0, 0.25, "step");
    b.admit("shot", 0, 1.5, "old");
    expect(b.admit("shot", 1, 2.5, "new")).toBe(true);
    expect(b.stolen).toBe("old");
    expect(released).toEqual(["step"]);
    b.active(3);
    expect(released).toEqual(["step", "new"]);
    b.active(4);
    expect(released).toEqual(["step", "new"]);
    b.admit("foley", 5, 9, "foley");
    b.drain(() => {});
    b.active(10);
    expect(released).toEqual(["step", "new"]);
  });
});
