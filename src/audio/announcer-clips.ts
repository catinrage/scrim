/** Bundled ElevenLabs spoken round results. */
// @ts-ignore: the bundler supplies an asset URL
import raiders from "../../assets/sounds/announcer/raiders-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import taskforce from "../../assets/sounds/announcer/taskforce-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import draw from "../../assets/sounds/announcer/round-draw.mp3";
// @ts-ignore: the bundler supplies an asset URL
import survivors from "../../assets/sounds/announcer/survivors-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import infected from "../../assets/sounds/announcer/everyone-infected.mp3";
// @ts-ignore: the bundler supplies an asset URL
import red from "../../assets/sounds/announcer/red-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import blue from "../../assets/sounds/announcer/blue-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import green from "../../assets/sounds/announcer/green-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import yellow from "../../assets/sounds/announcer/yellow-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import orange from "../../assets/sounds/announcer/orange-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import purple from "../../assets/sounds/announcer/purple-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import cyan from "../../assets/sounds/announcer/cyan-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import pink from "../../assets/sounds/announcer/pink-team-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import thieves from "../../assets/sounds/announcer/thieves-win.mp3";
// @ts-ignore: the bundler supplies an asset URL
import guards from "../../assets/sounds/announcer/guards-win.mp3";
import { Registry } from "../sim/registry";

export const ANNOUNCER_CLIPS = new Registry<{ readonly id: string; readonly url: string }>("announcer clip").add(
  { id: "raiders-win", url: raiders as string },
  { id: "taskforce-win", url: taskforce as string },
  { id: "round-draw", url: draw as string },
  { id: "survivors-win", url: survivors as string },
  { id: "everyone-infected", url: infected as string },
  { id: "red-team-win", url: red as string },
  { id: "blue-team-win", url: blue as string },
  { id: "green-team-win", url: green as string },
  { id: "yellow-team-win", url: yellow as string },
  { id: "orange-team-win", url: orange as string },
  { id: "purple-team-win", url: purple as string },
  { id: "cyan-team-win", url: cyan as string },
  { id: "pink-team-win", url: pink as string },
  { id: "thieves-win", url: thieves as string },
  { id: "guards-win", url: guards as string },
);
