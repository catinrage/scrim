/**
 * What Arcana adds to the Tutorial's armoury (content/tutorial.ts: the lesson is written without it): the Whisper
 * Stone, the first thing it asks to be used, and a few more of Arcana's laid out past the guns to try.
 */
import type { LessonExtra } from "../../tutorial/types";

export const ARCANA_LESSON_EXTRAS: readonly LessonExtra[] = [
  {
    lesson: "yard-armoury",
    use: ["whisper-stone"],
    lay: [
      { item: "whisper-stone", x: 6.5, y: 42.5, angle: 0 },
      { item: "stormcaller-staff", x: 20.5, y: 42.5, angle: 0 },
      { item: "banshee-horn", x: 22.5, y: 42.5, angle: 0 },
      { item: "rift-dagger", x: 26.5, y: 42.5, angle: 0 },
      { item: "tide-orb", x: 28.5, y: 42.5, angle: 0 },
    ],
  },
];
