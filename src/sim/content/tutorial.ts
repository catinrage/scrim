/**
 * The Tutorial's course on Dust Yard (sim/tutorial/, sim/teams/mode-tutorial.ts): its lessons, in the order they are
 * played, and the course itself. Six parts, as the demo's plan has them — move and look, shoot and reload, pick up
 * and swap, grenades, sight and sound — then the armoury (a portal gun first, then a few of the game's stranger things:
 * a molotov, the chainsaw, the freeze grenade, the RPG and Arcana's Void Pearl), the cheats of the sandbox panel, and a
 * fight against two easy bots. Every lesson says in a plain line exactly what passes it (`pass`).
 *
 * The armoury's stranger things are partly Arcana's, which nothing outside its folder may name: it lays its own out
 * (content/arcana/tutorial.ts, joined here by `lessonsWith`).
 *
 * The course runs from the west spawn down to the training band south of the tunnel: the range's plank firing line,
 * its dummies at 5, 10, 20 and 35 m (src/maps/dust-yard.ts RANGE), and the tunnel the enemies come through. The keys a
 * lesson names are actions (core/bindings.ts): the step card prints the keys the player has for them.
 */
import type { CourseDef, LessonDef, LessonExtra } from "../tutorial/types";

/** The course on Dust Yard. Its enemies carry a carbine and a pistol: no grenades thrown at someone learning. */
export const YARD_COURSE: CourseDef = { id: "dust-yard", name: "Dust Yard", map: "dust-yard", enemyKit: { primary: "carbine", rest: ["sidearm", "knife"] } };

export const COURSE_DEFS: readonly CourseDef[] = [YARD_COURSE];

/** The firing line, on the range's planks: where the player comes back from the range on. */
const FIRING_LINE = { x: 3.5, y: 39.5, angle: 0 } as const;
/** Ammunition runs out in the course (sim/teams/mode-tutorial.ts): behind the firing line lie more, laid again a while after each is taken. */
const SPARES = { x: 2, carbine: 38.2, he: 40.6, smoke: 41.6 } as const;

const MOVE = { keys: ["up", "left", "down", "right"], label: "Move" } as const;
const course = YARD_COURSE.id;

export const LESSON_DEFS: readonly LessonDef[] = [
  // ------------------------------------------------------------------ move and look
  {
    id: "yard-move",
    course,
    chapter: "Move and look",
    title: "Walk to the marker",
    text: "Your soldier runs where the keys say and faces the cursor wherever it goes. Head south, out of the spawn.",
    pass: "Stand on the flashing gold marker.",
    keys: [MOVE],
    goal: { kind: "reach", x: 4.5, y: 29.5, r: 1.5 },
    marker: { x: 4.5, y: 29.5, label: "Here" },
  },
  {
    id: "yard-walk",
    course,
    chapter: "Move and look",
    title: "Walk a few steps",
    text: "Running steps carry a long way and tell everyone where you are. Walking is slower, steadier and silent.",
    pass: "Hold the walk key and move until the bar is full: 4 metres.",
    keys: [{ keys: ["walk"], label: "Hold to walk" }, MOVE],
    goal: { kind: "walk", metres: 4 },
  },
  {
    id: "yard-crouch",
    course,
    chapter: "Move and look",
    title: "Crouch for a moment",
    text: "A crouched soldier is hidden behind a low wall: it cannot be seen or shot across one, and it shoots steadier.",
    pass: "Hold the crouch key until the bar is full: 1.5 seconds.",
    keys: [{ keys: ["crouch"], label: "Hold to crouch" }],
    goal: { kind: "crouch", seconds: 1.5 },
  },
  // ------------------------------------------------------------------ shoot and reload
  {
    id: "yard-range",
    course,
    chapter: "Shoot and reload",
    title: "Step onto the firing line",
    text: "Through the gap to the south lies the range. Stand on the planks and face the targets down the lanes.",
    pass: "Stand on the flashing gold marker on the planks.",
    keys: [MOVE],
    goal: { kind: "reach", x: FIRING_LINE.x, y: FIRING_LINE.y, r: 1.2 },
    marker: { x: FIRING_LINE.x, y: FIRING_LINE.y, label: "Firing line" },
    checkpoint: FIRING_LINE,
  },
  {
    id: "yard-targets",
    course,
    chapter: "Shoot and reload",
    title: "Knock down three targets",
    text: "Every shot kicks the barrel up. Fire short bursts and let it settle; a hit taken jolts your aim as well.",
    pass: "Shoot targets on the range until 3 of them fall over.",
    keys: [{ keys: ["fire"], label: "Fire" }],
    goal: { kind: "down", count: 3 },
    lay: [{ item: "carbine", x: SPARES.x, y: SPARES.carbine, angle: Math.PI / 2 }],
  },
  {
    id: "yard-reload",
    course,
    chapter: "Shoot and reload",
    title: "Reload",
    text: "A reload leaves you without a gun for a moment. Do it behind cover, never in the open. A spare carbine lies behind you.",
    pass: "Press the reload key once.",
    keys: [{ keys: ["reload"], label: "Reload" }],
    goal: { kind: "press", button: "Reload" },
  },
  // ------------------------------------------------------------------ pick up, swap, drop
  {
    id: "yard-swap",
    course,
    chapter: "Pick up, swap, drop",
    title: "Take the rifle",
    text: "Stand over the rifle and press the key: it takes your carbine's place, and the carbine drops beside you.",
    pass: "Stand over the rifle at the flashing marker and press the pick-up key.",
    keys: [{ keys: ["use"], label: "Pick up" }],
    goal: { kind: "carry", item: "ak47" },
    marker: { x: 6.5, y: 39.5, label: "Rifle" },
    lay: [{ item: "ak47", x: 6.5, y: 39.5, angle: Math.PI / 2 }],
  },
  {
    id: "yard-drop",
    course,
    chapter: "Pick up, swap, drop",
    title: "Drop it",
    text: "This drops the gun in your hands. Walk over a gun you have room for and you take it up without a key.",
    pass: "With the rifle in your hands, press the drop key.",
    keys: [{ keys: ["drop"], label: "Drop" }],
    goal: { kind: "drop", item: "ak47" },
  },
  // ------------------------------------------------------------------ grenades
  {
    id: "yard-he",
    course,
    chapter: "Grenades",
    title: "Hit a target with an HE grenade",
    text: "Hold the button to pull the pin and see the arc, then let go: it lands at the cursor. It bounces off walls. More lie behind you.",
    pass: "Throw an HE grenade so that its blast hits one of the targets.",
    keys: [{ keys: ["slot4"], label: "Grenades" }, { keys: ["fire"], label: "Hold, then let go" }],
    goal: { kind: "hit", count: 1, source: "he" },
    lay: [{ item: "he", x: SPARES.x, y: SPARES.he, angle: 0 }],
  },
  {
    id: "yard-smoke",
    course,
    chapter: "Grenades",
    title: "Throw a smoke grenade",
    text: "The same key again cycles to the smoke. Its cloud blocks sight both ways: cross an open lane under it.",
    pass: "Throw a smoke grenade anywhere.",
    keys: [{ keys: ["slot4"], label: "Next grenade" }, { keys: ["fire"], label: "Throw" }],
    goal: { kind: "use", items: ["smoke"], count: 1 },
    lay: [{ item: "smoke", x: SPARES.x, y: SPARES.smoke, angle: 0 }],
  },
  // ------------------------------------------------------------------ sight and sound
  {
    id: "yard-scout",
    course,
    chapter: "Sight and sound",
    title: "Find the scout in the tunnel",
    text: "You see only what your soldier's eyes see: the rest is fog. Steps are heard, never drawn; every shot rings out. Listen, then look.",
    pass: "Find the scout in the tunnel and take it down.",
    keys: [{ keys: ["walk"], label: "Move quietly" }, { keys: ["fire"], label: "Fire" }],
    goal: { kind: "clear" },
    marker: { x: 10.5, y: 30.5, label: "Tunnel" },
    bots: [{ name: "Scout", x: 24.5, y: 30.5, angle: Math.PI }],
  },
  // ------------------------------------------------------------------ the armoury
  {
    id: "yard-portal",
    course,
    chapter: "The armoury",
    title: "Step through a portal",
    text: "Take the portal gun. One button opens a blue portal on a wall, the other an orange one: walk into either, come out of the other.",
    pass: "Take the portal gun, shoot a blue and an orange portal on walls, then walk into one.",
    keys: [{ keys: ["use"], label: "Pick up" }, { keys: ["fire"], label: "Blue" }, { keys: ["alt"], label: "Orange" }],
    goal: { kind: "portal" },
    marker: { x: 6.5, y: 36.5, label: "Portal gun" },
    lay: [{ item: "portal-gun", x: 6.5, y: 36.5, angle: 0 }],
  },
  {
    id: "yard-armoury",
    course,
    chapter: "The armoury",
    title: "Try the strange things",
    text: "Along the south edge lie stranger things than guns. The ones past the list are there to try for fun.",
    pass: "Take each thing in the list below and do what it says. Each one ticks off once it is done.",
    keys: [{ keys: ["use"], label: "Take" }, { keys: ["slot4"], label: "Thrown things" }, { keys: ["fire"], label: "Use" }],
    goal: { kind: "use", items: ["molotov", "chainsaw", "freeze-grenade", "rpg7"], count: 4 },
    marker: { x: 9.5, y: 42.5, label: "Armoury" },
    lay: [
      { item: "chainsaw", x: 8.5, y: 42.5, angle: 0 },
      { item: "freeze-grenade", x: 10.5, y: 42.5, angle: 0 },
      { item: "rpg7", x: 12.5, y: 42.5, angle: 0 },
      { item: "molotov", x: 14.5, y: 42.5, angle: 0 },
      { item: "flamethrower", x: 16.5, y: 42.5, angle: 0 },
      { item: "laser-rifle", x: 18.5, y: 42.5, angle: 0 },
    ],
  },
  // ------------------------------------------------------------------ cheats
  {
    id: "yard-cheats",
    course,
    chapter: "Cheats",
    title: "Turn on a cheat",
    text: "Press the key, or click Cheats at the right edge, to open the sandbox panel. Turn on god mode, infinite ammo or no reloads.",
    pass: "Open the panel and switch on god mode, infinite ammo or no reloads.",
    keys: [{ keys: ["panel"], label: "Cheats" }],
    goal: { kind: "cheat" },
  },
  // ------------------------------------------------------------------ a real fight
  {
    id: "yard-fight",
    course,
    chapter: "A real fight",
    title: "Win against two bots",
    text: "Two of them are coming through the tunnel. Take cover, crouch behind low walls, and reload where they cannot see you.",
    pass: "Take down both bots.",
    keys: [{ keys: ["crouch"], label: "Crouch" }, { keys: ["reload"], label: "Reload" }],
    goal: { kind: "clear" },
    bots: [
      { name: "Raven", x: 40.5, y: 30.5, angle: Math.PI },
      { name: "Wolf", x: 44.5, y: 29.5, angle: Math.PI },
    ],
  },
];

/** `lessons` with what `extras` add to them: their things laid out after the lesson's own, asked to be used before them. */
export function lessonsWith(lessons: readonly LessonDef[], extras: readonly LessonExtra[]): LessonDef[] {
  return lessons.map((l) => {
    const mine = extras.filter((e) => e.lesson === l.id);
    if (mine.length === 0) return l;
    const lay = [...(l.lay ?? []), ...mine.flatMap((e) => e.lay ?? [])];
    const use = mine.flatMap((e) => e.use ?? []);
    const goal = l.goal.kind === "use" && use.length > 0 ? { ...l.goal, items: [...use, ...l.goal.items], count: l.goal.count + use.length } : l.goal;
    return { ...l, lay, goal };
  });
}
