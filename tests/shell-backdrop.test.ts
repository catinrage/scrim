/**
 * The shell's live backdrop (client/backdrop, client/looks/backdrops.ts): the
 * camera's loop, the definitions' sanity (every game's backdrop exists, every
 * guard's beat is walkable), the match nobody plays, the guards on their
 * beats, and the director's camera, hour, weather and cuts.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { backdropOptions, BackdropDirector, DIRECTOR, hoursBetween } from "../src/client/backdrop/director";
import { CameraLoop } from "../src/client/backdrop/path";
import { SENTRY } from "../src/client/backdrop/sentries";
import { BACKDROPS, MENU_STAGE, type BackdropDef, type StageDef } from "../src/client/looks/backdrops";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { RING } from "../src/client/rig/draw";
import { LAMP_LIGHT } from "../src/client/rig/lamp-light";
import { DEFAULT_SETTINGS } from "../src/client/settings";
import { mapById } from "../src/maps";
import { GameMap } from "../src/sim/game-map";
import { parseMap } from "../src/sim/map-parser";
import { lampBeam, lampBeam0, shiningLamp } from "../src/sim/lamp";
import { gamesToEnd } from "./game-fixtures";

/** The games a test makes end with it. */
const games = gamesToEnd();
afterEach(() => games.end());

const stageGame = (stage: StageDef = MENU_STAGE) => games.make(backdropOptions(stage, DEFAULT_SETTINGS));

/** Run `seconds` of frames at 30 a second, the director first each frame (as the shell's system does). */
function play(game: ReturnType<typeof stageGame>["game"], director: BackdropDirector, seconds: number, render = false): void {
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    director.update(1 / 30, 1 / 30);
    game.advance(1 / 30, render);
  }
}

describe("the camera's loop", () => {
  test("goes smoothly through its points and comes back to the first", () => {
    const loop = new CameraLoop([
      [10, 10],
      [14, 10],
      [14, 13],
      [10, 13],
    ]);
    expect(loop.length).toBeGreaterThan(14);
    expect(loop.length).toBeLessThan(18);
    const p = { x: 0, y: 0 };
    expect(loop.point(0, p)).toEqual({ x: 10, y: 10 });
    const start = { ...loop.point(loop.length, p) };
    expect(start.x).toBeCloseTo(10, 6);
    expect(start.y).toBeCloseTo(10, 6);
    // No jump anywhere along it: a step of 5 cm moves the camera about 5 cm.
    let last = { ...loop.point(0, p) };
    for (let d = 0.05; d < loop.length * 2; d += 0.05) {
      const q = loop.point(d, p);
      expect(Math.hypot(q.x - last.x, q.y - last.y)).toBeLessThan(0.08);
      last = { ...q };
    }
    // Round and round, and backwards too.
    expect(loop.point(loop.length * 3 + 1, p).x).toBeCloseTo(loop.point(1, { x: 0, y: 0 }).x, 6);
    expect(loop.point(-1, p).y).toBeCloseTo(loop.point(loop.length - 1, { x: 0, y: 0 }).y, 6);
  });

  test("a single point is a camera that stands", () => {
    const loop = new CameraLoop([[7.5, 3]]);
    expect(loop.length).toBe(0);
    expect(loop.point(123, { x: 0, y: 0 })).toEqual({ x: 7.5, y: 3 });
    expect(() => new CameraLoop([])).toThrow("at least one point");
  });
});

describe("the backdrops' definitions", () => {
  test("every game the menu lists names a backdrop that exists; the stage's is on the stage's map", () => {
    for (const hud of Object.values(MODE_HUDS)) if (hud.menu) expect({ mode: hud.id, known: BACKDROPS[hud.menu.backdrop]?.id }).toEqual({ mode: hud.id, known: hud.menu.backdrop });
    expect(BACKDROPS[MENU_STAGE.backdrop]?.map).toBe(MENU_STAGE.map);
    for (const [id, def] of Object.entries(BACKDROPS)) expect(def.id).toBe(id);
  });

  test("every backdrop looks at its own map: the loop inside it, a view the settings allow", () => {
    for (const def of Object.values(BACKDROPS)) {
      const map = parseMap(mapById(def.map));
      const loop = new CameraLoop(def.path);
      const p = { x: 0, y: 0 };
      for (let d = 0; d <= loop.length; d += 0.25) {
        loop.point(d, p);
        // The view's top and bottom stay on the map (its sides may run past a narrow one).
        expect({ id: def.id, inside: p.x > 0 && p.x < map.w && p.y - def.viewHeight / 2 >= 0 && p.y + def.viewHeight / 2 <= map.h }).toEqual({ id: def.id, inside: true });
      }
      expect(def.viewHeight).toBeGreaterThanOrEqual(9);
      expect(def.viewHeight).toBeLessThanOrEqual(26);
      expect(def.height).toBeGreaterThanOrEqual(12);
      expect(def.height).toBeLessThanOrEqual(34);
      expect(def.speed).toBeGreaterThan(0);
      expect(def.speed).toBeLessThan(1);
    }
  });

  test("every guard's beat is straight legs over floor a soldier can stand on", () => {
    const map = new GameMap(parseMap(mapById(MENU_STAGE.map)));
    for (const post of MENU_STAGE.guards) {
      expect(post.beat.length).toBeGreaterThan(0);
      for (let i = 0; i < post.beat.length; i++) {
        const [x0, y0] = post.beat[i]!;
        const [x1, y1] = post.beat[Math.min(post.beat.length - 1, i + 1)]!;
        const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.2));
        for (let k = 0; k <= steps; k++) {
          const x = x0 + ((x1 - x0) * k) / steps;
          const y = y0 + ((y1 - y0) * k) / steps;
          // A body's width either side of the line, too.
          for (const [ox, oy] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]] as const) {
            expect({ x, y, solid: map.isSolid(Math.floor(x + ox), Math.floor(y + oy)) }).toEqual({ x, y, solid: false });
          }
        }
      }
    }
  });
});

describe("the match behind the menu", () => {
  test("its options: nobody plays, no roster, the stage's hour and weather, the player's own volumes and quality", () => {
    const o = backdropOptions(MENU_STAGE, { ...DEFAULT_SETTINGS, volumeMaster: 0.3, graphicsQuality: "low" });
    expect(o.backdrop).toBe(true);
    expect(o.bots).toEqual([]);
    expect(o.map?.id).toBe(MENU_STAGE.map);
    expect(o.spawnProtection).toBe(0);
    expect(o.settings).toMatchObject({ timeOfDay: MENU_STAGE.hour, weather: MENU_STAGE.weather, weatherIntensity: MENU_STAGE.weatherIntensity, volumeMaster: 0.3, graphicsQuality: "low", botsAi: false });
  });

  test("a backdrop game has no local player: no fog of war, and it runs and draws", () => {
    const { game, renderer } = stageGame();
    expect(game.backdrop).toBe(true);
    expect([game.localId, game.homeId]).toEqual([-1, -1]);
    expect(game.sim.state.soldiers).toHaveLength(0);
    const director = new BackdropDirector(game, MENU_STAGE);
    play(game, director, 2, true);
    expect(game.halted).toBe(false);
    expect(renderer.frames.length).toBe(60);
    const frame = renderer.frames.at(-1)!;
    expect(frame.fog.enabled).toBe(0);
    expect(game.visibility.enabled).toBe(false);
    // The air's haze is measured from where the camera looks (not from the map's corner, where an unset eye would be).
    expect([frame.fog.eyeX, frame.fog.eyeY]).toEqual([frame.camera.x, frame.camera.y]);
    expect(frame.fog.eyeX).toBeGreaterThan(20);
  });

  test("a game that is played is as it was: the player joins, and it is no backdrop", () => {
    const { game } = games.make({ map: mapById(MENU_STAGE.map) });
    expect(game.backdrop).toBe(false);
    expect(game.sim.soldier(game.localId)?.name).toBe("Player");
  });

  test("the guards join at their posts, walk their beats at a stroll and put their lights on after dark; the standing ones stand", () => {
    const { game } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE);
    const guards = director.guards.map((id) => game.sim.soldier(id)!);
    expect(guards).toHaveLength(MENU_STAGE.guards.length);
    guards.forEach((s, i) => {
      const [x, y] = MENU_STAGE.guards[i]!.beat[0]!;
      expect({ x: s.x, y: s.y, team: s.team, bot: s.isBot }).toEqual({ x, y, team: 0, bot: true });
    });
    const far = guards.map(() => 0);
    let fastest = 0;
    // Long enough for each walker to have waited its first wait and walked a good way down its beat.
    for (let t = 0; t < 14; t++) {
      play(game, director, 1);
      guards.forEach((s, i) => {
        const [x, y] = MENU_STAGE.guards[i]!.beat[0]!;
        far[i] = Math.max(far[i]!, Math.hypot(s.x - x, s.y - y));
        fastest = Math.max(fastest, Math.hypot(s.vx, s.vy));
        // On the line of its beat: never more than a step off it.
        const post = MENU_STAGE.guards[i]!;
        const [bx, by] = post.beat[post.beat.length - 1]!;
        const len = Math.hypot(bx - x, by - y);
        const off = len > 0 ? Math.abs((s.x - x) * (by - y) - (s.y - y) * (bx - x)) / len : Math.hypot(s.x - x, s.y - y);
        expect(off).toBeLessThan(0.3);
      });
    }
    MENU_STAGE.guards.forEach((post, i) => {
      if (post.beat.length > 1) expect(far[i]).toBeGreaterThan(3);
      else expect(far[i]).toBeLessThan(0.05);
    });
    // A stroll, not a run; everyone alive and lit.
    expect(fastest).toBeGreaterThan(0.8);
    expect(fastest).toBeLessThan(2.6);
    expect(guards.every((s) => s.alive && s.flashlight && s.hp === guards[0]!.hp)).toBe(true);
    expect(SENTRY.pace).toBeLessThanOrEqual(1);
  });

  test("the backdrop's guards cast shadows without the tactical ground ring beneath their feet", () => {
    const { game, renderer } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE);
    play(game, director, 0.5, true);
    const frame = renderer.frames.at(-1)!;
    const shadows = frame.entities.filter((e) => e.shader === "soldier-shadow");
    expect(shadows.length).toBeGreaterThan(0);
    // uP[0].w is the ring kind (RING.None = 0) while shadows still draw.
    expect(shadows.every((e) => e.params[3] === RING.None)).toBe(true);
  });
});

describe("the director", () => {
  test("the camera drifts along the shown backdrop's loop, pinned at its heights, and leans a little toward the pointer", () => {
    const { game } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE);
    const def = BACKDROPS[MENU_STAGE.backdrop]!;
    const at = () => ({ ...game.camera.view() });
    const first = at();
    expect([first.x, first.y, first.viewHeight, first.height]).toEqual([def.path[0]![0], def.path[0]![1], def.viewHeight, def.height]);
    play(game, director, 10);
    const later = at();
    const moved = Math.hypot(later.x - first.x, later.y - first.y);
    expect(moved).toBeGreaterThan(def.speed * 10 * 0.6);
    expect(moved).toBeLessThan(def.speed * 10 * 1.05);
    // The camera underneath follows the same point (the listener, the lamps' culling).
    expect(Math.hypot(game.camera.x - later.x, game.camera.y - later.y)).toBeLessThan(6);
    // Leaning: toward the pointer, by no more than the lean.
    const still = new BackdropDirector(stageGame().game, MENU_STAGE, false);
    const base = { ...still.readout() };
    still.lean(1, -1);
    for (let i = 0; i < 300; i++) still.update(1 / 30, 1 / 30);
    expect(still.readout().x).toBe(base.x);
    director.lean(5, 5);
    const before = at();
    for (let i = 0; i < 2; i++) director.update(0, 0);
    expect(at()).toEqual(before);
    const noLean = new BackdropDirector(stageGame().game, { ...MENU_STAGE, backdrop: "test-still" }, true, (id) => (id === "test-still" ? { ...def, id, path: [[30, 12]], speed: 0.3 } : undefined));
    noLean.lean(1, -1);
    for (let i = 0; i < 300; i++) noLean.update(1 / 30, 1 / 30);
    expect(noLean.readout().x).toBeCloseTo(30 + DIRECTOR.leanX, 2);
    expect(noLean.readout().y).toBeCloseTo(12 - DIRECTOR.leanY, 2);
  });

  test("the player prefers reduced motion: the camera stands", () => {
    const { game } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE, false);
    const first = { ...game.camera.view() };
    director.lean(1, 1);
    play(game, director, 5);
    expect(game.camera.view()).toEqual(first);
    // Asked for while the menu is up (Settings › Accessibility › Reduce motion, off again): it travels from where it
    // stood; on again, it stands where it has got to.
    director.setMotion(true);
    play(game, director, 2);
    const moved = { ...game.camera.view() };
    expect(moved).not.toEqual(first);
    director.setMotion(false);
    play(game, director, 2);
    expect(game.camera.view()).toEqual(moved);
  });

  test("a scene asked for is one action: the sim eases the hour the short way round the clock; the weather is set; null goes back to the stage's", () => {
    const { game } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE);
    const hours = () => game.authority.actionLog.filter((l) => l.action.type === "setTimeOfDay");
    expect(game.settings.timeOfDay).toBe(MENU_STAGE.hour);
    expect(game.weather.ground.wet).toBe(MENU_STAGE.ground.wet);
    play(game, director, 1);
    expect(hours()).toHaveLength(0);
    director.preview({ hour: 2, weather: "snow", weatherIntensity: 0.8 });
    expect([game.settings.weather, game.settings.weatherIntensity]).toEqual(["snow", 0.8]);
    // The sim was asked once, with the ease; nothing has moved before its next tick.
    expect(hours().map((l) => l.action)).toEqual([{ type: "setTimeOfDay", hour: 2, ease: DIRECTOR.hourRate }]);
    expect(game.settings.timeOfDay).toBe(MENU_STAGE.hour);
    play(game, director, 0.2);
    // On past midnight (dusk → 2 is the shorter way forward), not back through the afternoon: the settings show
    // the sim's hour as it turns (as each frame begins: a frame behind its own ticks).
    expect(MENU_STAGE.hour).toBeGreaterThan(14);
    expect(game.settings.timeOfDay).toBeGreaterThan(MENU_STAGE.hour);
    expect(game.settings.timeOfDay).toBeLessThanOrEqual(game.sim.state.env!.hour);
    expect(game.sim.state.env!.hour).toBeLessThan(24);
    play(game, director, 6);
    expect(game.settings.timeOfDay).toBe(2);
    expect(director.readout()).toMatchObject({ hour: 2, weather: "snow", map: "Dust Yard", guards: MENU_STAGE.guards.length });
    // All of those frames, and still the one action: the director asks again only for another hour.
    director.preview({ hour: 2, weather: "rain", weatherIntensity: 0.5 });
    expect(hours()).toHaveLength(1);
    director.preview(null);
    expect(hours()).toHaveLength(2);
    play(game, director, 6);
    expect([game.settings.timeOfDay, game.settings.weather, game.settings.weatherIntensity]).toEqual([MENU_STAGE.hour, MENU_STAGE.weather, MENU_STAGE.weatherIntensity]);
    expect(hours()).toHaveLength(2);
    expect([hoursBetween(23, 1), hoursBetween(1, 23), hoursBetween(19.4, 18), hoursBetween(5, 5)]).toEqual([2, -2, -1.3999999999999986, 0]);
  });

  test("another backdrop of the stage's map is cut to through a dip to black; an unknown one, or another map's, is refused", () => {
    const { game } = stageGame();
    const director = new BackdropDirector(game, MENU_STAGE);
    play(game, director, 3);
    expect(game.fade.active).toBe(false);
    const east = BACKDROPS["yard-east"]!;
    expect(director.show(east.id)).toBe(true);
    expect(director.shown).toBe(east.id);
    expect(game.fade.active).toBe(true);
    const v = game.camera.view();
    expect([v.x, v.y, v.viewHeight, v.height]).toEqual([east.path[0]![0], east.path[0]![1], east.viewHeight, east.height]);
    expect([game.camera.x, game.camera.y]).toEqual([v.x, v.y]);
    expect(director.show("no-such-backdrop")).toBe(false);
    const elsewhere: BackdropDef = { ...east, id: "test-elsewhere", map: "dust-valley" };
    const picky = new BackdropDirector(stageGame().game, MENU_STAGE, true, (id) => (id === elsewhere.id ? elsewhere : BACKDROPS[id]));
    expect(picky.show(elsewhere.id)).toBe(false);
    expect(picky.shown).toBe(MENU_STAGE.backdrop);
    // The one shown already: nothing to cut to.
    expect(picky.show(MENU_STAGE.backdrop)).toBe(true);
    expect(() => new BackdropDirector(stageGame().game, { ...MENU_STAGE, backdrop: "no-such-backdrop" })).toThrow("is not a backdrop");
  });
});

describe("the menu's lights are a match's", () => {
  test("each guard's lamp is the match's light from its shoulder (its shaft in the stage's mist is any beam's: tests/weather-mist.test.ts)", () => {
    const { game, renderer } = games.make(backdropOptions(MENU_STAGE, DEFAULT_SETTINGS));
    const director = new BackdropDirector(game, MENU_STAGE, false);
    play(game, director, 2, true);
    const guards = director.guards.map((id) => game.sim.soldier(id)!);
    expect(guards.length).toBe(MENU_STAGE.guards.length);
    expect(guards.every((s) => s.flashlight)).toBe(true);
    const lights = renderer.frames.at(-1)!.lights;
    const beam = lampBeam0();
    for (const s of guards) {
      lampBeam(s, shiningLamp(s)!, beam);
      // Its light as the sim shines it, drawn from the lens on its shoulder: at the lamp's height, its cone, its reach,
      // its strength — the match's (client/rig/lamp-light.ts).
      const l = lights.find((l) => l.coneInner === beam.ci && Math.hypot(l.x - beam.x, l.y - beam.y) < 0.3);
      expect(l).toBeDefined();
      expect([l!.z, l!.coneOuter, l!.radius]).toEqual([beam.z, beam.co, beam.range]);
      expect([...l!.color]).toEqual(LAMP_LIGHT.color.map((c) => c * beam.power));
    }
  });
});
