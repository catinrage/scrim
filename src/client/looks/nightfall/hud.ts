/**
 * Nightfall's entry in the mode HUDs (client/looks/mode-huds.ts MODE_HUDS): the bots a night opens with (seven
 * survivors with the player; the Hollow are made by the night), its map (the Depot, made for the dark), its line in
 * the main menu with the night's lengths as its forms, its night eye, and its bar's model (client/looks/mode-hud-nightfall.ts).
 */
import { NIGHT_LENGTHS } from "../../../sim/content/nightfall";
import { NIGHTFALL_MODE } from "../../../sim/nightfall/types";
import { nightfallHud } from "../mode-hud-nightfall";
import type { ModeHud } from "../mode-huds";
import { NIGHTFALL_NIGHT_EYE } from "./night";

const minutes = (s: number): string => `${Math.round(s / 60)} minutes`;

export const NIGHTFALL_HUD: ModeHud = {
  id: NIGHTFALL_MODE,
  bots: [7, 0],
  map: "depot",
  menu: {
    title: "Nightfall",
    blurb: "Survive until dawn. At the first minute's end one of you turns; whoever falls to the Hollow rises as one.",
    backdrop: "depot-yard",
    facts: ["Survive until dawn", "One in eight turns"],
    category: "scenario",
    variants: [
      { id: "night", name: `A night · ${minutes(NIGHT_LENGTHS.usual)}` },
      { id: "short", name: `A short night · ${minutes(NIGHT_LENGTHS.short)}`, options: { timeLimit: NIGHT_LENGTHS.short } },
      { id: "long", name: `A long night · ${minutes(NIGHT_LENGTHS.long)}`, options: { timeLimit: NIGHT_LENGTHS.long } },
    ],
  },
  nightEye: NIGHTFALL_NIGHT_EYE,
  model: nightfallHud,
};
