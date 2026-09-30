/**
 * The portal gun on the client: the windows a frame asks for
 * (client/sub-views.ts) and what the FrameBuilder makes of them — a live
 * view round the other end of a linked pair, its camera over that end's
 * window, its fog of war's eye at that end's peek point, the portal it looks
 * out of left out; a lone portal's window swirling with no view — and the
 * move keys held through a portal staying turned (client/portal-steer.ts).
 */
import { describe, expect, test } from "bun:test";
import { PortalSteer } from "../src/client/portal-steer";
import { MAX_WINDOWS, SubViews, type WindowRequest } from "../src/client/sub-views";
import { DUST_YARD } from "../src/maps/dust-yard";
import type { Command } from "../src/sim/command";
import { PEEK } from "../src/sim/portals/sight";
import { headlessGame } from "./game-fixtures";
import { openPortal } from "./portal-fixtures";

const fill = (live: boolean, camX: number, camY: number) => (w: WindowRequest) => {
  w.live = live;
  w.camX = camX;
  w.camY = camY;
  w.viewHeight = 4;
};

describe("SubViews", () => {
  test("a live window keeps the floor its view shows (grown by the margin); one that swirls keeps none", () => {
    const v = new SubViews();
    v.add(fill(true, 10, 10), 1);
    v.add(fill(false, 30, 30), 1);
    expect(v.windows).toHaveLength(2);
    expect(v.rects).toEqual([{ x0: 7, y0: 7, x1: 13, y1: 13 }]);
    expect(v.near(13.5, 10, 0.6)).toBe(true);
    expect(v.near(13.5, 10, 0.4)).toBe(false);
    expect(v.near(30, 30, 1)).toBe(false);
    v.clear();
    expect(v.windows).toHaveLength(0);
    expect(v.near(10, 10, 1)).toBe(false);
  });
});

describe("PortalSteer", () => {
  const cmd = (moveX: number, moveY: number): Command => ({ moveX, moveY }) as Command;

  test("the keys held through turn with the pair's turn until they change", () => {
    const s = new PortalSteer();
    // Into a north wall (moving +y on screen is south: W is −y), out of one facing east: W walks east.
    s.through(Math.PI / 2, 0, -1);
    const turned = s.apply(cmd(0, -1));
    expect(turned.moveX).toBeCloseTo(1, 9);
    expect(turned.moveY).toBeCloseTo(0, 9);
    // Another key: the screen's directions are back, for good.
    expect(s.apply(cmd(1, -1))).toEqual(cmd(1, -1));
    expect(s.apply(cmd(0, -1))).toEqual(cmd(0, -1));
  });

  test("standing still through a portal turns nothing; a second portal on the way adds its turn", () => {
    const s = new PortalSteer();
    s.through(Math.PI / 2, 0, 0);
    expect(s.apply(cmd(0, -1))).toEqual(cmd(0, -1));
    s.through(Math.PI / 2, 1, 0);
    s.through(Math.PI / 2, 1, 0);
    const back = s.apply(cmd(1, 0));
    expect(back.moveX).toBeCloseTo(-1, 9);
    expect(back.moveY).toBeCloseTo(0, 9);
    s.clear();
    expect(s.apply(cmd(1, 0))).toEqual(cmd(1, 0));
  });
});

/** Dust Yard with the scenario's pair of the local player's: blue on the south building's north face, orange on the west block's east face. */
function yardWithPortals(both: boolean) {
  const { game, renderer } = headlessGame({ map: DUST_YARD, bots: [0, 0], settings: { botsAi: false, fogOfWar: false } });
  const me = game.localId;
  const blue = openPortal(game.sim, me, 0, 20.5, 27, 0, -1, 17, 24);
  const orange = both ? openPortal(game.sim, me, 1, 12, 14.5, 1, 0, 13, 16) : null;
  game.teleport(18.5, 21.5);
  game.cameraOverride = { x: 16.5, y: 20.5, viewHeight: 15 };
  game.advance(1 / 60);
  return { frame: renderer.frames.at(-1)!, blue, orange };
}

describe("the windows a frame draws", () => {
  test("a linked pair on screen: each end's window is a live view round the other end, leaving that end out", () => {
    const { frame, blue, orange } = yardWithPortals(true);
    const windows = frame.windows ?? [];
    expect(windows).toHaveLength(2);
    expect(windows.length).toBeLessThanOrEqual(MAX_WINDOWS);
    for (const w of windows) {
      const near = w.x === blue.x && w.y === blue.y ? blue : orange!;
      const far = near === blue ? orange! : blue;
      expect([w.fromX, w.fromY, w.fromNx, w.fromNy]).toEqual([far.x, far.y, far.nx, far.ny]);
      const v = w.view!;
      expect(v).toBeDefined();
      // Its camera over the far end's window, its eye where the far end looks out, the far end itself left out.
      expect(v.camera.x).toBeCloseTo(far.x + far.nx * (near.reach / 2), 9);
      expect(v.camera.y).toBeCloseTo(far.y + far.ny * (near.reach / 2), 9);
      expect(v.fog.eyeX).toBeCloseTo(far.x + far.nx * PEEK, 9);
      expect(v.fog.eyeY).toBeCloseTo(far.y + far.ny * PEEK, 9);
      expect(v.hide).toBe(far.id);
      expect(v.windows).toBeUndefined();
    }
    // The portals' own draws carry their entities, so a view can leave one out.
    const ids = frame.entities.filter((e) => e.shader === "portal").map((e) => e.entityId);
    expect(ids.sort()).toEqual([blue.id, orange!.id].sort());
  });

  test("a lone portal's window swirls: no view of its own", () => {
    const { frame } = yardWithPortals(false);
    const windows = frame.windows ?? [];
    expect(windows).toHaveLength(1);
    expect(windows[0]!.view).toBeUndefined();
    expect(windows[0]!.shows).toBe(0);
  });
});
