/**
 * The interface's sound over a held world (audio/ui-bus.ts, audio/engine.ts, audio/previews.ts; shell.md SH.4: "while
 * paused the world's sound is held but an interface bus stays live"): the engine has two contexts — the world's,
 * suspended with the game, and the interface's, which runs on —; a menu's tick and a volume's preview are made in the
 * interface's and are heard under a pause; nothing of the world is made into it, and nothing of the interface into
 * the world's; a preview goes through the node that stands for its bus, at that bus's level; a hidden tab rests both.
 *
 * Over the fake context that keeps the graph (tests/fake-audio.ts).
 */
import { describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { levelsOf, PREVIEW_GAP, PREVIEW_RECIPES, Previews } from "../src/audio/previews";
import { PREVIEW_BUSES, type PreviewBus } from "../src/audio/ui-bus";
import { SETTINGS, settingsOf } from "../src/client/config";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { UiSounds } from "../src/ui/kit/sounds";
import { playThemeMusic, stopThemeMusic } from "../src/ui/kit/theme";
import { FakeAudioContext, withFakeAudio, type FakeNode } from "./fake-audio";
import { headlessGame } from "./game-fixtures";

const YARD = { map: mapById("test-yard"), bots: [1, 2] as const, settings: { botsAi: true, weather: "storm" as const, weatherIntensity: 1 } };

/** The engine, unlocked: the world's context and the interface's. */
function engine(): { core: AudioCore; world: FakeAudioContext; face: FakeAudioContext } {
  const core = new AudioCore();
  core.unlock();
  return { core, world: FakeAudioContext.made[0]!, face: FakeAudioContext.made[1]! };
}

const gainOf = (node: unknown): number => (node as { gain: { value: number } }).gain.value;
/** The nodes `node` feeds, as the fake keeps them. */
const outputs = (node: unknown): FakeNode[] => [...(node as FakeNode).outputs];
/** The sources (oscillators, buffer sources) started in a context so far. */
const started = (ctx: FakeAudioContext): FakeNode[] => ctx.nodes.filter((n) => n.startedAt !== undefined);
/** Was `node` made in `ctx`? */
const madeIn = (node: unknown, ctx: FakeAudioContext): boolean => ctx.nodes.includes(node as FakeNode);
/** Does `from` reach `to` along the graph? */
function reaches(from: FakeNode, to: unknown, seen = new Set<FakeNode>()): boolean {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return [...from.outputs].some((n) => reaches(n, to, seen));
}

/** A second of a firefight in a storm through the engine. */
function fight(game: Game, ctx: FakeAudioContext, seconds = 1): void {
  (DEBUG_EXT.audio!.unlock as () => string)();
  game.forced = { buttons: BUTTON.Fire };
  for (let i = 0; i < seconds * 30; i++) {
    ctx.advance(1 / 30);
    game.advance(1 / 30, false);
  }
}

describe("the interface's sound has a context of its own", () => {
  test("unlocked, the engine has two contexts: the world's, and the interface's — a short chain to its own output", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      expect(FakeAudioContext.made).toHaveLength(2);
      expect([core.uiSeparate, core.uiReady, core.ready]).toEqual([true, true, true]);
      expect([madeIn(core.ui, face), madeIn(core.ui, world)]).toEqual([true, false]);
      expect([madeIn(core.sfx, world), madeIn(core.sfx, face)]).toEqual([true, false]);
      // The interface's bus and the three previews' feed one master, a limiter, the output — and nothing else is there
      // but the guard's two taps, which listen to that chain's ends and give nothing out (audio/guard.ts).
      expect(face.nodes.map((n) => n.kind).sort()).toEqual(["Analyser", "Analyser", "DynamicsCompressor", "Gain", "Gain", "Gain", "Gain", "Gain"]);
      expect(face.nodes.filter((n) => n.kind === "Analyser").every((n) => n.outputs.size === 0)).toBe(true);
      const master = outputs(core.ui)[0]!;
      for (const bus of PREVIEW_BUSES) expect(outputs(core.preview(bus))).toEqual([master]);
      expect(reaches(core.ui as unknown as FakeNode, face.destination)).toBe(true);
      // A second unlock (every gesture asks) makes no more.
      core.unlock();
      expect(FakeAudioContext.made).toHaveLength(2);
    });
  });

  test("the world held, the interface live: a menu's tick is heard under a pause, and the world's context stays still", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      const { game } = headlessGame({ ...YARD, audio: core });
      fight(game, world);
      const sounding = world.census().sounding;
      expect(sounding).toBeGreaterThan(10);
      // The pause: the world's clock stops; the interface's runs on.
      core.hold(true);
      await world.settled();
      await face.settled();
      expect([world.state, face.state]).toEqual(["suspended", "running"]);
      expect([core.ready, core.uiReady]).toEqual([false, true]);
      const before = { world: world.nodes.length, face: started(face).length };
      const sounds = new UiSounds(() => core, () => 0);
      expect(sounds.play("confirm")).toBe(true);
      // Made in the interface's context, on its clock, through its bus to its output.
      const made = started(face).slice(before.face);
      expect(made.length).toBeGreaterThan(2);
      for (const source of made) {
        expect(reaches(source, core.ui)).toBe(true);
        expect(reaches(source, face.destination)).toBe(true);
        expect(source.startedAt).toBeGreaterThanOrEqual(face.currentTime);
      }
      // Nothing of it in the world's context — and nothing of the world's let through: it is as the pause left it.
      expect(world.nodes.length).toBe(before.world);
      expect(world.census().sounding).toBe(sounding);
      expect(world.suspends).toBe(1);
      // A click in the pause menu is a gesture: the world stays held.
      core.unlock();
      await world.settled();
      expect([world.state, face.state]).toEqual(["suspended", "running"]);
      // Back in the match: the world goes on from where it stopped; the interface never stopped.
      core.hold(false);
      await world.settled();
      expect([world.state, core.ready, face.suspends]).toEqual(["running", true, 0]);
      game.dispose();
    });
  });

  test("nothing of the world leaks into the interface's context: a match makes its every node in its own", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      const idle = face.nodes.length;
      const { game } = headlessGame({ ...YARD, audio: core });
      fight(game, world, 2);
      expect(world.census().sounding).toBeGreaterThan(10);
      expect(face.nodes.length).toBe(idle);
      core.hold(true);
      for (let i = 0; i < 30; i++) game.advance(1 / 30, false);
      expect(face.nodes.length).toBe(idle);
      game.dispose();
      expect(face.nodes.length).toBe(idle);
    });
  });

  test("the main menu's theme is made in the interface's context and loops on its bus until the menu leaves — the world's nodes cannot be connected to it", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      const fetched: string[] = [];
      let status = 503;
      const realFetch = globalThis.fetch;
      const realWarn = console.warn;
      globalThis.fetch = (async (url: string | URL | Request) => {
        fetched.push(String(url));
        return new Response(new Uint8Array(16), { status });
      }) as typeof fetch;
      // (The load that fails says so in the console: not this test's to print.)
      console.warn = () => {};
      try {
        const themes = (): FakeNode[] => started(face).filter((n) => n.kind === "BufferSource");
        const quiet = face.census();
        const idle = world.nodes.length;
        // A load that fails plays nothing, and the next menu tries again.
        await playThemeMusic(core);
        expect(themes()).toHaveLength(0);
        status = 200;
        await playThemeMusic(core);
        expect(fetched).toHaveLength(2);
        expect(themes()).toHaveLength(1);
        const source = themes()[0]!;
        expect([(source as unknown as AudioBufferSourceNode).loop, reaches(source, core.ui), reaches(source, face.destination)]).toEqual([true, true, true]);
        expect(source.startedAt).toBeGreaterThanOrEqual(face.currentTime);
        expect(face.census().endless).toBe(1);
        // Nothing of it in the world's context.
        expect(world.nodes.length).toBe(idle);
        // Asked again (every frame of the menu may): the one already playing goes on.
        await playThemeMusic(core);
        expect(themes()).toHaveLength(1);
        // The menu leaves: it stops, and nothing of it is left on the bus.
        stopThemeMusic();
        expect(source.stopAt).toBeDefined();
        expect(face.census()).toMatchObject({ live: quiet.live, endless: 0 });
        // A menu that comes back after a match plays it again cleanly (the fallback decoded PCM buffer was released on stop).
        await playThemeMusic(core);
        expect(themes()).toHaveLength(2);
        expect(fetched).toHaveLength(3);
      } finally {
        stopThemeMusic();
        globalThis.fetch = realFetch;
        console.warn = realWarn;
      }
    });
  });

  test("a hidden tab rests the interface's context too; shown again it runs, the world only if the game does", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      core.hold(true, true);
      await world.settled();
      await face.settled();
      expect([world.state, face.state, core.uiReady]).toEqual(["suspended", "suspended", false]);
      // A gesture cannot start it while the page is out of sight.
      core.unlock();
      await face.settled();
      expect(face.state).toBe("suspended");
      // Shown again, still paused: the interface runs, the world waits for the game.
      core.hold(true, false);
      await world.settled();
      await face.settled();
      expect([world.state, face.state, core.uiReady]).toEqual(["suspended", "running", true]);
      // Told every frame, it is asked only as something changes.
      for (let i = 0; i < 5; i++) core.hold(true, false);
      expect([face.suspends, face.resumes]).toEqual([1, 1]);
    });
  });

  test("the browser suspended the interface's context (no gesture yet): the next gesture starts it", async () => {
    await withFakeAudio(async () => {
      const { core, face } = engine();
      await face.suspend();
      expect(core.uiReady).toBe(false);
      expect(new UiSounds(() => core).play("confirm")).toBe(false);
      core.unlock();
      await face.settled();
      expect([face.state, core.uiReady]).toEqual(["running", true]);
    });
  });

  test("a browser that gives no second context: the interface shares the world's, and is held with it", async () => {
    await withFakeAudio(async () => {
      const g = globalThis as { AudioContext?: unknown };
      let made = 0;
      g.AudioContext = class extends FakeAudioContext {
        constructor() {
          if (made++ > 0) throw new Error("too many contexts");
          super();
        }
      };
      const core = new AudioCore();
      core.unlock();
      const world = FakeAudioContext.made[0]!;
      expect(FakeAudioContext.made).toHaveLength(1);
      expect([core.uiSeparate, core.uiReady]).toEqual([false, true]);
      expect(madeIn(core.ui, world)).toBe(true);
      expect(new UiSounds(() => core).play("confirm")).toBe(true);
      core.hold(true);
      await world.settled();
      expect([core.ready, core.uiReady]).toEqual([false, false]);
      expect(new UiSounds(() => core).play("confirm")).toBe(false);
    });
  });

  test("closed (an engine that was one match's own), both contexts are released", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      core.close();
      await world.settled();
      await face.settled();
      expect([world.state, face.state, core.uiReady]).toEqual(["closed", "closed", false]);
    });
  });

  test("rendered offline (one context given), the interface's chain is in it, under the same master", async () => {
    await withFakeAudio(async () => {
      const ctx = new FakeAudioContext();
      const core = new AudioCore();
      core.useContext(ctx as unknown as BaseAudioContext);
      expect(FakeAudioContext.made).toHaveLength(1);
      expect([core.uiSeparate, core.ready, core.uiReady]).toEqual([false, true, true]);
      expect(madeIn(core.ui, ctx)).toBe(true);
      expect(new UiSounds(() => core).play("start")).toBe(true);
      expect(started(ctx).every((n) => reaches(n, ctx.destination))).toBe(true);
    });
  });
});

describe("the levels", () => {
  test("the interface has its own level; the master is over everything, on both contexts", async () => {
    await withFakeAudio(async () => {
      const { core } = engine();
      const master = outputs(core.ui)[0]!;
      core.setVolumes({ master: 0.5, sfx: 0.4, ambience: 0.25, ui: 0.6 });
      expect(gainOf(core.ui)).toBe(0.6);
      expect(gainOf(master)).toBeCloseTo(0.5 * 0.8, 6);
      expect([gainOf(core.sfx), gainOf(core.ambience)]).toEqual([0.4, 0.25]);
      // The previews stand at their buses' levels.
      expect([gainOf(core.preview("sfx")), gainOf(core.preview("ambience")), gainOf(core.preview("master")), gainOf(core.preview("ui"))]).toEqual([0.4, 0.25, 1, 0.6]);
      // A caller that knows no interface level leaves it as it was; nothing goes out of range.
      core.setVolumes({ master: 2, sfx: -1, ambience: 0.25 });
      expect([gainOf(core.ui), gainOf(core.sfx)]).toEqual([0.6, 0]);
      expect(gainOf(master)).toBeCloseTo(0.8, 6);
    });
  });

  test("a match's settings set them, the interface's among them", async () => {
    await withFakeAudio(async () => {
      const { core, world } = engine();
      const { game } = headlessGame({ ...YARD, audio: core, settings: { ...YARD.settings, volumeMaster: 0.5, volumeUi: 0.3, volumeSfx: 0.7 } });
      fight(game, world, 0.2);
      expect([gainOf(core.ui), gainOf(core.preview("sfx"))]).toEqual([0.3, 0.7]);
      game.settings.volumeUi = 0.9;
      game.advance(1 / 30, false);
      expect(gainOf(core.ui)).toBe(0.9);
      game.dispose();
    });
  });
});

describe("a level's preview", () => {
  test("every audio level of the registry names its bus, and every bus has its sound", () => {
    const audio = settingsOf("audio");
    expect(audio.map((d) => [d.id, d.preview])).toEqual([
      ["audio.master", "master"],
      ["audio.effects", "sfx"],
      ["audio.ambience", "ambience"],
      ["audio.interface", "ui"],
    ]);
    expect(SETTINGS.all.filter((d) => d.preview !== undefined).map((d) => d.tab)).toEqual(["audio", "audio", "audio", "audio"]);
    expect(Object.keys(PREVIEW_RECIPES).sort()).toEqual([...PREVIEW_BUSES].sort());
  });

  test("it is made on the node that stands for its bus — and on no other —, in the interface's context", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      const previews = new Previews(() => core);
      const worldNodes = world.nodes.length;
      for (const bus of PREVIEW_BUSES) {
        face.advance(1);
        const before = started(face).length;
        expect(previews.play(bus)).toBe(true);
        const made = started(face).slice(before);
        expect(made.length).toBeGreaterThan(1);
        for (const source of made) {
          expect(reaches(source, core.preview(bus))).toBe(true);
          for (const other of PREVIEW_BUSES) if (core.preview(other) !== core.preview(bus)) expect(reaches(source, core.preview(other))).toBe(false);
          expect(reaches(source, face.destination)).toBe(true);
          // Every source is asked to stop: nothing of a preview plays for ever.
          expect(source.stopAt).toBeGreaterThan(source.startedAt!);
        }
      }
      expect(face.census().endless).toBe(0);
      expect(world.nodes.length).toBe(worldNodes);
    });
  });

  test("heard while the world is held: the Audio tab over a paused match", async () => {
    await withFakeAudio(async () => {
      const { core, world, face } = engine();
      core.hold(true);
      await world.settled();
      const previews = new Previews(() => core);
      const before = started(face).length;
      expect(previews.play("sfx")).toBe(true);
      expect(started(face).length).toBeGreaterThan(before);
      expect(world.state).toBe("suspended");
    });
  });

  test("it is heard at the level just set: the levels are handed to the engine with it, and the interface's take them at once", async () => {
    await withFakeAudio(async () => {
      const { core, face } = engine();
      const previews = new Previews(() => core);
      const settings = { volumeMaster: 0.8, volumeSfx: 1, volumeAmbience: 0.7, volumeUi: 1 };
      expect(levelsOf(settings)).toEqual({ master: 0.8, sfx: 1, ambience: 0.7, ui: 1 });
      // The slider moved (the world's settings have it; its audio would only read them on its next frame).
      settings.volumeSfx = 0.25;
      settings.volumeMaster = 0.5;
      expect(previews.play("sfx", levelsOf(settings))).toBe(true);
      const master = outputs(core.ui)[0]!;
      expect([gainOf(core.preview("sfx")), gainOf(core.sfx)]).toEqual([0.25, 0.25]);
      expect(gainOf(master)).toBeCloseTo(0.5 * 0.8, 6);
      // Muted, it is silent — at once, not on its way there.
      face.advance(1);
      settings.volumeSfx = 0;
      previews.play("sfx", levelsOf(settings));
      expect(gainOf(core.preview("sfx"))).toBe(0);
    });
  });

  test("the interface's levels are what was set from its first sound on: nothing starts at full", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.setVolumes({ master: 0.5, sfx: 0.3, ambience: 0.2, ui: 0 });
      core.unlock();
      const master = outputs(core.ui)[0]!;
      expect([gainOf(core.ui), gainOf(core.preview("sfx")), gainOf(core.preview("ambience"))]).toEqual([0, 0.3, 0.2]);
      expect(gainOf(master)).toBeCloseTo(0.5 * 0.8, 6);
    });
  });

  test("a context made while the page is out of sight rests like the rest", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.hold(true, true);
      core.unlock();
      const [world, face] = [FakeAudioContext.made[0]!, FakeAudioContext.made[1]!];
      await world.settled();
      await face.settled();
      expect([world.state, face.state, core.uiReady]).toEqual(["suspended", "suspended", false]);
      core.hold(false, false);
      await world.settled();
      await face.settled();
      expect([world.state, face.state, core.uiReady]).toEqual(["running", "running", true]);
    });
  });

  test("a slider dragged asks at every step: previews are thinned, never stacked — and the last step is heard", async () => {
    await withFakeAudio(async () => {
      const { core, face } = engine();
      const previews = new Previews(() => core);
      /** When each preview made so far starts: the first of its sources. */
      const plays: number[] = [];
      const play = (level: number): boolean => {
        const before = started(face).length;
        const played = previews.play("sfx", { master: 1, sfx: level, ambience: 1, ui: 1 });
        const made = started(face).slice(before);
        if (made.length > 0) plays.push(Math.min(...made.map((n) => n.startedAt!)));
        expect(played).toBe(made.length > 0);
        return played;
      };
      const t0 = core.uiStart;
      // The first step is heard at once; the next, too soon after it, waits for the gap's end; the rest are that one.
      expect([play(0.9), play(0.8), play(0.7)]).toEqual([true, true, false]);
      face.advance(PREVIEW_GAP / 2);
      expect(play(0.4)).toBe(false);
      expect(plays).toHaveLength(2);
      expect(plays[0]).toBeCloseTo(t0, 6);
      expect(plays[1]).toBeCloseTo(t0 + PREVIEW_GAP, 6);
      // The one that waits is heard at the level set last: the hand stopped there.
      expect(gainOf(core.preview("sfx"))).toBe(0.4);
      // A drag that goes on: one every gap, however many steps there were.
      for (let i = 0; i < 60; i++) {
        face.advance(PREVIEW_GAP / 6);
        play(0.4 + i / 100);
      }
      const gaps = plays.slice(1).map((t, i) => t - plays[i]!);
      expect(Math.min(...gaps)).toBeGreaterThan(PREVIEW_GAP - 1e-6);
      expect(plays.length).toBeGreaterThan(9);
      expect(plays.length).toBeLessThan(13);
      // Long after the last: at once again.
      face.advance(1);
      const now = core.uiStart;
      expect(play(1)).toBe(true);
      expect(plays[plays.length - 1]).toBeCloseTo(now, 6);
    });
  });

  test("nothing plays without an engine, or before the audio is unlocked", async () => {
    await withFakeAudio(async () => {
      expect(new Previews(() => null).play("master")).toBe(false);
      const locked = new AudioCore();
      expect(new Previews(() => locked).play("master")).toBe(false);
      expect(FakeAudioContext.made).toHaveLength(0);
    });
  });

  test("each is short and under a firefight's level", () => {
    for (const bus of PREVIEW_BUSES as readonly PreviewBus[]) {
      const calls: { t: number; gain: number; end: number }[] = [];
      const core = {
        tone: (_out: unknown, t: number, o: { gain: number; decay: number; attack?: number }) => calls.push({ t, gain: o.gain, end: t + (o.attack ?? 0.004) + o.decay }),
        burst: (_out: unknown, t: number, o: { gain: number; decay: number; attack?: number }) => calls.push({ t, gain: o.gain, end: t + (o.attack ?? 0.002) + o.decay }),
        click: (_out: unknown, t: number, _freq: number, gain: number, decay = 0.012) => calls.push({ t, gain, end: t + decay }),
      };
      PREVIEW_RECIPES[bus](core as never, {} as AudioNode, 10);
      expect(calls.length).toBeGreaterThan(1);
      for (const c of calls) {
        expect(c.t).toBeGreaterThanOrEqual(10);
        expect(c.end).toBeLessThan(10.7);
        expect(c.gain).toBeGreaterThan(0);
        expect(c.gain).toBeLessThan(0.5);
      }
    }
  });
});
