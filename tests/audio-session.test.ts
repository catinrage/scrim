/**
 * The audio engine outlives a match (audio/engine.ts `cut`, audio/director.ts
 * `dispose`; docs/plan/milestones/shell.md SH.3): what a match sounded
 * through — its voices, its loops, its tails, what it had scheduled ahead —
 * is cut from the output as it ends, and the engine, its context and the
 * UI's bus go on to the next match. A game on its own still makes its own
 * engine and closes it.
 *
 * Over a fake context that keeps the graph (tests/fake-audio.ts): `live` is
 * what feeds the destination, `endless` the sources nobody asked to stop.
 */
import { describe, expect, test } from "bun:test";
import { AudioCore } from "../src/audio/engine";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import { mapById } from "../src/maps";
import { BUTTON } from "../src/sim/command";
import { UiSounds } from "../src/ui/kit/sounds";
import { FakeAudioContext, withFakeAudio } from "./fake-audio";
import { headlessGame } from "./game-fixtures";

const YARD = { map: mapById("dust-yard"), bots: [1, 2] as const, settings: { botsAi: true, weather: "storm" as const, weatherIntensity: 1 } };
/** A small map for the tests that make many matches. */
const SMALL = { ...YARD, map: mapById("test-yard") };

/** The match's audio, running: a few seconds of a fight in a storm — voices, the ambience, the rain, thunder on its way. */
function play(game: Game, ctx: () => FakeAudioContext, seconds = 3): void {
  (DEBUG_EXT.audio!.unlock as () => string)();
  game.forced = { buttons: BUTTON.Fire };
  for (let i = 0; i < seconds * 30; i++) {
    ctx().advance(1 / 30);
    game.advance(1 / 30, false);
  }
}

describe("the audio engine and the matches that sound through it", () => {
  test("a match's end cuts everything it sounded: nothing of it feeds the output, nothing plays for ever, the context runs on", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const ctx = FakeAudioContext.made[0]!;
      const idle = ctx.census();
      // The engine alone: its master chain, the UI's bus and an empty mix.
      expect(idle.live).toBeGreaterThan(8);
      expect(idle.endless).toBe(0);

      const { game } = headlessGame({ ...YARD, audio: core });
      play(game, () => ctx);
      const stats = (DEBUG_EXT.audio!.stats as () => { state: string; ambience: boolean; voices: number; cues: number })();
      expect(stats).toMatchObject({ state: "running", ambience: true });
      expect(stats.cues).toBeGreaterThan(5);
      const playing = ctx.census();
      expect(playing.live).toBeGreaterThan(idle.live + 30);
      // The beds loop until they are stopped: the ambience's wind, the rain.
      expect(playing.endless).toBeGreaterThan(5);

      game.dispose();
      const after = ctx.census();
      expect(after.live).toBe(idle.live);
      expect(after.endless).toBe(0);
      expect(core.budget.active(ctx.currentTime)).toBe(0);
      // The engine goes on: its two contexts for the page — the world's and the interface's — never closed, still running.
      await ctx.settled();
      expect([FakeAudioContext.made.length, ctx.state, core.ready, core.uiReady]).toEqual([2, "running", true, true]);
    });
  });

  test("the next match sounds through the same engine, at the volumes set; twenty matches leave the graph as one does", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const ctx = FakeAudioContext.made[0]!;
      const idle = ctx.census().live;
      const lives: number[] = [];
      for (let i = 0; i < 20; i++) {
        const { game } = headlessGame({ ...SMALL, audio: core, settings: { ...SMALL.settings, volumeSfx: 0.4, volumeAmbience: 0.25 } });
        play(game, () => ctx, 0.3);
        expect((core.sfx as unknown as { gain: { value: number } }).gain.value).toBe(0.4);
        expect((core.ambience as unknown as { gain: { value: number } }).gain.value).toBe(0.25);
        expect((DEBUG_EXT.audio!.stats as () => { ambience: boolean }).call(null).ambience).toBe(true);
        game.dispose();
        // The fresh mix keeps the volumes (the next match's first frame sets its own).
        expect((core.sfx as unknown as { gain: { value: number } }).gain.value).toBe(0.4);
        lives.push(ctx.census().live);
      }
      expect(lives).toEqual(lives.map(() => idle));
      expect(ctx.census().endless).toBe(0);
      // (The world's context and the interface's: no match makes another.)
      expect(FakeAudioContext.made).toHaveLength(2);
    });
    // (Twenty games are made: its own time, whatever a plain `bun test` allows a test on a busy machine.)
  }, 60_000);

  test("a deafened match leaves no muffle or ringing behind: the next one starts with its ears open", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const ctx = FakeAudioContext.made[0]!;
      const { game } = headlessGame({ ...YARD, audio: core });
      play(game, () => ctx, 1);
      core.setMuffle(1);
      core.setHush(1);
      expect(core.muffled).toBe(1);
      game.dispose();
      expect(core.muffled).toBe(0);
      // (A change of 0 → 0 would be skipped as "no change" if the old value had been kept.)
      core.setMuffle(0.5);
      expect(core.muffled).toBe(0.5);
    });
  });

  test("the UI's sounds are the engine's: heard while a match is cut and the next is made, and after", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const ctx = FakeAudioContext.made[0]!;
      // The interface's own context (audio/ui-bus.ts): what the menus play is made there.
      const face = FakeAudioContext.made[1]!;
      const sounds = new UiSounds(() => core, () => ctx.currentTime * 1000);
      const feeds = (): number => face.census().live;
      const { game } = headlessGame({ ...YARD, audio: core });
      play(game, () => ctx, 1);
      game.dispose();
      const quiet = feeds();
      const world = ctx.census().live;
      // No match at all: the start's signal still reaches the output.
      expect(sounds.play("start")).toBe(true);
      expect(feeds()).toBeGreaterThan(quiet + 5);
      const next = headlessGame({ ...YARD, audio: core });
      next.game.dispose();
      // The cut took the match's mix, not the UI's bus: what the menu played is still on its way out.
      expect(feeds()).toBeGreaterThan(quiet + 5);
      // And nothing of it was made in the world's context.
      expect(ctx.census().live).toBe(world);
    });
  });

  test("fade turns the match's sound down ahead of the cut, not the engine's volume", async () => {
    await withFakeAudio(async () => {
      const core = new AudioCore();
      core.unlock();
      const parts = core as unknown as { mixOut: { gain: { value: number } }; master: { gain: { value: number } } };
      const master = parts.master.gain.value;
      const mix = parts.mixOut;
      expect(mix.gain.value).toBe(1);
      core.fade(0.3);
      expect(mix.gain.value).toBe(0);
      expect(parts.master.gain.value).toBe(master);
      core.cut();
      // A fresh mix, at full; the master as it was.
      expect(parts.mixOut).not.toBe(mix);
      expect([parts.mixOut.gain.value, parts.master.gain.value]).toEqual([1, master]);
    });
  });

  test("a game on its own makes its own engine and closes it at its end", async () => {
    await withFakeAudio(async () => {
      const { game } = headlessGame(YARD);
      (DEBUG_EXT.audio!.unlock as () => string)();
      const [ctx, face] = [FakeAudioContext.made[0]!, FakeAudioContext.made[1]!];
      for (let i = 0; i < 10; i++) game.advance(1 / 30, false);
      expect([ctx.state, face.state]).toEqual(["running", "running"]);
      game.dispose();
      await ctx.settled();
      await face.settled();
      expect([ctx.state, face.state]).toEqual(["closed", "closed"]);
      expect(ctx.census().endless).toBe(0);
    });
  });
});
