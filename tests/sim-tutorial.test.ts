/**
 * The Tutorial (sim/teams/mode-tutorial.ts, sim/tutorial/): its lessons are data in a registry, its course on Dust
 * Yard is walked a lesson at a time — each begun as the one before is met, laying out what it lays out and putting in
 * its enemies — and the course done holds play for its result. Driven here as a player would: by commands, a teleport
 * where the way there is not the lesson.
 */
import { describe, expect, test } from "bun:test";
import { DUST_YARD } from "../src/maps/dust-yard";
import { BUTTON } from "../src/sim/command";
import { COURSES, ITEMS, LESSONS } from "../src/sim/content";
import { ARCANA_TAG } from "../src/sim/content/arcana";
import { LESSON_DEFS, lessonsWith } from "../src/sim/content/tutorial";
import { DUMMY } from "../src/sim/dummies";
import { RACK } from "../src/sim/drops";
import { createMatch } from "../src/sim/recipe";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { isFrozen, modeById, modeHasTools, modeLinks } from "../src/sim/teams/modes";
import { courseFor, goToLesson, lessonOf, lessonsOf, playerOf, tutorialOf, TUTORIAL_SIDE } from "../src/sim/tutorial/course";
import { GOALS } from "../src/sim/tutorial/goals";
import { TUTORIAL_MODE, TUTORIAL_PHASE, type TutorialState } from "../src/sim/tutorial/types";
import { TICK_DT } from "../src/sim/types";
import { applyDamage } from "../src/sim/damage/damage";
import { blow } from "./damage-fixtures";
import { cmd, runTicks } from "./sim-fixtures";

const ticks = (seconds: number): number => Math.round(seconds / TICK_DT);

/** A tutorial on Dust Yard, its player in. */
function tutorial(): { sim: Sim; me: Soldier } {
  const { sim } = createMatch({ mode: TUTORIAL_MODE, map: DUST_YARD, seed: 3 });
  const id = sim.dispatch({ type: "addSoldier", init: { name: "You", team: TUTORIAL_SIDE.Player } });
  const me = sim.state.soldiers.find((s) => s.id === id)!;
  return { sim, me };
}

const st = (sim: Sim): TutorialState => tutorialOf(sim.state)!;
const lessonId = (sim: Sim): string | undefined => lessonOf(st(sim))?.id;

/** Run `n` ticks with the player giving `c` (the others idle). */
function play(sim: Sim, me: Soldier, n: number, c: Parameters<typeof cmd>[0] = {}): void {
  runTicks(sim, n, () => new Map([[me.id, cmd(c)]]));
}

/** The player put at (x, y), and a tick for the course to see it. */
function goTo(sim: Sim, me: Soldier, x: number, y: number): void {
  sim.dispatch({ type: "teleport", id: me.id, x, y });
  play(sim, me, 2);
}

describe("the mode and its lessons", () => {
  test("is in the registry, alone and with the sandbox's tools, on Dust Yard", () => {
    const m = modeById(TUTORIAL_MODE);
    expect([m.name, m.map, m.bots]).toEqual(["Tutorial", "dust-yard", [0, 0]]);
    expect([modeHasTools(TUTORIAL_MODE), modeLinks(TUTORIAL_MODE)]).toEqual([true, false]);
    expect(DUST_YARD.modes).toContain(TUTORIAL_MODE);
    expect(courseFor("dust-yard").id).toBe("dust-yard");
  });

  test("every lesson is a goal the registry knows, on a course that is, naming items and keys that are", () => {
    expect(LESSONS.all.length).toBeGreaterThanOrEqual(12);
    for (const l of LESSONS.all) {
      expect(COURSES.find(l.course)).toBeDefined();
      expect(GOALS[l.goal.kind]).toBeFunction();
      for (const it of l.lay ?? []) expect(ITEMS.find(it.item)?.id).toBe(it.item);
      if (l.goal.kind === "use") for (const it of l.goal.items) expect(ITEMS.find(it)?.id).toBe(it);
      if (l.goal.kind === "carry" || l.goal.kind === "drop") expect(ITEMS.find(l.goal.item)).toBeDefined();
      if (l.goal.kind === "press") expect(BUTTON).toHaveProperty(l.goal.button);
      expect(l.title.length).toBeLessThanOrEqual(40);
      expect(l.text.length).toBeLessThanOrEqual(160);
      // What passes it, said plainly and briefly: a sentence of its own.
      expect(l.pass.length).toBeGreaterThan(10);
      expect(l.pass.length).toBeLessThanOrEqual(100);
      expect(l.pass.endsWith(".")).toBe(true);
    }
    // The armoury shows the portal gun first, then four of the strangest things.
    const ids = lessonsOf("dust-yard").map((l) => l.id);
    expect(ids.indexOf("yard-portal")).toBe(ids.indexOf("yard-armoury") - 1);
  });

  test("the armoury stands without Arcana, which adds its own things to it: laid out, and asked for first", () => {
    const alone = lessonsWith(LESSON_DEFS, []).find((l) => l.id === "yard-armoury")!;
    const armoury = LESSONS.get("yard-armoury");
    const arcana = (id: string): boolean => ITEMS.get(id).tags.includes(ARCANA_TAG);
    expect(alone.goal.kind === "use" && alone.goal.items.some(arcana)).toBe(false);
    expect((alone.lay ?? []).some((l) => arcana(l.item))).toBe(false);
    expect(armoury.goal).toMatchObject({ kind: "use", items: ["void-pearl", "molotov", "chainsaw", "freeze-grenade", "rpg7"], count: 5 });
    expect(armoury.goal.kind === "use" && arcana(armoury.goal.items[0]!)).toBe(true);
    expect(armoury.lay!.length).toBeGreaterThan(alone.lay!.length);
  });
});

describe("walking the course", () => {
  test("a match begins on the first lesson, with nobody but the player", () => {
    const { sim, me } = tutorial();
    expect(lessonId(sim)).toBe("yard-move");
    expect(sim.state.soldiers.map((s) => s.id)).toEqual([me.id]);
    expect(playerOf(sim.state)?.id).toBe(me.id);
    expect(isFrozen(sim)).toBe(false);
  });

  test("move, walk, crouch: a place reached, metres walked with the key held, a moment down", () => {
    const { sim, me } = tutorial();
    goTo(sim, me, 4.5, 29.5);
    expect(lessonId(sim)).toBe("yard-walk");
    // Running does not count; walking does, to its metres.
    play(sim, me, ticks(1), { moveY: -1 });
    expect(st(sim).progress).toBe(0);
    play(sim, me, ticks(4), { moveY: 1, buttons: BUTTON.Walk });
    expect(lessonId(sim)).toBe("yard-crouch");
    play(sim, me, ticks(2.5), { buttons: BUTTON.Crouch });
    expect(lessonId(sim)).toBe("yard-range");
  });

  test("ammunition runs out, as in a match: shots empty the magazine, and a reload fills it again", () => {
    const { sim, me } = tutorial();
    expect(sim.rules.infiniteAmmo).toBe(false);
    const gun = (): { mag: number; reserve: number } => me.items.find((i) => i.def === "carbine")! as unknown as { mag: number; reserve: number };
    const [full, spare] = [gun().mag, gun().reserve];
    for (let i = 0; i < ticks(1); i++) play(sim, me, 1, { aimAngle: Math.PI / 2, aimDist: 6, buttons: i % 2 === 0 ? BUTTON.Fire : 0 });
    expect(gun().mag).toBeLessThan(full);
    play(sim, me, 2, { buttons: BUTTON.Reload });
    play(sim, me, ticks(4));
    expect(gun().mag).toBe(full);
    expect(gun().reserve).toBeLessThan(spare);
  });

  test("the range: the firing line, three targets down, a reload — and the rifle laid out as its lesson begins", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-range");
    goTo(sim, me, 3.5, 39.5);
    expect(lessonId(sim)).toBe("yard-targets");
    // The player's checkpoint is the firing line from here on.
    expect([st(sim).checkX, st(sim).checkY, st(sim).hasCheckpoint]).toEqual([3.5, 39.5, 1]);
    // The nearest targets, each fired at until it falls: three down is the lesson met.
    const near = [...sim.world.all(DUMMY)].sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
    for (const d of near) {
      const aim = Math.atan2(d.y - me.y, d.x - me.x);
      for (let i = 0; i < ticks(4) && d.resetTimer <= 0 && lessonId(sim) === "yard-targets"; i++) play(sim, me, 1, { aimAngle: aim, aimDist: 8, buttons: i % 2 === 0 ? BUTTON.Fire : 0 });
      if (lessonId(sim) !== "yard-targets") break;
      expect(st(sim).marks).toContain(d.id);
    }
    play(sim, me, 1);
    expect(lessonId(sim)).toBe("yard-reload");
    const racks = sim.world.all(RACK).length;
    play(sim, me, 3, { buttons: BUTTON.Reload });
    expect(lessonId(sim)).toBe("yard-swap");
    expect(sim.world.all(RACK).length).toBe(racks + 1);
  });

  test("the rifle taken with E (the carbine down in its place), then dropped with G", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-swap");
    goTo(sim, me, 6.5, 39.5);
    play(sim, me, 4, { buttons: BUTTON.Use });
    expect(me.items.map((i) => i.def)).toContain("ak47");
    expect(me.items.map((i) => i.def)).not.toContain("carbine");
    play(sim, me, 2);
    expect(lessonId(sim)).toBe("yard-drop");
    play(sim, me, 4, { buttons: BUTTON.Drop });
    play(sim, me, 2);
    expect(lessonId(sim)).toBe("yard-he");
  });

  test("grenades: an HE that hits a target, then a smoke in the air", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-he");
    goTo(sim, me, 5.5, 37.5);
    // Key 4: the grenades, the HE first. Thrown at the 5 m target, 4 m off.
    play(sim, me, 1, { slot: 3 });
    play(sim, me, ticks(0.6));
    expect(me.items.find((i) => i.uid === me.hand)?.def).toBe("he");
    play(sim, me, ticks(0.5), { aimAngle: 0, aimDist: 4, buttons: BUTTON.Fire });
    play(sim, me, ticks(3), { aimAngle: 0, aimDist: 4 });
    expect(lessonId(sim)).toBe("yard-smoke");
    // Key 4 again goes on along the belt to the smoke (what is in hand after a throw depends on what is left of it).
    for (let i = 0; i < 3 && me.items.find((it) => it.uid === me.hand)?.def !== "smoke"; i++) {
      play(sim, me, 1, { slot: 3 });
      play(sim, me, ticks(0.6));
    }
    expect(me.items.find((i) => i.uid === me.hand)?.def).toBe("smoke");
    play(sim, me, ticks(0.5), { aimAngle: 0, aimDist: 6, buttons: BUTTON.Fire });
    play(sim, me, 3, { aimAngle: 0, aimDist: 6 });
    expect(lessonId(sim)).toBe("yard-scout");
    expect(st(sim).bots.length).toBe(1);
  });

  test("the armoury: through a portal of one's own, then the five strange things used on the targets", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-portal");
    goTo(sim, me, 6.5, 36.5);
    play(sim, me, 4, { buttons: BUTTON.Use });
    play(sim, me, ticks(0.8));
    expect(me.items.find((i) => i.uid === me.hand)?.def).toBe("portal-gun");
    // Blue on the range's north wall, orange on its south wall; then into the blue.
    play(sim, me, 2, { aimAngle: -Math.PI / 2, aimDist: 3, buttons: BUTTON.Fire });
    play(sim, me, ticks(0.6), { aimAngle: -Math.PI / 2, aimDist: 3 });
    play(sim, me, 2, { aimAngle: Math.PI / 2, aimDist: 3, buttons: BUTTON.Alt });
    play(sim, me, ticks(0.6), { aimAngle: Math.PI / 2, aimDist: 3 });
    for (let i = 0; i < ticks(2) && lessonId(sim) === "yard-portal"; i++) play(sim, me, 1, { moveY: -1, aimAngle: -Math.PI / 2 });
    expect(lessonId(sim)).toBe("yard-armoury");
  });

  test("the armoury's five strange things, each taken up and used once: the lesson met only by all five", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-armoury");
    const lesson = lessonOf(st(sim))!;
    expect(sim.world.all(RACK).length).toBeGreaterThanOrEqual(lesson.lay!.length);
    const take = (item: string): void => {
      const at = lesson.lay!.find((l) => l.item === item)!;
      goTo(sim, me, at.x, at.y);
      play(sim, me, 4, { buttons: BUTTON.Use });
      const uid = me.items.find((i) => i.def === item)?.uid;
      expect(uid).toBeDefined();
      play(sim, me, 1, { item: uid });
      play(sim, me, ticks(1.4));
      expect(me.items.find((i) => i.uid === me.hand)?.def).toBe(item);
    };
    // The rocket, fired east down the range.
    take("rpg7");
    play(sim, me, 2, { aimAngle: 0, aimDist: 10, buttons: BUTTON.Fire });
    play(sim, me, 2, { aimAngle: 0, aimDist: 10 });
    expect(st(sim).progress).toBe(1);
    // Thrown, as far east: the pearl, the molotov, then the freeze grenade (its frost well away from where the player goes next).
    for (const item of ["void-pearl", "molotov", "freeze-grenade"]) {
      take(item);
      play(sim, me, ticks(0.5), { aimAngle: 0, aimDist: 10, buttons: BUTTON.Fire });
      play(sim, me, 2, { aimAngle: 0, aimDist: 10 });
    }
    expect([st(sim).progress, lessonId(sim)]).toEqual([4, "yard-armoury"]);
    // The saw, on the 5 m target from a pace off.
    take("chainsaw");
    goTo(sim, me, 9.5, 38.6);
    for (let i = 0; i < ticks(3) && lessonId(sim) === "yard-armoury"; i++) play(sim, me, 1, { aimAngle: -Math.PI / 2, aimDist: 1, buttons: BUTTON.Fire });
    expect(lessonId(sim)).toBe("yard-cheats");
  });

  test("the cheats: the panel's key on the card, met once one of its cheats is on — not by another rule", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-cheats");
    expect(lessonOf(st(sim))!.keys).toEqual([{ keys: ["panel"], label: "Cheats" }]);
    sim.dispatch({ type: "setRules", rules: { friendlyFire: true } });
    play(sim, me, 2);
    expect(lessonId(sim)).toBe("yard-cheats");
    sim.dispatch({ type: "setRules", rules: { godMode: true } });
    play(sim, me, 2);
    expect(lessonId(sim)).toBe("yard-fight");
  });

  test("the last lesson met holds play, and the course says it ended", () => {
    const { sim, me } = tutorial();
    skipTo(sim, me, "yard-fight");
    expect(st(sim).bots.length).toBe(2);
    // (Past their spawn's protection.)
    play(sim, me, ticks(3.5));
    expect(st(sim).progress).toBe(0);
    for (const id of st(sim).bots) {
      const bot = sim.state.soldiers.find((s) => s.id === id)!;
      expect([bot.team, bot.isBot, bot.alive]).toEqual([TUTORIAL_SIDE.Enemy, true, true]);
      applyDamage(sim, id, blow({ damage: 500, attackerId: me.id, source: "carbine" }));
    }
    const log = runTicks(sim, 2, () => new Map([[me.id, cmd()]]));
    expect(st(sim).phase).toBe(TUTORIAL_PHASE.Done);
    expect(isFrozen(sim)).toBe(true);
    expect(log.filter((e) => e.type === "mode").map((e) => (e as { what: string }).what)).toEqual(["end"]);
  });
});

/** Lesson `id` begun out of turn (what it lays out laid out, its enemies in), and a tick for it. */
function skipTo(sim: Sim, me: Soldier, id: string): void {
  goToLesson(sim, st(sim), lessonsOf(st(sim).course).findIndex((l) => l.id === id));
  play(sim, me, 1);
  expect(lessonId(sim)).toBe(id);
}
