/** Bundled spoken results: original offline fallback recordings, replaceable by the ElevenLabs takes. */
// @ts-ignore: the bundler supplies an asset URL
import raiders from "../../assets/sounds/announcer/raiders-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import taskforce from "../../assets/sounds/announcer/taskforce-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import draw from "../../assets/sounds/announcer/round-draw.mp3";
import { Registry } from "../sim/registry";

export const ANNOUNCER_CLIPS = new Registry<{ readonly id: string; readonly url: string }>("announcer clip").add(
  { id: "raiders-win", url: raiders as string },
  { id: "taskforce-win", url: taskforce as string },
  { id: "round-draw", url: draw as string },
);
