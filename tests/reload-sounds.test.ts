import { describe, expect, test } from "bun:test";
import { ITEMS } from "../src/sim/content";
import { reloadOf, stageDuration } from "../src/sim/items/reload";
import { decodedShift, RELOAD_SHEET, ReloadSounds, stageEvents, stageSpan, type ReloadSheet } from "../src/audio/reload-sounds";
import { reloadCues } from "../src/audio/cues";
import type { Cue, CueWorld } from "../src/audio/cue-table";
import { buildSheet } from "../tools/reload-sfx/sheet";

const reloading = ITEMS.all.filter((d) => reloadOf(d).kind !== "none");

describe("the reload sheet the game ships", () => {
  test("every item with a reload has events, and every event a clip in the sprite", () => {
    expect(reloading.length).toBeGreaterThan(40);
    for (const def of reloading) {
      const events = RELOAD_SHEET.items[def.id];
      expect(events?.length ?? 0, def.id).toBeGreaterThan(0);
      for (const [, , clip] of events ?? []) {
        const where = RELOAD_SHEET.clips[clip];
        expect(where, `${def.id}: ${clip}`).toBeDefined();
        expect(where![1]).toBeGreaterThan(0.03);
      }
    }
  });

  test("is the sheet the tools make today (a change to it is prepared again: tools/reload-sfx/prepare.ts)", () => {
    const sheet = buildSheet();
    const made = Object.fromEntries(sheet.items.map((i) => [i.item, i.events.map((e) => [e.stage, e.offset, e.clip, e.gain ?? 1])]));
    expect(RELOAD_SHEET.items as unknown).toEqual(made);
    expect(Object.keys(RELOAD_SHEET.clips).sort()).toEqual(sheet.clips.map((c) => c.id).sort());
  });

  test("each event lies within its stage at the item's reload time", () => {
    for (const def of reloading) {
      const reload = reloadOf(def);
      for (const [stage, offset, clip] of RELOAD_SHEET.items[def.id] ?? []) {
        const dur = stageDuration(reload, stage as never);
        expect(offset, `${def.id} ${stage} ${clip}`).toBeGreaterThanOrEqual(0);
        expect(offset, `${def.id} ${stage} ${clip}`).toBeLessThan(dur);
      }
    }
  });

  test("a stage's span reaches its last clip's end, slowed with the game", () => {
    const events = stageEvents(RELOAD_SHEET, "ak47", "bolt");
    expect(events.map((e) => e[2])).toEqual(["ak-handle-back", "ak-handle-release"]);
    const [, offset, clip] = events[1]!;
    const end = offset + RELOAD_SHEET.clips[clip]![1];
    expect(stageSpan(RELOAD_SHEET, "ak47", "bolt")).toBeGreaterThanOrEqual(end);
    expect(stageSpan(RELOAD_SHEET, "ak47", "bolt", 0.5)).toBeGreaterThanOrEqual(offset * 2 + RELOAD_SHEET.clips[clip]![1]);
    expect(stageSpan(RELOAD_SHEET, "ak47", "done")).toBe(0);
    expect(stageSpan(RELOAD_SHEET, "knife", "start")).toBe(0);
  });
});

// ------------------------------------------------------------------ the player

const SHEET: ReloadSheet = {
  first: 0.1,
  level: 0.02,
  clips: { out: [0.1, 0.3], in: [0.5, 0.2] },
  items: { gun: [["magOut", 0.05, "out", 1], ["magIn", 0.1, "in", 0.5], ["magIn", 0.4, "out", 1]] },
};

interface Started {
  at: number;
  offset: number;
  dur: number;
  stopped: boolean;
  gain: number;
}

/** A context whose clock is `now`, recording each source started into it. */
function fakeContext(started: Started[], clock: { now: number }) {
  const buffer = { sampleRate: 1000, getChannelData: () => Float32Array.from({ length: 1000 }, (_, i) => (i >= 130 ? 0.5 : 0)) };
  const ctx = {
    get currentTime() {
      return clock.now;
    },
    decodeAudioData: async () => buffer,
    createGain() {
      const node = { gain: { value: 1 }, connect: (n: unknown) => n };
      return node;
    },
    createBufferSource() {
      let rec: Started | null = null;
      let gain: { gain: { value: number } } | null = null;
      return {
        buffer: null,
        loop: false,
        connect(n: { gain: { value: number } }) {
          gain = n;
          return n;
        },
        start(at: number, offset: number, dur: number) {
          rec = { at, offset, dur, stopped: false, gain: gain?.gain.value ?? 1 };
          started.push(rec);
        },
        stop() {
          if (rec) rec.stopped = true;
        },
      };
    },
  };
  return ctx as unknown as BaseAudioContext;
}

async function loaded(started: Started[], clock: { now: number }) {
  const ctx = fakeContext(started, clock);
  const sounds = new ReloadSounds(SHEET, async () => new ArrayBuffer(8));
  sounds.load(ctx);
  await Bun.sleep(0);
  await Bun.sleep(0);
  const out = { context: ctx } as unknown as AudioNode;
  return { sounds, out };
}

describe("the reload clips' player", () => {
  test("plays each of a stage's clips at its offset from the stage's event, from where it lies in the sprite", async () => {
    // Arrange: the decoded sprite's first sound is 30 ms later than the sheet's (a decoder that keeps the encoder's delay).
    const started: Started[] = [];
    const clock = { now: 10 };
    const { sounds, out } = await loaded(started, clock);

    // Act
    expect(sounds.ready).toBe(true);
    const played = sounds.schedule(out, 10.2, "gun", "magIn", 1, 7);

    // Assert
    expect(played).toBe(true);
    expect(started.map((s) => s.at)).toEqual([10.2 + 0.1, 10.2 + 0.4]);
    expect(started[0]!.offset).toBeCloseTo(0.5 + 0.03, 6);
    expect(started[0]!.dur).toBe(0.2);
    expect(started[1]!.offset).toBeCloseTo(0.1 + 0.03, 6);
    expect(started[0]!.gain).toBeLessThan(started[1]!.gain);
  });

  test("slow motion stretches the offsets, not the clips", async () => {
    const started: Started[] = [];
    const { sounds, out } = await loaded(started, { now: 0 });
    sounds.timeScale = 0.5;
    sounds.schedule(out, 1, "gun", "magIn", 1, 1);
    expect(started.map((s) => s.at)).toEqual([1.2, 1.8]);
    expect(started[0]!.dur).toBe(0.2);
  });

  test("a reload cut short stops its clips still to come; one sounding rings out; another's are left", async () => {
    const started: Started[] = [];
    const clock = { now: 0 };
    const { sounds, out } = await loaded(started, clock);
    sounds.schedule(out, 0, "gun", "magIn", 1, 1);
    sounds.schedule(out, 0, "gun", "magIn", 1, 2);

    clock.now = 0.2;
    sounds.cancel(1, clock.now);

    expect(started.map((s) => s.stopped)).toEqual([false, true, false, false]);
  });

  test("plays nothing for a stage without clips, an item without, or before the sprite is decoded", async () => {
    const started: Started[] = [];
    const { sounds, out } = await loaded(started, { now: 0 });
    expect(sounds.schedule(out, 0, "gun", "bolt", 1, 1)).toBe(false);
    expect(sounds.schedule(out, 0, "rock", "magIn", 1, 1)).toBe(false);
    const cold = new ReloadSounds(SHEET, async () => new ArrayBuffer(8));
    expect(cold.ready).toBe(false);
    expect(cold.plays("gun")).toBe(false);
    expect(cold.schedule(out, 0, "gun", "magIn", 1, 1)).toBe(false);
    expect(started).toEqual([]);
  });

  test("a sprite that fails to load leaves the synthesised foley, and is tried again later", async () => {
    const clock = { now: 5 };
    const ctx = fakeContext([], clock);
    let tries = 0;
    const sounds = new ReloadSounds(SHEET, async () => {
      tries++;
      throw new Error("offline");
    });
    sounds.load(ctx);
    await Bun.sleep(0);
    await Bun.sleep(0);
    sounds.load(ctx);
    await Bun.sleep(0);
    expect(tries).toBe(1);
    expect(sounds.ready).toBe(false);
    clock.now = 60;
    sounds.load(ctx);
    expect(tries).toBe(2);
  });

  test("believes a decoder's shift only within reason", () => {
    const data = new Float32Array(1000);
    data[400] = 0.5;
    expect(decodedShift(data, 1000, { ...SHEET, first: 0.37 })).toBeCloseTo(0.03, 6);
    expect(decodedShift(data, 1000, { ...SHEET, first: 0.1 })).toBe(0);
    expect(decodedShift(new Float32Array(10), 1000, SHEET)).toBe(0);
  });
});

describe("a reload's cues", () => {
  const world: CueWorld = { localId: 1, floorSurface: () => "concrete" as never, soldierAt: () => null, dummyAt: () => null, random: () => 0.5 };

  test("before the clips are decoded, every stage sounds as the synthesised foley, whose reload it is", () => {
    const out: Cue[] = [];
    reloadCues("ak47", "magIn", { x: 1, y: 2 }, true, world, out, 3);
    expect(out.map((c) => [c.name, c.variant, c.source])).toEqual([["reload", "magIn", 3]]);
    reloadCues("ak47", "cancel", { x: 1, y: 2 }, true, world, (out.length = 0, out), 3);
    expect(out).toEqual([]);
  });
});
