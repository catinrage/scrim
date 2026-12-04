/**
 * Regression tests for recoverable WebGL context loss (`webglcontextlost` / `webglcontextrestored`):
 *  - Calls `event.preventDefault()` on `webglcontextlost` so the browser schedules restoration
 *  - Pauses rendering cleanly with a transient "Restoring graphics…" notice instead of halting permanently
 *  - Keeps the active match / Session alive while lost (input paused, never disposed)
 *  - Rebuilds all GL state (`Renderer.restore()` + `LevelTextures.restore()` + shaders) on `webglcontextrestored`
 *  - Clears the notice and restores input once the first rebuilt whole frame renders (including repeat cycles)
 *  - Falls back cleanly to `session.haltOn(...)` if restoration times out or fails
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createPost } from "../src/client/post";
import { skyAt, TIME_PRESETS } from "../src/client/sky";
import { attachContextRecovery, RESTORING_MESSAGE, type ContextCanvasLike, type ContextLostEventLike, type ContextNoticePort } from "../src/client/session/context-recovery";
import { ContextLostError } from "../src/render/gl-errors";
import type { FrameView } from "../src/render/frame";
import { LevelTextures } from "../src/render/level-textures";
import { Renderer } from "../src/render/renderer";
import { fakeGl, pumpToIdle, withWindow } from "./fake-gl";
import { endSessions, headlessSession } from "./session-fixtures";

afterEach(() => endSessions());

/** Minimal fake canvas emitting `webglcontextlost` / `webglcontextrestored` events. */
function makeFakeCanvas(gl: WebGL2RenderingContext) {
  const listeners = new Map<string, Set<(e: ContextLostEventLike) => void>>();
  const canvas: ContextCanvasLike & {
    getContext(): WebGL2RenderingContext;
    clientWidth: number;
    clientHeight: number;
    width: number;
    height: number;
    dispatch(type: "webglcontextlost" | "webglcontextrestored"): { prevented: boolean };
  } = {
    clientWidth: 1280,
    clientHeight: 720,
    width: 0,
    height: 0,
    getContext: () => gl,
    addEventListener(type, fn) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type) {
      let prevented = false;
      const ev: ContextLostEventLike = {
        preventDefault() {
          prevented = true;
        },
      };
      for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
      return { prevented };
    },
  };
  return canvas;
}

/** Minimal fake Session recording context-lost transitions and fatal halts without disposing live state. */
function makeFakeSession(started = true) {
  let screen = "playing";
  let lost = false;
  const haltedWith: unknown[] = [];
  const lostHistory: boolean[] = [];
  return {
    get screen() {
      return screen;
    },
    get started() {
      return started;
    },
    get contextLost() {
      return lost;
    },
    haltedWith,
    lostHistory,
    setContextLost(v: boolean) {
      if (screen === "halted" || lost === v) return;
      lost = v;
      lostHistory.push(v);
    },
    haltOn(err: unknown) {
      screen = "halted";
      haltedWith.push(err);
    },
  };
}

/** Minimal notice spy recording visibility and displayed text. */
function makeFakeNotice() {
  let visible = false;
  let message = "";
  const shown: string[] = [];
  const notice: ContextNoticePort & { readonly visible: boolean; readonly message: string; readonly shown: string[] } = {
    get visible() {
      return visible;
    },
    get message() {
      return message;
    },
    shown,
    show(msg: string) {
      visible = true;
      message = msg;
      shown.push(msg);
    },
    hide() {
      visible = false;
    },
  };
  return notice;
}

/** Minimal FrameView accepted by `Renderer.render()`. */
function emptyView(): FrameView {
  return {
    time: 1,
    dt: 1 / 60,
    camera: { x: 4, y: 4, viewHeight: 12, height: 17 },
    sky: skyAt(TIME_PRESETS.golden),
    fog: { enabled: 1, eyeX: 4, eyeY: 4, eyeZ: 1.5, outsideDim: 0.5, desaturate: 0.6, cool: 0.4, aim: 0, focusCos: 0.26, focusDim: 0.2 },
    lights: [],
    shocks: [],
    smokes: [],
    entities: [],
    decals: [],
    clearDecals: false,
    lit: { count: 0, data: new Float32Array(0) },
    glow: { count: 0, data: new Float32Array(0) },
    post: createPost(),
  };
}

/** Tiny 8×8 TileSource for Renderer.setLevel(). */
function tinyTiles() {
  const n = 64;
  return { w: 8, h: 8, solid: new Uint8Array(n), height: new Float32Array(n), floor: new Uint8Array(n), wall: new Uint8Array(n), flags: new Uint8Array(n), variant: new Uint8Array(n) };
}

describe("WebGL context loss and restore recovery", () => {
  test("preventDefault() is called on webglcontextlost, rendering pauses cleanly, and webglcontextrestored rebuilds GL state without halting", () => {
    withWindow(() => {
      const fake = fakeGl();
      const canvas = makeFakeCanvas(fake.gl);
      const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, { eager: true });
      const level = new LevelTextures(fake.gl, tinyTiles());
      renderer.setLevel(level);
      pumpToIdle(renderer);
      renderer.render(emptyView());
      expect(renderer.frameWhole).toBe(true);
      renderer.markBooted();

      const session = makeFakeSession(true);
      const notice = makeFakeNotice();
      let pendingTimer: (() => void) | null = null;
      const recovery = attachContextRecovery({
        canvas,
        renderer,
        session,
        notice,
        timeoutMs: 10_000,
        setTimer: (fn) => {
          pendingTimer = fn;
          return 1 as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimer: () => {
          pendingTimer = null;
        },
      });

      // 1. Driver TDR loses context -> pump() may even observe it BEFORE the DOM event arrives.
      fake.lose();
      expect(() => renderer.pump()).not.toThrow();
      expect(renderer.contextLost).toBe(true);
      expect(session.contextLost).toBe(true);
      expect(session.haltedWith).toHaveLength(0);
      expect(notice.visible).toBe(true);
      expect(notice.message).toBe(RESTORING_MESSAGE);

      // Browser then fires webglcontextlost: event.preventDefault() MUST still be called!
      const lostEv = canvas.dispatch("webglcontextlost");
      expect(lostEv.prevented).toBe(true);
      expect(session.haltedWith).toHaveLength(0);

      // While lost, render(), pump(), and resize() are safe no-ops and keep the live match intact.
      const callsWhileLost = fake.calls.length;
      renderer.pump();
      renderer.render(emptyView());
      renderer.resize(true);
      expect(renderer.frameWhole).toBe(false);
      // No GPU draw calls issued while lost.
      expect(fake.calls.slice(callsWhileLost).filter((c) => c.name === "drawArrays")).toHaveLength(0);

      // 2. Driver restores context -> webglcontextrestored rebuilds GL state + level textures.
      const prevTilesTex = level.tiles;
      const prevDistTex = level.wallDist;
      fake.restore();
      canvas.dispatch("webglcontextrestored");
      expect(renderer.contextLost).toBe(false);
      expect(renderer.restoring).toBe(true);
      expect(level.tiles).not.toBe(prevTilesTex);
      expect(level.wallDist).not.toBe(prevDistTex);
      expect(notice.visible).toBe(true); // stays up until first rebuilt frame draws whole

      // Pump rebuilt shaders and draw the first restored frame -> notice hides, input resumes, game never halted!
      pumpToIdle(renderer);
      const uploadsBefore = fake.named("texSubImage2D").length;
      renderer.render(emptyView());
      expect(renderer.frameWhole).toBe(true);
      expect(renderer.restoring).toBe(false);
      expect(notice.visible).toBe(false);
      expect(session.contextLost).toBe(false);
      expect(session.haltedWith).toHaveLength(0);
      expect(pendingTimer).toBeNull();
      // Preserved CPU tiles & wallDist were re-uploaded to the new textures on the restored frame.
      expect(fake.named("texSubImage2D").length).toBeGreaterThanOrEqual(uploadsBefore + 2);

      // 3. A second consecutive context loss & restoration also succeeds cleanly.
      fake.lose();
      expect(canvas.dispatch("webglcontextlost").prevented).toBe(true);
      expect(renderer.contextLost).toBe(true);
      expect(notice.visible).toBe(true);
      fake.restore();
      canvas.dispatch("webglcontextrestored");
      pumpToIdle(renderer);
      renderer.render(emptyView());
      expect(renderer.frameWhole).toBe(true);
      expect(notice.visible).toBe(false);
      expect(session.haltedWith).toHaveLength(0);

      recovery.dispose();
    });
  });

  test("falls back cleanly to fatal screen if webglcontextrestored never arrives before timeout", () => {
    withWindow(() => {
      const fake = fakeGl();
      const canvas = makeFakeCanvas(fake.gl);
      const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, { eager: true });
      const session = makeFakeSession(true);
      const notice = makeFakeNotice();
      let fireTimeout: (() => void) | null = null;

      attachContextRecovery({
        canvas,
        renderer,
        session,
        notice,
        timeoutMs: 5000,
        setTimer: (fn) => {
          fireTimeout = fn;
          return 1 as unknown as ReturnType<typeof setTimeout>;
        },
        clearTimer: () => {
          fireTimeout = null;
        },
      });

      fake.lose();
      expect(canvas.dispatch("webglcontextlost").prevented).toBe(true);
      expect(notice.visible).toBe(true);
      expect(fireTimeout).not.toBeNull();

      // Timeout expires -> notice hides and session halts cleanly with ContextLostError.
      fireTimeout!();
      expect(notice.visible).toBe(false);
      expect(session.haltedWith).toHaveLength(1);
      expect(session.haltedWith[0]).toBeInstanceOf(ContextLostError);
    });
  });

  test("falls back cleanly to fatal screen if Renderer.restore() throws", () => {
    withWindow(() => {
      const fake = fakeGl();
      const canvas = makeFakeCanvas(fake.gl);
      const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, { eager: true });
      const session = makeFakeSession(true);
      const notice = makeFakeNotice();

      attachContextRecovery({
        canvas,
        renderer,
        session,
        notice,
        timeoutMs: 5000,
        setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
        clearTimer: () => {},
      });

      fake.lose();
      expect(canvas.dispatch("webglcontextlost").prevented).toBe(true);
      expect(notice.visible).toBe(true);

      // Restored context lacks EXT_color_buffer_float -> Renderer.restore() throws -> fallback fatal screen.
      fake.failExt.add("EXT_color_buffer_float");
      fake.restore();
      canvas.dispatch("webglcontextrestored");

      expect(notice.visible).toBe(false);
      expect(session.haltedWith).toHaveLength(1);
      expect(session.haltedWith[0]).toBeInstanceOf(Error);
    });
  });

  test("real Session pauses input without disposing the active Game across context lost/restored", () => {
    withWindow(() => {
      const hs = headlessSession({ menu: false, manual: true });
      hs.session.boot();
      expect(hs.session.screen).toBe("playing");
      expect(hs.input.enabled).toBe(true);
      const liveGame = hs.session.game;

      const fake = fakeGl();
      const canvas = makeFakeCanvas(fake.gl);
      const renderer = new Renderer(canvas as unknown as HTMLCanvasElement, { eager: true });
      const notice = makeFakeNotice();
      const recovery = attachContextRecovery({
        canvas,
        renderer,
        session: hs.session,
        notice,
        manual: true,
        timeoutMs: 5000,
        setTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
        clearTimer: () => {},
      });

      // Context lost: input disabled, active match NOT disposed, session stays playing (not halted).
      fake.lose();
      expect(canvas.dispatch("webglcontextlost").prevented).toBe(true);
      expect(hs.session.contextLost).toBe(true);
      expect(hs.input.enabled).toBe(false);
      expect(hs.session.screen).toBe("playing");
      expect(hs.session.game).toBe(liveGame);
      expect(liveGame.disposed).toBe(false);
      expect(hs.fatal).toHaveLength(0);

      // Context restored: input re-enabled, notice cleared, exact same match keeps running.
      fake.restore();
      canvas.dispatch("webglcontextrestored");
      expect(hs.session.contextLost).toBe(false);
      expect(hs.input.enabled).toBe(true);
      expect(notice.visible).toBe(false);
      expect(hs.session.game).toBe(liveGame);
      expect(liveGame.disposed).toBe(false);
      expect(hs.fatal).toHaveLength(0);

      recovery.dispose();
    });
  });
});
