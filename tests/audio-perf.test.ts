/**
 * Regression tests for Track 2D (fix-audio-perf):
 * 1. theme.mp3 HTMLAudioElement streaming, fallback buffer release + loopsWhole, and UiBus heal recovery
 * 2. WeakMap<BaseAudioContext, Map<string, AudioBuffer>> caching in RoundAnnouncer, ReloadSounds, ItemSounds
 * 3. Dirty-checked AudioParam updates (F9) in SpinLoop, VehicleLoop, VehicleEngineLoop, BeamLoop, FireLoop
 * 4. bodyHit repeat gate gap (F5) suppresses 64 Hz minigun voice-steal storm
 * 5. Pooled HRTF PannerNodes per AudioContext (around.ts + engine.ts) with safe fallback
 * 6. Idle continuous DSP bed shutdown & one-shot drip/thunder/bird disconnect on ended (F10)
 * 7. "interrupted" AudioContext resume (G7), flashbang tinnitus Effects volume routing (G8), and SoundGuard cut() cleanup
 */
import { describe, expect, test } from "bun:test";
import { Ambience } from "../src/audio/ambience";
import { BeamLoop } from "../src/audio/beam-loops";
import { CUE_INFO, makeCue } from "../src/audio/cue-table";
import { AudioCore } from "../src/audio/engine";
import { FireLoop } from "../src/audio/fire-loops";
import { GUARD, MIX_POINTS, type FaultWord } from "../src/audio/guard";
import { ItemSounds } from "../src/audio/item-sounds";
import { ReloadSounds, type ReloadSheet } from "../src/audio/reload-sounds";
import { RoundAnnouncer } from "../src/audio/round-announcer";
import { emptyPlacement } from "../src/audio/spatial";
import { SpinLoop } from "../src/audio/spin-loops";
import { Ringing } from "../src/audio/synth-grenades";
import { RepeatGate } from "../src/audio/timing";
import { VehicleLoop, type VehicleSound } from "../src/audio/vehicle-loops";
import { emptyWeatherMix } from "../src/audio/weather-mix";
import { WeatherSound } from "../src/audio/weather-sound";
import { lookOf } from "../src/client/looks";
import { HUMVEE_LOOK, PICKUP_LOOK, QUAD_LOOK } from "../src/client/looks/vehicles/looks";
import { TICK_DT } from "../src/sim/types";
import { isThemeMusicActive, playThemeMusic, stopThemeMusic } from "../src/ui/kit/theme";
import { fakeCore, FakeAudioContext, withFakeAudio, type FakeContext, type FakeNode } from "./audio-fake";

const STEP = GUARD.period + 0.01;

function reaches(from: FakeNode, to: unknown, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.outputs].some((n) => reaches(n, to, seen));
}

function tapsOf(owner: unknown): { pre: FakeNode; post: FakeNode } {
  const { pre, post } = (owner as { guard: { pre: FakeNode; post: FakeNode } }).guard;
  return { pre, post };
}

function countTargetEvents(ctx: FakeContext, mark = 0): number {
  let total = 0;
  for (let i = mark; i < ctx.nodes.length; i++) {
    const n = ctx.nodes[i]!;
    for (const v of Object.values(n)) {
      if (v && typeof v === "object" && "events" in v && Array.isArray((v as { events: unknown[] }).events)) {
        for (const e of (v as { events: { kind: string }[] }).events) if (e.kind === "target") total++;
      }
    }
  }
  return total;
}

describe("1. theme.mp3 streaming, fallback release, and UiBus heal recovery", () => {
  test("streams via HTMLAudioElement + createMediaElementSource without fetch/decodeAudioData, and re-attaches on UiBus heal", async () => {
    await withFakeAudio(async () => {
      const g = globalThis as { Audio?: unknown; fetch?: typeof fetch };
      const hadAudio = "Audio" in g;
      const realAudio = g.Audio;
      const realFetch = g.fetch;
      let fetches = 0;
      const created: { src: string; loop: boolean; paused: boolean; plays: number; pauses: number; currentTime: number }[] = [];
      g.fetch = (async () => {
        fetches++;
        return new Response(new Uint8Array(16), { status: 200 });
      }) as unknown as typeof fetch;
      g.Audio = class FakeAudio {
        src: string;
        loop = false;
        paused = true;
        plays = 0;
        pauses = 0;
        currentTime = 0;
        constructor(url = "") {
          this.src = url;
          created.push(this);
        }
        play() {
          this.paused = false;
          this.plays++;
          return Promise.resolve();
        }
        pause() {
          this.paused = true;
          this.pauses++;
        }
        load() {}
      };
      try {
        const core = new AudioCore();
        core.unlock();
        const face = FakeAudioContext.made[1]!;
        const quiet = face.census().live;

        await playThemeMusic(core);
        expect(fetches).toBe(0);
        expect(created).toHaveLength(1);
        expect(created[0]!.loop).toBe(true);
        expect(created[0]!.plays).toBe(1);
        const mediaNodes = face.nodes.filter((n) => n.kind === "mediaElementSource");
        expect(mediaNodes).toHaveLength(1);
        expect(reaches(mediaNodes[0]!, core.ui)).toBe(true);
        expect(reaches(mediaNodes[0]!, face.destination)).toBe(true);

        // Interface chain heals: core.ui is rebuilt, theme music must re-attach to the new core.ui!
        const oldUi = core.ui;
        tapsOf((core as unknown as { face: unknown }).face).post.signal = Number.NaN;
        face.advance(STEP);
        core.watch();
        expect(core.ui).not.toBe(oldUi);
        expect(reaches(mediaNodes[0]!, core.ui)).toBe(true);
        expect(reaches(mediaNodes[0]!, face.destination)).toBe(true);

        stopThemeMusic();
        expect(created[0]!.paused).toBe(true);
        expect(created[0]!.pauses).toBe(1);
        expect(face.census().live).toBe(quiet);
      } finally {
        stopThemeMusic();
        if (hadAudio) g.Audio = realAudio;
        else delete g.Audio;
        g.fetch = realFetch!;
      }
    });
  });

  test("falls back to fetch+decodeAudioData when HTMLAudioElement stream fails, and allows retry after NotAllowedError", async () => {
    await withFakeAudio(async () => {
      const g = globalThis as { Audio?: unknown; fetch?: typeof fetch };
      const hadAudio = "Audio" in g;
      const realAudio = g.Audio;
      const realFetch = g.fetch;
      let fetches = 0;
      let mode: "not-allowed" | "not-supported" = "not-allowed";
      g.fetch = (async () => {
        fetches++;
        return new Response(new Uint8Array(16), { status: 200 });
      }) as unknown as typeof fetch;
      g.Audio = class FailingAudio {
        src: string;
        loop = false;
        preload = "";
        paused = true;
        currentTime = 0;
        constructor(url = "") {
          this.src = url;
        }
        play() {
          const err = new Error(mode === "not-allowed" ? "autoplay blocked" : "stream unsupported");
          err.name = mode === "not-allowed" ? "NotAllowedError" : "NotSupportedError";
          return Promise.reject(err);
        }
        pause() {
          this.paused = true;
        }
        load() {}
      };
      try {
        const core = new AudioCore();
        core.unlock();
        const face = FakeAudioContext.made[1]!;

        // Autoplay block should clean up quietly without falling back or locking out future retries.
        await playThemeMusic(core);
        expect(fetches).toBe(0);
        expect(isThemeMusicActive()).toBe(false);

        // Stream failure should fall back to fetch() + decodeAudioData() and play on core.ui.
        mode = "not-supported";
        await playThemeMusic(core);
        expect(fetches).toBe(1);
        expect(isThemeMusicActive()).toBe(true);
        const played = face.nodes.filter((n) => n.kind === "bufferSource" && n.startedAt !== undefined);
        expect(played).toHaveLength(1);
        expect(reaches(played[0]!, core.ui)).toBe(true);
      } finally {
        stopThemeMusic();
        if (hadAudio) g.Audio = realAudio;
        else delete g.Audio;
        g.fetch = realFetch!;
      }
    });
  });

  test("fallback decoded buffer releases themeBuffer on stop, respects loopsWhole, and recovers after UiBus heal", async () => {
    await withFakeAudio(async () => {
      const realFetch = globalThis.fetch;
      let fetches = 0;
      globalThis.fetch = (async () => {
        fetches++;
        return new Response(new Uint8Array(16), { status: 200 });
      }) as unknown as typeof fetch;
      try {
        const core = new AudioCore();
        core.unlock();
        const face = FakeAudioContext.made[1]!;
        // Simulate a 48 kHz 2.7 s decoded buffer (129600 frames fails loopsWhole(129600, 48000)).
        face.decodeAudioData = async () => face.createBuffer(2, 129600, 48000);

        await playThemeMusic(core);
        expect(fetches).toBe(1);
        const first = face.nodes.filter((n) => n.kind === "bufferSource" && n.startedAt !== undefined);
        expect(first).toHaveLength(1);
        // Non-whole buffer must not use native .loop = true (avoids Chromium wrap fault); instead replays cleanly on ended.
        expect((first[0] as unknown as { loop?: boolean }).loop).toBe(false);
        face.advance(3);
        const replayed = face.nodes.filter((n) => n.kind === "bufferSource" && n.startedAt !== undefined);
        expect(replayed).toHaveLength(2);
        expect(reaches(replayed[1]!, core.ui)).toBe(true);

        // UiBus heal must rebuild and re-attach fallback theme to the fresh core.ui.
        const oldUi = core.ui;
        tapsOf((core as unknown as { face: unknown }).face).post.signal = Number.NaN;
        face.advance(STEP);
        core.watch();
        expect(core.ui).not.toBe(oldUi);
        const activeAfterHeal = face.nodes.filter((n) => n.kind === "bufferSource" && n.startedAt !== undefined && reaches(n, core.ui));
        expect(activeAfterHeal).toHaveLength(1);
        expect(reaches(activeAfterHeal[0]!, face.destination)).toBe(true);

        // Stop releases themeBuffer, so a subsequent play re-fetches instead of pinning PCM forever.
        stopThemeMusic();
        await playThemeMusic(core);
        expect(fetches).toBe(2);
      } finally {
        stopThemeMusic();
        globalThis.fetch = realFetch;
      }
    });
  });
});

describe("2. WeakMap<BaseAudioContext, Map<string, AudioBuffer>> caches", () => {
  test("RoundAnnouncer reuses decoded buffers across matches on the same AudioContext and isolates across contexts", async () => {
    const a = fakeCore();
    const b = fakeCore();
    let fetches = 0;
    let decodesA = 0;
    let decodesB = 0;
    Object.assign(a.ctx, { decodeAudioData: async () => { decodesA++; return a.ctx.createBuffer(1, 1000, 2000); } });
    Object.assign(b.ctx, { decodeAudioData: async () => { decodesB++; return b.ctx.createBuffer(1, 1000, 2000); } });
    const fetchClip = async () => { fetches++; return new ArrayBuffer(4); };

    const match1 = new RoundAnnouncer(a.core, fetchClip);
    match1.follow(1);
    await Bun.sleep(0);
    const afterMatch1 = fetches;
    expect(afterMatch1).toBeGreaterThan(10);
    expect(decodesA).toBe(afterMatch1);

    // Match 2 on the same AudioCore/AudioContext must not re-fetch or re-decode!
    const match2 = new RoundAnnouncer(a.core, fetchClip);
    match2.follow(1);
    await Bun.sleep(0);
    expect(fetches).toBe(afterMatch1);
    expect(decodesA).toBe(afterMatch1);

    // A different AudioContext must decode its own buffers.
    const other = new RoundAnnouncer(b.core, fetchClip);
    other.follow(1);
    await Bun.sleep(0);
    expect(decodesB).toBe(afterMatch1);
  });

  test("ReloadSounds isolates decoded buffers per AudioContext and never serves stale cross-context buffers", async () => {
    const sheet: ReloadSheet = { first: 0.1, level: 0.02, clips: { out: [0.1, 0.2] }, items: { gun: [["magOut", 0.05, "out", 1]] } };
    const makeCtx = () => {
      const buf = { sampleRate: 1000, getChannelData: () => new Float32Array(1000) };
      const buffersUsed: unknown[] = [];
      const ctx = {
        currentTime: 0,
        decodeAudioData: async () => buf,
        createGain: () => ({ gain: { value: 1 }, connect: (n: unknown) => n }),
        createBufferSource: () => {
          const src = { buffer: null as unknown, connect: (n: unknown) => n, start() { buffersUsed.push(src.buffer); }, stop() {} };
          return src;
        },
      } as unknown as BaseAudioContext;
      return { ctx, buf, buffersUsed, out: { context: ctx } as unknown as AudioNode };
    };
    const c1 = makeCtx();
    const c2 = makeCtx();
    let fetches = 0;
    const bank = new ReloadSounds(sheet, async () => { fetches++; return new ArrayBuffer(4); });

    bank.load(c1.ctx);
    await Bun.sleep(0);
    await Bun.sleep(0);
    expect(fetches).toBe(1);
    expect(bank.schedule(c1.out, 0, "gun", "magOut", 1, 1)).toBe(true);
    expect(c1.buffersUsed[0]).toBe(c1.buf);

    // Calling schedule with c2 before loading into c2 must NOT serve c1's buffer!
    expect(bank.schedule(c2.out, 0, "gun", "magOut", 1, 1)).toBe(false);
    bank.load(c2.ctx);
    await Bun.sleep(0);
    await Bun.sleep(0);
    expect(fetches).toBe(2);
    expect(bank.schedule(c2.out, 0, "gun", "magOut", 1, 1)).toBe(true);
    expect(c2.buffersUsed[0]).toBe(c2.buf);
    expect(c2.buffersUsed[0]).not.toBe(c1.buf);
  });

  test("ItemSounds isolates decoded buffers per AudioContext and never serves stale cross-context buffers", async () => {
    const a = fakeCore();
    const b = fakeCore();
    const bufA = a.ctx.createBuffer(1, 1000, 2000) as AudioBuffer;
    const bufB = b.ctx.createBuffer(1, 1000, 2000) as AudioBuffer;
    Object.assign(a.ctx, { decodeAudioData: async () => bufA });
    Object.assign(b.ctx, { decodeAudioData: async () => bufB });
    const bank = new ItemSounds(async () => new ArrayBuffer(4));
    const cue = makeCue("pickup", 0, 0, { weapon: "ak47" });

    bank.follow(a.ctx as unknown as BaseAudioContext);
    await Bun.sleep(0);
    expect(bank.schedule(a.core, a.core.sfx, 1, cue)).toBe(true);
    // Must NOT serve bufA to b.core!
    expect(bank.schedule(b.core, b.core.sfx, 1, cue)).toBe(false);

    bank.follow(b.ctx as unknown as BaseAudioContext);
    await Bun.sleep(0);
    expect(bank.schedule(b.core, b.core.sfx, 1, cue)).toBe(true);
    const bSources = b.ctx.nodes.filter((n) => n.kind === "bufferSource" && n.started !== null);
    expect(bSources.every((s) => s.buffer === bufB)).toBe(true);
  });
});

describe("3. Dirty-checked AudioParam automation (defect F9)", () => {
  test("steady-state SpinLoop, VehicleLoop + VehicleEngineLoop, BeamLoop, and FireLoop emit 0 redundant setTargetAtTime calls", () => {
    const p = { ...emptyPlacement(), gain: 0.7, cutoff: 8000, pan: 0.2 };
    const e = { ...emptyPlacement(), gain: 0.5, cutoff: 6000, pan: -0.3 };

    // SpinLoop
    {
      const { core, ctx } = fakeCore();
      const mark = ctx.nodes.length;
      const loop = new SpinLoop(core, lookOf("m134")!.sound.spin!, 0);
      loop.follow(0.1, 1, true, p);
      const afterFirst = countTargetEvents(ctx, mark);
      expect(afterFirst).toBeGreaterThan(0);
      for (let i = 1; i <= 120; i++) loop.follow(0.1 + i / 60, 1, true, p);
      expect(countTargetEvents(ctx, mark)).toBe(afterFirst);
      // Real change updates params.
      loop.follow(3, 0.4, false, { ...p, gain: 0.3, pan: -0.4 });
      expect(countTargetEvents(ctx, mark)).toBeGreaterThan(afterFirst);
      loop.stop(3.1);
    }

    // VehicleLoop + VehicleEngineLoop (all three vehicles at steady idle & steady cruise)
    for (const look of [PICKUP_LOOK, HUMVEE_LOOK, QUAD_LOOK]) {
      const { core, ctx } = fakeCore();
      const origOsc = ctx.createOscillator;
      Object.assign(ctx, {
        createPeriodicWave: () => ({}),
        createOscillator: () => Object.assign(origOsc(), { setPeriodicWave: () => {} }),
      });
      const mark = ctx.nodes.length;
      const loop = new VehicleLoop(core, look, 0);
      const steady: VehicleSound = { id: 1, x: 0, y: 0, speed: 0, throttle: 0, slip: 0, horn: false, running: true, top: 20, surface: "stone" };
      // Let EngineDrive settle to steady idle first.
      for (let i = 0; i < 30; i++) loop.follow(0.05 + i / 60, steady, p);
      const settled = countTargetEvents(ctx, mark);
      for (let i = 30; i < 150; i++) loop.follow(0.05 + i / 60, steady, p);
      expect(countTargetEvents(ctx, mark)).toBe(settled);
      // Acceleration updates engine & road params.
      loop.follow(3, { ...steady, speed: 12, throttle: 1, horn: true }, { ...p, pan: -0.5 });
      expect(countTargetEvents(ctx, mark)).toBeGreaterThan(settled);
      loop.stop(3.1);
    }

    // BeamLoop
    {
      const { core, ctx } = fakeCore();
      const mark = ctx.nodes.length;
      const loop = new BeamLoop(core, lookOf("laser-rifle")!.sound.beam!, 0);
      loop.follow(0.1, true, "wall", p, e);
      const afterFirst = countTargetEvents(ctx, mark);
      expect(afterFirst).toBeGreaterThan(0);
      for (let i = 1; i <= 120; i++) loop.follow(0.1 + i / 60, true, "wall", p, e);
      expect(countTargetEvents(ctx, mark)).toBe(afterFirst);
      loop.follow(3, true, "body", p, { ...e, gain: 0.2 });
      expect(countTargetEvents(ctx, mark)).toBeGreaterThan(afterFirst);
      loop.stop(3.1);
    }

    // FireLoop
    {
      const { core, ctx } = fakeCore();
      const mark = ctx.nodes.length;
      const voice = lookOf("flamethrower")!.sound.stream!;
      const loop = new FireLoop(core, voice, 0);
      loop.follow(0.1, voice, 0.8, 0.5, p);
      const afterFirst = countTargetEvents(ctx, mark);
      expect(afterFirst).toBeGreaterThan(0);
      for (let i = 1; i <= 120; i++) loop.follow(0.1 + i / 60, voice, 0.8, 0.5, p);
      expect(countTargetEvents(ctx, mark)).toBe(afterFirst);
      loop.follow(3, voice, 0, 0, { ...p, gain: 0.2 });
      expect(countTargetEvents(ctx, mark)).toBeGreaterThan(afterFirst);
      loop.stop(3.1);
    }
  });
});

describe("4. 64 Hz minigun bodyHit repeat gate (defect F5)", () => {
  test("bodyHit.gap exceeds TICK_DT and caps 64 Hz consecutive hits to ~22 Hz", () => {
    expect(CUE_INFO.bodyHit.gap).toBeGreaterThanOrEqual(0.045);
    expect(CUE_INFO.bodyHit.gap!).toBeGreaterThan(TICK_DT);
    const gate = new RepeatGate();
    const cue = makeCue("bodyHit", 5, 5, { weapon: "m134" });
    let admitted = 0;
    for (let tick = 0; tick < 64; tick++) {
      if (gate.pass(cue, 1 + tick * TICK_DT)) admitted++;
    }
    expect(admitted).toBeLessThanOrEqual(23);
    expect(admitted).toBeGreaterThanOrEqual(15);
  });
});

describe("5. Pooled HRTF PannerNodes per AudioContext", () => {
  test("reuses HRTF PannerNodes across 50 sequential footsteps, resets position/orientation, and falls back without createPanner", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      const panners = () => world.nodes.filter((n) => n.kind === "panner");

      for (let i = 0; i < 50; i++) {
        const angle = (i * Math.PI) / 4;
        const p = { ...emptyPlacement(), gain: 0.6, cutoff: 12000, dirX: Math.cos(angle), dirY: Math.sin(angle) };
        const v = core.channel("step", p, { reverb: 0.08, dur: 0.25, around: true });
        expect(v).not.toBeNull();
        core.burst(v!.input, v!.t, { freq: 900, decay: 0.05, gain: 0.2 });
        world.advance(0.35);
      }
      // Pool bounds total PannerNode allocations tightly instead of allocating 50+ HRIR convolvers.
      expect(panners().length).toBeLessThanOrEqual(4);
      // Every returned panner is disconnected with no lingering outputs.
      for (const pan of panners()) expect(pan.outputs.size).toBe(0);
    });

    // Safe fallback when a minimal fake context has no createPanner method.
    const { core, ctx } = fakeCore();
    (ctx as unknown as { createPanner?: unknown }).createPanner = undefined;
    const p = { ...emptyPlacement(), gain: 0.6, cutoff: 12000, pan: 0.4, dirX: 1, dirY: 0 };
    const v = core.channel("step", p, { reverb: 0.08, dur: 0.25, around: true });
    expect(v).not.toBeNull();
    const lp = (v!.input as unknown as FakeNode).to[0] as FakeNode;
    const pan = lp.to[0] as FakeNode;
    expect(pan.kind).toBe("stereoPanner");
  });
});

describe("6. Idle continuous DSP shutdown & one-shot cleanup (defect F10)", () => {
  test("WeatherSound stops and disconnects continuous rain beds once faded to 0, and restarts smoothly when rain returns", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      const idle = world.census();
      const weather = new WeatherSound(core);

      const rain = { ...emptyWeatherMix(), hiss: 0.8, patter: 0.6, cutoff: 16000 };
      const clear = emptyWeatherMix();

      weather.update(rain, world.currentTime);
      expect(weather.active).toBe(true);
      expect(world.census().endless).toBeGreaterThan(0);

      // Rain clears: fade out, then beds shut down and disconnect completely.
      for (let i = 0; i < 20; i++) {
        world.advance(0.25);
        weather.update(clear, world.currentTime);
      }
      expect(weather.active).toBe(false);
      expect(world.census().endless).toBe(0);
      expect(world.census().live).toBe(idle.live);

      // Rain returns: beds restart smoothly.
      weather.update(rain, world.currentTime);
      expect(weather.active).toBe(true);
      expect(world.census().endless).toBeGreaterThan(0);
      weather.stop();
    });
  });

  test("Ambience skips idle daytime crickets/hum beds, shuts down wind when 0, and restarts smoothly", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      const idle = world.census();
      const amb = new Ambience(core);
      amb.start(world.currentTime);

      // Clear daytime, no lamp: only wind (5 sources) runs; crickets (6) and hum (3) are not built.
      amb.update({ wind: 0.8, birds: 0, crickets: 0, hum: 0 }, world.currentTime);
      expect(world.census().endless).toBe(5);

      // Wind drops to 0: shuts down after fade cleanly.
      for (let i = 0; i < 16; i++) {
        world.advance(0.2);
        amb.update({ wind: 0, birds: 0, crickets: 0, hum: 0 }, world.currentTime);
      }
      expect(world.census().endless).toBe(0);
      expect(world.census().live).toBe(idle.live);

      // Night with a nearby lamp: crickets + hum start cleanly.
      amb.update({ wind: 0, birds: 0, crickets: 1, hum: 1 }, world.currentTime);
      expect(world.census().endless).toBe(9);
      amb.stop();
    });
  });

  test("one-shot drip(), thunder(), and bird() nodes disconnect cleanly on ended", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      const idle = world.census().live;
      const weather = new WeatherSound(core);
      const amb = new Ambience(core);
      amb.start(world.currentTime);

      // Trigger thunder, drip (without rain beds), and bird.
      weather.thunder(world.currentTime + 0.02, 400, 0.9, 0.3);
      weather.update({ ...emptyWeatherMix(), drips: 10 }, world.currentTime);
      world.advance(3);
      amb.update({ wind: 0, birds: 1, crickets: 0, hum: 0 }, world.currentTime);
      expect(world.census().live).toBeGreaterThan(idle);

      // Advance past all one-shot tails so ended listeners fire and disconnect ad-hoc nodes.
      world.advance(20);
      expect(world.census().live).toBe(idle);
      expect(world.census().endless).toBe(0);
    });
  });
});

describe("7. interrupted unlock (G7), tinnitus sfx volume (G8), and SoundGuard cut() cleanup", () => {
  test("AudioCore.unlock() and UiBus.resume() resume from 'interrupted' state", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const [world, face] = [FakeAudioContext.made[0]!, FakeAudioContext.made[1]!];
      (world as { state: string }).state = "interrupted";
      (face as { state: string }).state = "interrupted";
      const prevWorld = world.resumes;
      const prevFace = face.resumes;

      core.unlock();
      await world.settled();
      await face.settled();

      expect(world.resumes).toBe(prevWorld + 1);
      expect(face.resumes).toBe(prevFace + 1);
      expect([world.state, face.state]).toEqual(["running", "running"]);
    });
  });

  test("flashbang tinnitus Ringing scales with Effects (sfx) volume while staying unmuffled", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      core.setVolumes({ master: 1, sfx: 0.25, ambience: 1 });
      const world = FakeAudioContext.made[0]!;
      const ringing = new Ringing(core);
      ringing.start(1, world.currentTime);

      const osc = world.nodes.find((n) => n.kind === "oscillator" && n.startedAt !== undefined)!;
      const ringGain = [...osc.outputs][0]!;
      const sfxBusNode = [...ringGain.outputs][0]!;
      // Routed through an Effects-scaled post node into core.post (after muffleLp), never bypassing sfx volume.
      expect(sfxBusNode).not.toBe(core.post);
      expect((sfxBusNode as unknown as { gain: { value: number } }).gain.value).toBeCloseTo(0.25, 6);
      expect(reaches(sfxBusNode, core.post)).toBe(true);
      expect(reaches(ringGain, core.sfx)).toBe(false);

      // Muting Effects silences tinnitus too.
      core.setVolumes({ master: 1, sfx: 0, ambience: 1 });
      expect((sfxBusNode as unknown as { gain: { value: number } }).gain.value).toBe(0);
      ringing.stop(world.currentTime);
    });
  });

  test("AudioCore.cut() cancels pending post-heal probe so whisper never leaks and strikes are not misattributed to the next match", async () => {
    await withFakeAudio(() => {
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      const heard: FaultWord[] = [];
      core.onFault = (w) => heard.push(w);

      // Trigger a fault and heal -> guard creates whisper ConstantSource + 7 probe Analysers.
      const oldMixNodes = [core.ambience, core.sfx, core.reverbIn, core.post] as unknown as FakeNode[];
      tapsOf(core).post.signal = Number.NaN;
      world.advance(STEP);
      expect(core.watch()).toBe(true);
      const whisper = world.nodes.find((n) => n.kind === "constantSource")!;
      expect(whisper).toBeDefined();
      expect(whisper.stopAt).toBeUndefined();
      expect(world.census().endless).toBe(1);

      // Match ends before the next guard reading!
      core.cut();
      expect(whisper.stopAt).toBeDefined();
      expect(whisper.outputs.size).toBe(0);
      expect(world.census().endless).toBe(0);
      for (const n of oldMixNodes) expect([...n.outputs].filter((o) => o.kind === "analyser")).toHaveLength(0);
      expect(MIX_POINTS.length).toBe(7);

      // Next match advances past STEP: no stale fault from the previous match is reported or struck.
      world.advance(STEP);
      expect(core.watch()).toBe(false);
      expect(heard).toHaveLength(0);
      expect(core.guarded.silenced).toEqual([]);
    });
  });
});
