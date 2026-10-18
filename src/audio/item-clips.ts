/** ElevenLabs item foley and equipment effects, bundled for offline play. */
// @ts-ignore: the bundler supplies the asset URL
import clip0 from "../../assets/sounds/items/weapon-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip1 from "../../assets/sounds/items/weapon-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip2 from "../../assets/sounds/items/gear-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip3 from "../../assets/sounds/items/gear-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip4 from "../../assets/sounds/items/armour-light-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip5 from "../../assets/sounds/items/armour-light-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip6 from "../../assets/sounds/items/armour-heavy-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip7 from "../../assets/sounds/items/armour-heavy-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip8 from "../../assets/sounds/items/arcane-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip9 from "../../assets/sounds/items/arcane-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip10 from "../../assets/sounds/items/drone-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip11 from "../../assets/sounds/items/drone-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip12 from "../../assets/sounds/items/storm-staff-pickup.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip13 from "../../assets/sounds/items/storm-staff-drop.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip14 from "../../assets/sounds/items/noise-maker-rattle.mp3";
// @ts-ignore: the bundler supplies the asset URL
import clip15 from "../../assets/sounds/items/mine-pressure-warning.mp3";
// @ts-ignore: the bundler supplies the asset URL
import cuffsApply from "../../assets/sounds/items/cuffs-apply.mp3";
// @ts-ignore: the bundler supplies the asset URL
import cuffsRelease from "../../assets/sounds/items/cuffs-release.mp3";
import { Registry } from "../sim/registry";

export const ITEM_CLIPS = new Registry<{ readonly id: string; readonly url: string; readonly duration: number }>("item sound clip").add(
  { id: "weapon-pickup", url: clip0 as string, duration: 0.65 },
  { id: "weapon-drop", url: clip1 as string, duration: 0.42 },
  { id: "gear-pickup", url: clip2 as string, duration: 0.65 },
  { id: "gear-drop", url: clip3 as string, duration: 0.42 },
  { id: "armour-light-pickup", url: clip4 as string, duration: 0.65 },
  { id: "armour-light-drop", url: clip5 as string, duration: 0.42 },
  { id: "armour-heavy-pickup", url: clip6 as string, duration: 0.65 },
  { id: "armour-heavy-drop", url: clip7 as string, duration: 0.42 },
  { id: "arcane-pickup", url: clip8 as string, duration: 0.65 },
  { id: "arcane-drop", url: clip9 as string, duration: 0.42 },
  { id: "drone-pickup", url: clip10 as string, duration: 0.65 },
  { id: "drone-drop", url: clip11 as string, duration: 0.42 },
  { id: "storm-staff-pickup", url: clip12 as string, duration: 0.65 },
  { id: "storm-staff-drop", url: clip13 as string, duration: 0.42 },
  { id: "noise-maker-rattle", url: clip14 as string, duration: 1.8 },
  { id: "mine-pressure-warning", url: clip15 as string, duration: 0.25 },
  { id: "cuffs-apply", url: cuffsApply as string, duration: 0.65 },
  { id: "cuffs-release", url: cuffsRelease as string, duration: 0.65 },
);
