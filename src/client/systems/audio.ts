/**
 * Audio (audio track): the AudioDirector as a client system. It subscribes to
 * the sim's events, unlocks the audio context on the first user gesture
 * (browsers refuse sound before one), and every frame moves the listener and
 * the ambience. Debug helpers: `__scrim.ext.audio` (unlock, play, list, stats,
 * room).
 */
import { SOUNDS } from "../../audio/catalog";
import { AudioDirector } from "../../audio/director";
import { registerDebug } from "../debug-ext";
import type { ClientSystem } from "../system";

/**
 * Events that grant the page user activation (a browser starts audio only
 * inside one): a key, a mouse press, and on touch screens the lift of the
 * finger (touchstart / a touch pointerdown do not count).
 */
const GESTURES = ["pointerdown", "pointerup", "mousedown", "keydown", "touchend", "click"] as const;

export function audioSystem(): ClientSystem {
  const director = new AudioDirector();
  let armed = false;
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
      arm();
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
      director.update();
      // The browser may suspend a running context later (a new output device, an iOS interruption): listen
      // for the next gesture again until it runs; stop listening once it does (resume() settles later).
      const core = director.core;
      if (core.ready) disarm();
      else if (core.ctx) arm();
    },
    dispose() {
      disarm();
      director.dispose();
    },
  };
}
