/**
 * The soldiers' fade in and out of the fog of war (client/systems/soldiers.ts) never shows what the eye cannot see: a
 * body is judged at once the first time it is shown and again as it respawns — an enemy added or respawned out of
 * sight starts hidden, with no frame of it fading out there — and only then does the fade follow it.
 */
import { describe, expect, test } from "bun:test";
import { FrameBuilder } from "../src/client/frame-builder";
import { createPost } from "../src/client/post";
import { soldierSystem } from "../src/client/systems/soldiers";
import { harness, type Harness } from "./effects-fixtures";

/** The test yard's walled room (hidden from the yard) and a spot in the open, in plain view of the eye. */
const ROOM = { x: 30.5, y: 4.5 } as const;
const OPEN = { x: 24.5, y: 12.5 } as const;
const EYE = { x: 20.5, y: 12.5 } as const;

/** The soldier system over the effects harness, the fog of war on; `frame` runs one rendered frame. */
function yard(): { h: Harness; frame(): void; drawnAt(p: { x: number; y: number }): boolean } {
  const h = harness({ fog: true });
  const sys = soldierSystem();
  sys.attach?.(h.ctx);
  Object.assign(h.ctx.sim.soldier(h.ctx.localId)!, EYE);
  const builder = new FrameBuilder(createPost());
  const frame = () => {
    h.tick(1 / 60);
    sys.update?.(h.ctx, h.frame(1 / 60));
  };
  const drawnAt = (p: { x: number; y: number }) =>
    builder
      .build(h.ctx, h.frame(0), [sys])
      .entities.filter((e) => e.shader === "soldier")
      .some((e) => Math.hypot(e.params[0]! - p.x, e.params[1]! - p.y) < 0.3);
  return { h, frame, drawnAt };
}

describe("a soldier the eye cannot see starts hidden", () => {
  test("a newly added enemy out of sight is never drawn; one in sight is, at once", () => {
    const { h, frame, drawnAt } = yard();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(them, ROOM);
    frame();
    expect(h.ctx.visibility.canSeeSoldier(ROOM.x, ROOM.y)).toBe(false);
    expect(drawnAt(ROOM)).toBe(false);
    expect(drawnAt(EYE)).toBe(true);
    // Another enemy joins in plain view: drawn on its first frame.
    const other = h.ctx.sim.addSoldier({ name: "other", team: 1, isBot: true, x: OPEN.x, y: OPEN.y });
    frame();
    expect(h.ctx.visibility.canSeeSoldier(other.x, other.y)).toBe(true);
    expect(drawnAt(OPEN)).toBe(true);
  });

  test("an enemy in plain view that respawns out of sight is hidden at once: its fade does not follow it there", () => {
    const { h, frame, drawnAt } = yard();
    const them = h.ctx.sim.state.soldiers.find((s) => s.isBot)!;
    Object.assign(them, OPEN);
    for (let i = 0; i < 20; i++) frame();
    expect(drawnAt(OPEN)).toBe(true);
    Object.assign(them, ROOM);
    h.emit("spawn", { soldierId: them.id, team: them.team, x: ROOM.x, y: ROOM.y, angle: 0 });
    frame();
    expect(drawnAt(ROOM)).toBe(false);
    expect(drawnAt(OPEN)).toBe(false);
    // Stepping out of the room into view, it fades in as before: drawn from its first frame in sight.
    Object.assign(them, OPEN);
    frame();
    expect(drawnAt(OPEN)).toBe(true);
  });
});
