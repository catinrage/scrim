/**
 * Audio (audio track): the AudioDirector as a client system. It subscribes to
 * the sim's events, unlocks the audio context on the first user gesture
 * (browsers refuse sound before one), and every frame moves the listener and
 * the ambience. Debug helpers: `__echo.ext.audio` (unlock, play, list, stats,
 * room).
 */
import { SOUNDS } from "../../audio/catalog";
import { AudioDirector } from "../../audio/director";
import { registerDebug } from "../debug-ext";
import type { ClientSystem } from "../system";

const GESTURES = ["pointerdown", "keydown", "touchstart"] as const;

export function audioSystem(): ClientSystem {
  const director = new AudioDirector();
  const unlock = (): void => {
    director.unlock();
    if (director.core.ready) removeGestures();
  };
  const removeGestures = (): void => {
    if (typeof window === "undefined") return;
    for (const g of GESTURES) window.removeEventListener(g, unlock, true);
  };

  return {
    name: "audio",
    attach(ctx) {
      director.attach(ctx);
      if (typeof window !== "undefined") for (const g of GESTURES) window.addEventListener(g, unlock, true);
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
    },
    dispose() {
      removeGestures();
      director.dispose();
    },
  };
}
