/**
 * Audio (audio track): the AudioDirector as a client system. It subscribes to
 * the sim's events, unlocks the audio context on the first user gesture
 * (browsers refuse sound before one), and every frame moves the listener and
 * the ambience. While the game stands still — paused, or its tab hidden — it
 * holds the audio still too (the context suspended: no loop plays on behind
 * the pause menu or in a background tab), and lets it go on when the game
 * does. Debug helpers: `__scrim.ext.audio` (unlock, play, list, stats, room).
 */
import { SOUNDS } from "../../audio/catalog";
import { AudioDirector } from "../../audio/director";
import type { AudioCore } from "../../audio/engine";
import { registerDebug } from "../debug-ext";
import type { ClientSystem } from "../system";

/**
 * Events that grant the page user activation (a browser starts audio only
 * inside one): a key, a mouse press, and on touch screens the lift of the
 * finger (touchstart / a touch pointerdown do not count).
 */
const GESTURES = ["pointerdown", "pointerup", "mousedown", "keydown", "touchend", "click"] as const;

/** What the system asks of the page: whether its tab is hidden, and to be told when that changes (a Document's). */
export interface PageVisibility {
  readonly hidden: boolean;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

let live: AudioCore | null = null;

/**
 * The audio engine of the game that runs (null before one is attached, and once it is disposed): what the shell's UI
 * sounds play through (ui/kit/sounds.ts), on the same context, volume and limiter as the world's.
 */
export const audioCore = (): AudioCore | null => live;

/** `page`: the document whose visibility it follows (none outside a browser: tests pass their own). */
export function audioSystem(page: PageVisibility | null = typeof document === "undefined" ? null : document): ClientSystem {
  const director = new AudioDirector();
  let armed = false;
  /** Paused, or the tab hidden: the audio stands still with the game (set in attach, for the page's listener). */
  let still: () => void = () => {};
  const unlock = (): void => {
    director.unlock();
    if (director.core.ready) disarm();
  };
  const arm = (): void => {
    if (armed || typeof window === "undefined") return;
    armed = true;
    for (const g of GESTURES) window.addEventListener(g, unlock, true);
  };
  const disarm = (): void => {
    if (!armed || typeof window === "undefined") return;
    armed = false;
    for (const g of GESTURES) window.removeEventListener(g, unlock, true);
  };

  return {
    name: "audio",
    attach(ctx) {
      director.attach(ctx);
      live = director.core;
      arm();
      // A hidden tab draws no frames: its audio is held as the page says so, not on the next update.
      page?.removeEventListener("visibilitychange", still);
      still = () => director.hold(ctx.paused || page?.hidden === true);
      page?.addEventListener("visibilitychange", still);
      registerDebug("audio", {
        /** Create / resume the context without a gesture (the shot harness allows autoplay). */
        unlock: () => {
          director.unlock();
          return director.core.state;
        },
        /** Names `play` knows. */
        list: () => SOUNDS.map((s) => s.name),
        /** Play a named sound near the listener, or at world (x, y). */
        play: (name: string, x?: number, y?: number) => director.playNamed(name, x, y),
        stats: () => director.stats(),
        /** Echo taps and enclosure heard at (x, y). */
        room: (x: number, y: number) => director.room(x, y),
      });
    },
    update() {
      still();
      director.update();
      // The browser may suspend a running context later (a new output device, an iOS interruption): listen
      // for the next gesture again until it runs; stop listening once it does (resume() settles later). Held still
      // by the game, it stays so through any gesture (AudioCore.unlock), and runs again as the game does.
      const core = director.core;
      if (core.ready) disarm();
      else if (core.ctx) arm();
    },
    dispose() {
      disarm();
      page?.removeEventListener("visibilitychange", still);
      if (live === director.core) live = null;
      director.dispose();
    },
  };
}
