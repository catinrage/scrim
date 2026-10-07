/**
 * Spectating on the client (client/systems/spectate.ts, client/dead-watch.ts, client/free-camera.ts,
 * ui/spectate-bar.ts): the controls as CS's — the left button the next player, the right the one before, Space the
 * free camera and back, the move keys moving it, Shift faster, the wheel zooming it within the match's limits —,
 * each its own binding; the server told what the player asks, and its replica holding that view; nobody to watch
 * holding the camera on the fallen body, the screen darkened where the next round is waited for (not a respawn's
 * wait); Space the respawn's once it is ready, never both at one press; the bar's print.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { CommandSampler } from "../src/client/controls";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FREE, FreeCamera } from "../src/client/free-camera";
import { WAIT_DARK, WAITING } from "../src/client/systems/spectate";
import { zoomLimit } from "../src/client/view-box";
import { CONTEXT, conflictsOf, DEFAULT_BINDINGS } from "../src/core/bindings";
import type { InputSource } from "../src/core/input";
import { BUTTON } from "../src/sim/command";
import type { MatchServer } from "../src/server/match-server";
import { SPECTATE } from "../src/sim/perception/watch";
import { DEFAULT_RULES } from "../src/sim/state";
import { STRIKE_PHASE, STRIKE_PRACTICE_MODE } from "../src/sim/strike/types";
import { keyOf, spectateMarkup, type SpectateModel } from "../src/ui/spectate-bar";
import { gamesToEnd } from "./game-fixtures";
import { kill, QUICK, strike, STRIKE_YARD_DEF } from "./strike-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

interface Watched {
  watched: number;
  free: boolean;
  mates: number[];
  rule: number;
}
const watch = (): Watched => (DEBUG_EXT.spectate!.state as unknown as () => Watched)();

/** A game of Strike's practice on the yard, two a side, the player down once the round is live; `rules` the match's. */
function downIn(rules: Record<string, number | boolean>, filtered = false) {
  const made = games.make({ map: STRIKE_YARD_DEF, mode: STRIKE_PRACTICE_MODE, modeOptions: { ...QUICK, roundTime: 60 }, bots: [2, 2], settings: { botsAi: false }, rules, filtered });
  const { game } = made;
  const truth = game.authority;
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) game.advance(1 / 60, false);
  };
  while (strike(truth).phase !== STRIKE_PHASE.Live) frames(1);
  frames(2);
  const me = truth.soldier(game.localId)!;
  // Everyone stands apart, so the camera's place says whom it follows.
  truth.state.soldiers.forEach((s, i) => ([s.x, s.y] = [4.5 + i * 6, s.team === me.team ? 2.5 : 8.5]));
  kill(truth, me);
  frames(3);
  const press = (...actions: Parameters<typeof made.input.pressedNow.add>[0][]): void => {
    for (const a of actions) made.input.pressedNow.add(a);
    frames(1);
  };
  const server = (game.driver as unknown as { server: MatchServer }).server;
  return { ...made, truth, me, frames, press, seat: () => server.joined[0]! };
}

describe("the controls, as CS's", () => {
  test("their own bindings, sharing play's keys without a clash: the buttons, Space, Shift", () => {
    expect([DEFAULT_BINDINGS.spectateNext, DEFAULT_BINDINGS.spectatePrev, DEFAULT_BINDINGS.spectateMode, DEFAULT_BINDINGS.spectateFast]).toEqual(["Mouse1 Pad7", "Mouse2 Pad6", "Space Pad3", "ShiftLeft ShiftRight Pad10"]);
    expect([CONTEXT.spectateNext, CONTEXT.fire]).toEqual(["spectate", undefined]);
    // Fire and the next player share the left button; rebinding either asks nothing of the other.
    expect([conflictsOf(DEFAULT_BINDINGS, "fire", "Mouse1"), conflictsOf(DEFAULT_BINDINGS, "spectateNext", "Mouse1"), conflictsOf(DEFAULT_BINDINGS, "spectatePrev", "Mouse1")]).toEqual([[], [], ["spectateNext"]]);
  });

  test("Everyone: the left button the next player, either side, the right the one before, round the ends; the server told each", () => {
    const { truth, me, press, seat, game } = downIn({ spectate: SPECTATE.Everyone });
    const others = truth.state.soldiers.filter((s) => s.id !== me.id).map((s) => s.id);
    expect(watch()).toMatchObject({ watched: others[0], free: false, mates: others, rule: SPECTATE.Everyone });
    expect(seat().watch).toEqual({ follow: others[0]!, free: false });
    press("spectateNext");
    expect(watch().watched).toBe(others[1]!);
    press("spectatePrev");
    press("spectatePrev");
    expect(watch().watched).toBe(others.at(-1)!);
    expect(seat().watch).toEqual({ follow: others.at(-1)!, free: false });
    // The camera on the one watched.
    const s = truth.soldier(others.at(-1)!)!;
    expect(game.camera.follow).toEqual({ x: s.x, y: s.y });
    // (Fire's own button, pressed, is no spectator's key.)
    press("fire");
    expect(watch().watched).toBe(others.at(-1)!);
  });

  test("Space: follow → free camera → follow; the move keys move it, Shift faster, the wheel zooms within the match's 16:9 box", () => {
    const { press, frames, input, game, seat } = downIn({ spectate: SPECTATE.Everyone, freeCamera: true });
    const first = watch().watched;
    press("spectateMode");
    expect([watch().free, seat().watch]).toEqual([true, { follow: first, free: true }]);
    const spot = game.camera.follow!;
    const x0 = spot.x;
    input.move = { x: 1, y: 0 };
    frames(30);
    const slow = spot.x - x0;
    input.down.add("spectateFast");
    frames(30);
    const fast = spot.x - x0 - slow;
    input.down.delete("spectateFast");
    input.move = { x: 0, y: 0 };
    expect(slow).toBeGreaterThan(0.5);
    expect(fast / slow).toBeCloseTo(FREE.fast, 0);
    // Out as far as the wheel goes: no more than the match's screen while its fog is on (D26); in as near as it lets.
    for (let i = 0; i < 20; i++) press("next");
    expect(game.camera.baseViewHeight).toBe(zoomLimit(game.sim.rules));
    for (let i = 0; i < 40; i++) press("prev");
    expect(game.camera.baseViewHeight).toBe(FREE.least);
    // Space again: back on the one it followed; the camera follows a soldier again.
    press("spectateMode");
    expect([watch().free, watch().watched, seat().watch]).toEqual([false, first, { follow: first, free: false }]);
    expect(game.camera.follow).not.toBe(spot);
  });

  test("no free camera where the match gives none: Space does nothing", () => {
    const { press } = downIn({ spectate: SPECTATE.Everyone, freeCamera: false });
    const first = watch().watched;
    press("spectateMode");
    expect([watch().free, watch().watched]).toEqual([false, first]);
  });

  test("Team only: the living team mates alone, and the replica holds what the one followed sees", () => {
    const { truth, me, press, game, frames } = downIn({ spectate: SPECTATE.Team, freeCamera: true }, true);
    const mates = truth.state.soldiers.filter((s) => s.id !== me.id && s.team === me.team).map((s) => s.id);
    expect(watch().mates).toEqual(mates);
    press("spectateNext");
    expect(mates).toContain(watch().watched);
    // An enemy in plain sight of the free camera's side, out of the fallen body's: sent once the free camera is taken.
    const foe = truth.state.soldiers.find((s) => s.team !== me.team)!;
    const mate = truth.soldier(mates[0]!)!;
    [foe.x, foe.y] = [mate.x + 3, mate.y];
    frames(3);
    press("spectateMode");
    frames(3);
    expect(game.sim.soldier(foe.id)).toBeDefined();
  });

  test("None: nobody to watch — the camera stays on the fallen body, the screen darkens; alive again, it clears", () => {
    const { game, renderer, frames } = downIn({ spectate: SPECTATE.None, freeCamera: true });
    expect(watch()).toMatchObject({ watched: -1, free: false, mates: [] });
    expect(game.camera.follow).toBeNull();
    frames(60);
    game.advance(1 / 60, true);
    expect(renderer.frames.at(-1)!.post.fade).toBeCloseTo(WAIT_DARK.level, 2);
  });
});

/** A game of Team Deathmatch on the yard, one a side, the player just down: its respawn waits (3 s), Space cuts it short after the fall. */
function downInTdm(rules: Record<string, number | boolean>) {
  const made = games.make({ map: STRIKE_YARD_DEF, mode: "tdm", bots: [1, 1], settings: { botsAi: false }, rules });
  const { game } = made;
  const truth = game.authority;
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) game.advance(1 / 60, false);
  };
  frames(2);
  const me = truth.soldier(game.localId)!;
  kill(truth, me);
  frames(2);
  const press = (...actions: Parameters<typeof made.input.pressedNow.add>[0][]): void => {
    for (const a of actions) made.input.pressedNow.add(a);
    frames(1);
  };
  const server = (game.driver as unknown as { server: MatchServer }).server;
  return { ...made, truth, me, frames, press, seat: () => server.joined[0]! };
}

describe("a respawn's wait", () => {
  test("None in a mode with respawns: the fallen body's view as it was — not darkened, no line —, the respawn prompt's", () => {
    const { game, renderer, frames, me } = downInTdm({ spectate: SPECTATE.None });
    frames(60);
    game.advance(1 / 60, true);
    expect([me.alive, watch().watched, game.camera.follow, renderer.frames.at(-1)!.post.fade]).toEqual([false, -1, null, 0]);
  });

  test("Space: the free camera and back until the respawn is ready, the respawn from then on — never both at one press", () => {
    const { press, frames, seat, me } = downInTdm({ spectate: SPECTATE.Everyone, freeCamera: true });
    // (Space is both actions' key: a press is both pressed.)
    press("respawn", "spectateMode");
    expect([me.alive, watch().free, seat().watch!.free]).toEqual([false, true, true]);
    press("respawn", "spectateMode");
    expect([me.alive, watch().free]).toEqual([false, false]);
    // The fall played: Space is the respawn's now, and the camera stays as it is.
    frames(40);
    press("spectateMode");
    expect([me.alive, watch().free]).toEqual([false, true]);
    press("respawn", "spectateMode");
    expect(me.alive).toBe(true);
  });

  test("the respawn key is the command's only once the respawn is ready", () => {
    const sampler = new CommandSampler();
    const input = { pressed: (a: string) => a === "respawn", isDown: () => false, released: () => false, moveVector: () => ({ x: 0, y: 0 }), aimStick: () => null, mouseX: 0, mouseY: 0, mouseInside: false, viewWidth: 1, viewHeight: 1 } as unknown as InputSource;
    const buttons = (): number => sampler.next(input, { angle: 0, dist: 1 }).buttons;
    sampler.respawnHeld = true;
    sampler.latch(input);
    expect(buttons() & BUTTON.Respawn).toBe(0);
    sampler.respawnHeld = false;
    sampler.latch(input);
    expect(buttons() & BUTTON.Respawn).toBe(BUTTON.Respawn);
  });
});

describe("the free camera", () => {
  test("held to the map; its zoom to the match's limits, the settings' own when the fog is off", () => {
    const cam = new FreeCamera();
    cam.place(5, 5);
    cam.move({ x: -1, y: 1 }, false, 100, 15, 34, 11);
    expect(cam.spot).toEqual({ x: 0, y: 11 });
    const fog = { ...DEFAULT_RULES };
    cam.zoomBy(30);
    expect([cam.viewHeight(15, fog), cam.viewHeight(15, { ...fog, fogOfWar: false })]).toEqual([zoomLimit(fog), zoomLimit(fog)]);
    cam.zoomBy(30);
    expect(cam.viewHeight(15, { ...fog, fogOfWar: false })).toBe(FREE.most);
    cam.zoomBy(-80);
    expect(cam.viewHeight(15, fog)).toBe(FREE.least);
  });
});

describe("the bar", () => {
  const followed: SpectateModel = {
    mode: "follow",
    rule: "Team only",
    followed: { name: "Ada", side: "Raiders", color: "#c66", hp: 74, hpFill: 0.74, armour: 100, weapon: "ak47", weaponName: "AK-47" },
    more: true,
    canFree: false,
    waiting: "",
    respawn: false,
  };

  test("following: whom, its side, the rule; its health, armour and weapon; the keys there are", () => {
    const html = spectateMarkup(followed);
    for (const part of ["Spectating", "Ada", "Raiders", "Team only", ">74<", ">100<", "AK-47", "<kbd>LMB</kbd> Next", "<kbd>RMB</kbd> Previous"]) expect({ part, in: html.includes(part) }).toEqual({ part, in: true });
    expect(html).toContain('style="--team:#c66"');
    expect(html).not.toContain("Free camera");
    // An enemy's armour is its side's: not shown. Nobody else to go to: no next or previous.
    const enemy = spectateMarkup({ ...followed, rule: "Everyone", more: false, canFree: true, followed: { ...followed.followed!, armour: null } });
    expect([enemy.includes("vital--armour"), enemy.includes("Next"), enemy.includes("<kbd>Space</kbd> Free camera")]).toEqual([false, false, true]);
  });

  test("the free camera's keys; nobody to watch, the wait; every key the binding's own, by action", () => {
    const free = spectateMarkup({ ...followed, mode: "free", followed: null, canFree: true });
    for (const part of ["Free camera", "Team only", "<kbd>W A S D</kbd> Move", "<kbd>Shift</kbd> Faster", "Zoom", "<kbd>Space</kbd> Follow"]) expect({ part, in: free.includes(part) }).toEqual({ part, in: true });
    expect(spectateMarkup({ mode: "none", rule: "None", followed: null, more: false, canFree: false, waiting: WAITING, respawn: false })).toBe('<p class="spec-wait">Waiting for the next round</p>');
    // Rebound apart from play's: the next player on J, fire still on the left button.
    const bound = { ...DEFAULT_BINDINGS, spectateNext: "KeyJ", spectateMode: "" };
    expect([keyOf(bound, "spectateNext"), keyOf(bound, "fire"), keyOf(bound, "spectateMode")]).toEqual(["J", "LMB", "—"]);
    expect(spectateMarkup(followed, bound)).toContain("<kbd>J</kbd> Next");
    expect(spectateMarkup({ ...followed, followed: { ...followed.followed!, name: "<b>" } })).toContain("&lt;b&gt;");
  });

  test("the respawn ready: Space says Respawn, and no more what the free camera would do; on keys of their own, both", () => {
    const ready = spectateMarkup({ ...followed, canFree: true, respawn: true });
    expect([ready.includes("<kbd>Space</kbd> Respawn"), ready.includes("Free camera")]).toEqual([true, false]);
    const free = spectateMarkup({ ...followed, mode: "free", followed: null, canFree: true, respawn: true });
    expect([free.includes("<kbd>Space</kbd> Respawn"), free.includes("Follow")]).toEqual([true, false]);
    expect(spectateMarkup({ ...followed, canFree: true, respawn: false })).toContain("<kbd>Space</kbd> Free camera");
    const apart = spectateMarkup({ ...followed, canFree: true, respawn: true }, { ...DEFAULT_BINDINGS, spectateMode: "KeyV" });
    expect([apart.includes("<kbd>V</kbd> Free camera"), apart.includes("<kbd>Space</kbd> Respawn")]).toEqual([true, true]);
  });
});
