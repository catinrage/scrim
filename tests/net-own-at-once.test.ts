/**
 * The player's own soldier answers at once, whatever the ping (the owner, 2026-10-07: "when ping is high … even the
 * client's own things feel slow — like rotating the gun pointer"; CS is the yardstick: the view is the client's own).
 * The real `Game` on a link of ping 250 ± 20 and 400 ± 40 (client/net/lag.ts: the server in the page, on the link's
 * time), against the same game alone:
 *
 * - **aim**: on every frame the replica's record of the player's soldier aims where that frame's cursor does (its
 *   predicted step took the command sampled in the frame: client/net/prediction.ts), the gun on the rig points at the
 *   cursor, and the body as the picture blends it is no further behind the cursor than alone (one tick's blend, at
 *   any ping) — while the server's own soldier turns a round trip later;
 * - **its own actions** — a step, a crouch, the scope, a shot, a reload, a switch — show in the frame of the key;
 * - **the others** are still drawn in the past: the world shown is the server's of a while ago.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import type { Game } from "../src/client/game";
import type { LagOptions } from "../src/client/net/lag";
import { angleDiff } from "../src/core/math";
import { mapById } from "../src/maps";
import { AIM_TURN_GRID } from "../src/sim/command";
import { TICK_DT } from "../src/sim/types";
import { gamesToEnd, type FakeRenderer, type ScriptedInput } from "./game-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;
const LINKS: readonly (readonly [string, LagOptions])[] = [
  ["ping 250 ± 20", { ping: 250, jitter: 20, seed: 5 }],
  ["ping 400 ± 40", { ping: 400, jitter: 40, seed: 5 }],
  ["ping 400 ± 40, 2 % lost on one stream", { ping: 400, jitter: 40, loss: 0.02, seed: 5 }],
];

interface Played {
  readonly game: Game;
  readonly input: ScriptedInput;
  frames(n: number): void;
}

function play(net?: LagOptions): Played {
  const { game, renderer, input } = games.make({ map: mapById("dust-yard"), seed: 3, prefs: {}, bots: [0, 1], settings: { botsAi: false, godMode: true }, ...(net ? { net } : {}) });
  input.mouseInside = true;
  const frames = (n: number): void => {
    for (let f = 0; f < n; f++) {
      game.advance(1 / FPS);
      (renderer as FakeRenderer).frames.length = 0;
      input.endFrame();
    }
  };
  frames(4 * FPS);
  return { game, input, frames };
}

/** How far each aim is behind the cursor, frame by frame, while the cursor goes round the screen once a second. */
function turning(p: Played, seconds: number): { record: number; drawn: number; gun: number; server: number } {
  const { game, input } = p;
  const worst = { record: 0, drawn: 0, gun: 0, server: 0 };
  let drawnSum = 0;
  const n = seconds * FPS;
  for (let f = 0; f < n; f++) {
    const t = f / FPS;
    input.mouseX = 640 + Math.cos(t * 2 * Math.PI) * 250;
    input.mouseY = 360 + Math.sin(t * 2 * Math.PI) * 250;
    p.frames(1);
    const me = game.sim.soldier(game.localId)!;
    const cursor = Math.atan2(game.aim.y - me.y, game.aim.x - me.x);
    const pose = game.interp.pose(me.id, me.x, me.y, me.crouch, me.aim, game.driver.alpha, { x: 0, y: 0, z: 0, angle: 0 });
    const drawn = Math.abs(angleDiff(pose.angle, Math.atan2(game.aim.y - pose.y, game.aim.x - pose.x)));
    const rig = (DEBUG_EXT.soldier!.pose as () => { weapon: { yaw: number } } | null)();
    drawnSum += drawn;
    worst.record = Math.max(worst.record, Math.abs(angleDiff(me.aim, cursor)));
    worst.gun = Math.max(worst.gun, Math.abs(angleDiff(rig!.weapon.yaw, cursor)));
    worst.server = Math.max(worst.server, Math.abs(angleDiff(game.authority.soldier(game.localId)!.aim, cursor)));
  }
  worst.drawn = drawnSum / n;
  return worst;
}

describe("the player's own aim, at any ping", () => {
  const alone = (): ReturnType<typeof turning> => turning(play(), 3);

  for (const [name, link] of LINKS) {
    test(`${name}: the soldier aims where the cursor is on the very frame, its gun with it — the server's a round trip later`, () => {
      const base = alone();
      const p = play(link);
      const r = turning(p, 3);
      expect(p.game.driver.own).not.toBeNull();
      // The record the HUD, the effects and the camera read: the command of this frame's cursor, exactly — on the grid
      // the sim holds an aim to (sim/command.ts AIM_TURN_GRID: under a millimetre across at 30 m).
      expect(r.record).toBeLessThanOrEqual(0.5 / AIM_TURN_GRID + 1e-12);
      // The gun on the rig faces the live cursor (client/systems/soldiers.ts), as alone.
      expect(r.gun).toBeLessThan(0.05);
      expect(r.gun).toBeLessThan(base.gun + 1e-3);
      // The body as the picture blends it: a tick's blend behind the cursor at most, as alone — never the link's time.
      expect(r.drawn).toBeLessThan(base.drawn + 0.005);
      expect(r.drawn).toBeLessThan(TICK_DT * 2 * Math.PI);
      // (The link really takes time: the server's own soldier is far behind the cursor going round at a turn a second.)
      expect(r.server).toBeGreaterThan(0.5);
    }, 60_000);
  }
});

describe("the player's own actions show in the frame of the key", () => {
  for (const [name, link] of LINKS.slice(0, 2)) {
    test(`${name}: a step, a crouch, the scope, a shot, a reload and a switch — and the world shown is the server's of a while ago`, () => {
      const p = play(link);
      const { game, input } = p;
      game.authority.dispatch({ type: "give", id: game.localId, item: "awp" });
      p.frames(FPS);
      const me = () => game.sim.soldier(game.localId)!;
      /** Frames until `done()` holds (1: the frame of the key). */
      const until = (done: () => boolean): number => {
        for (let f = 1; f <= 60; f++) {
          p.frames(1);
          if (done()) return f;
        }
        return -1;
      };
      const press = (action: Parameters<ScriptedInput["down"]["add"]>[0]): void => {
        input.down.add(action);
        input.pressedNow.add(action);
      };
      const x = me().x;
      input.move = { x: 1, y: 0 };
      expect(until(() => me().x !== x)).toBe(1);
      input.move = { x: 0, y: 0 };
      press("crouch");
      expect(until(() => me().crouch > 0)).toBe(1);
      input.down.delete("crouch");
      p.frames(FPS);
      press("alt");
      expect(until(() => me().scope > 0)).toBe(1);
      input.down.delete("alt");
      p.frames(FPS);
      let shots = 0;
      game.sim.events.on("shot", (e) => void (e.soldierId === game.localId && shots++));
      press("fire");
      expect(until(() => shots > 0)).toBe(1);
      input.down.delete("fire");
      p.frames(2 * FPS);
      press("reload");
      expect(until(() => me().reloadStage !== "idle")).toBe(1);
      input.down.delete("reload");
      p.frames(4 * FPS);
      const hand = me().hand;
      press("slot2");
      expect(until(() => me().hand !== hand)).toBe(1);
      // The others: the world is shown behind the server's clock by more than the way down takes.
      const behind = game.authority.state.tick - game.sim.state.tick;
      expect(behind * TICK_DT * 1000).toBeGreaterThan((link.ping / 2) * 0.8);
      const net = game.net()!;
      expect([net.exact, net.correction, net.held]).toEqual([1, 0, 0]);
    }, 60_000);
  }
});
