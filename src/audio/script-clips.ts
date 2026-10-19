/** Local clips available to the safe script widget protocol. No server-provided URL can play. */
// @ts-ignore bundler asset URL
import ready from "../../assets/sounds/deadwatch/survival-ready.mp3";
// @ts-ignore bundler asset URL
import wave from "../../assets/sounds/deadwatch/survival-wave.mp3";
// @ts-ignore bundler asset URL
import clear from "../../assets/sounds/deadwatch/survival-clear.mp3";
// @ts-ignore bundler asset URL
import boss from "../../assets/sounds/deadwatch/survival-boss.mp3";
// @ts-ignore bundler asset URL
import over from "../../assets/sounds/deadwatch/survival-over.mp3";
// @ts-ignore bundler asset URL
import purchase from "../../assets/sounds/deadwatch/survival-purchase.mp3";
// @ts-ignore bundler asset URL
import tick from "../../assets/sounds/deadwatch/survival-tick.mp3";
// @ts-ignore bundler asset URL
import denied from "../../assets/sounds/deadwatch/survival-denied.mp3";
// @ts-ignore bundler asset URL
import roar from "../../assets/sounds/deadwatch/survival-roar.mp3";
export const SCRIPT_CLIPS: Readonly<Record<string, { readonly url: string; readonly voice: boolean }>> = {
  "survival-ready": { url: ready, voice: true }, "survival-wave": { url: wave, voice: true },
  "survival-clear": { url: clear, voice: true }, "survival-boss": { url: boss, voice: true },
  "survival-over": { url: over, voice: true }, "survival-purchase": { url: purchase, voice: false },
  "survival-tick": { url: tick, voice: false }, "survival-denied": { url: denied, voice: false },
  "survival-roar": { url: roar, voice: false },
};
