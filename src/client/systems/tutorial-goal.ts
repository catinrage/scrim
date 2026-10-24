/**
 * The Tutorial's goal in the world (client/systems/goal-beacon.ts): a beacon where the lesson in hand is done, while
 * it has a marker (sim/tutorial/types.ts `LessonDef.marker`); a burst there once the lesson is met. Its word and how
 * far it is stay the HUD's (ui/watch-marks.ts), with the arrow to it at the screen's edge.
 *
 * Nothing in another mode. Registers `__scrim.ext.tutorialGoal` (the shot harness): `where()` — the beacon's spot.
 */
import { courseOn, lessonOf, tutorialOf } from "../../sim/tutorial/course";
import { registerDebug } from "../debug-ext";
import type { ClientSystem } from "../system";
import { GoalBeacon } from "./goal-beacon";

export function tutorialGoalSystem(): ClientSystem {
  const beacon = new GoalBeacon();
  /** The lesson last seen in hand (−1: none). */
  let step = -1;
  return {
    name: "tutorial-goal",
    attach(ctx) {
      const off = ctx.sim.events.on("reset", () => {
        beacon.clear();
        step = -1;
      });
      const unreg = registerDebug("tutorialGoal", { where: () => beacon.where });
      return [off, unreg];
    },
    update(ctx, frame) {
      const st = tutorialOf(ctx.sim.state);
      const lesson = st && courseOn(st) ? lessonOf(st) : undefined;
      const m = lesson?.marker;
      // Met: the course moved on past the lesson it marked (a skip back is no meeting).
      const met = !!st && step >= 0 && st.step > step;
      beacon.set(ctx.glow, m ? { x: m.x, y: m.y, z: ctx.sim.map.groundAt(m.x, m.y) } : null, met);
      step = st ? st.step : -1;
      beacon.update(ctx.glow, frame.realDt);
    },
    draw(ctx, _frame, out) {
      if (beacon.draw(ctx.glow)) out.lights.add(beacon.light);
    },
    dispose() {
      beacon.clear();
    },
  };
}
