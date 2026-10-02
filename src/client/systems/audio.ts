/**
 * Audio (audio track): the AudioDirector as a client system. It subscribes to
 * the sim's events, unlocks the audio context on the first user gesture
 * (browsers refuse sound before one), and every frame moves the listener and
 * the ambience. While the game stands still — paused, or its tab hidden — it
 * holds the world's audio still too (its context suspended: no loop plays on
 * behind the pause menu or in a background tab), and lets it go on when the
 * game does; the interface's own sound goes on under a pause (audio/ui-bus.ts)
 * and rests only with a hidden tab. Debug helpers: `__scrim.ext.audio`
 * (unlock, play, list, stats, room; for test runs of the sound itself: a
 * meter on the buses and the master chain, a fault to play into the mix, the
 * guard's switch, the rain's first texture).
 *
 * The engine it plays through is the page's when the match is given one
 * (`ClientContext.audio`: it outlives the match, and the shell's UI sounds
 * play through it too); a game on its own makes one, and closes it at its end.
 */
import { SOUNDS } from "../../audio/catalog";
import { AudioDirector } from "../../audio/director";
import type { Bus } from "../../audio/guard";
import { meterOf, playFault } from "../../audio/meter";
import { RAIN_DEBUG } from "../../audio/weather-sound";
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

/** `page`: the document whose visibility it follows (none outside a browser: tests pass their own). */
export function audioSystem(page: PageVisibility | null = typeof document === "undefined" ? null : document): ClientSystem {
  /** The match's director: made as it attaches (its engine is the match's to name), gone at its end. */
  let director: AudioDirector | null = null;
  let armed = false;
  /** Paused, or the tab hidden: the audio stands still with the game (set in attach, for the page's listener). */
  let still: () => void = () => {};
  const unlock = (): void => {
    if (!director) return;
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
      const d = (director = new AudioDirector(ctx.audio));
      d.attach(ctx);
      arm();
      // A hidden tab draws no frames: its audio is held as the page says so, not on the next update.
      page?.removeEventListener("visibilitychange", still);
      // (Paused, the world's sound is held and the interface's goes on; a hidden tab holds both.)
      still = () => d.hold(ctx.paused || page?.hidden === true, page?.hidden === true);
      page?.addEventListener("visibilitychange", still);
      registerDebug("audio", {
        /** Create / resume the context without a gesture (the shot harness allows autoplay). */
        unlock: () => {
          d.unlock();
          return d.core.state;
        },
        /** Names `play` knows. */
        list: () => SOUNDS.map((s) => s.name),
        /** Play a named sound near the listener, or at world (x, y). */
        play: (name: string, x?: number, y?: number) => d.playNamed(name, x, y),
        stats: () => d.stats(),
        /** Echo taps and enclosure heard at (x, y). */
        room: (x: number, y: number) => d.room(x, y),
        /** Test runs: the meter on the buses and the master chain (audio/meter.ts): `meter().start()`, `.mark(name)`, `.report()`, `.stop()`. */
        meter: () => meterOf(d.core),
        /** Test runs: `seconds` of infinities into a bus of the mix — the fault the guard is there for (audio/guard.ts). */
        fault: (bus: Bus = "effects", seconds?: number) => playFault(d.core, bus, seconds),
        /** Test runs: the guard off (a chain that carries a fault stays as it is, to be looked at), or on again. */
        guard: (on: boolean) => d.core.armGuard(on),
        /** Test runs: the rain's texture at its first length, which does not loop whole at 48 kHz (audio/weather-sound.ts RAIN_DEBUG). */
        oldRain: (on: boolean) => {
          RAIN_DEBUG.unwhole = on;
          d.weather.retexture();
        },
      });
    },
    update() {
      if (!director) return;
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
      still = () => {};
      director?.dispose();
      director = null;
    },
  };
}
