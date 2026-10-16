/**
 * Cuffs from behind, uncuffing and hands up as a player does them: the real `Game`, through its server (alone, and on
 * a link of ping 60), the scene set on the server's sim (`game.authority`). What the player's replica is told is what
 * a filtered client sees: the cuffs going on (`seized`), the cuffs on, the cuffs off, the hands up.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { LagOptions } from "../src/client/net/lag";
import { statusOf } from "../src/sim/damage/status";
import { CUFFS, cuffsOn, lockCuffs } from "../src/sim/heist/cuffs";
import { held } from "../src/sim/items/inventory";
import { RESTRAINED_HOLD, SEIZED } from "../src/sim/items/restrain";
import { applyStatus } from "../src/sim/damage/status";
import { gamesToEnd, type ScriptedInput } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const DT = 1 / 60;
type Key = Parameters<ScriptedInput["down"]["add"]>[0];

/** The range, bots still: the player at (10.5, 4.5) facing east, and `bots` ([friends, foes]) put where `place` says. */
function scene(bots: [number, number], net?: LagOptions) {
  const { game, input } = games.make({ map: RANGE_DEF, bots, settings: { botsAi: false }, ...(net ? { net } : {}) });
  input.mouseInside = true;
  const server = game.authority;
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) {
      game.advance(DT);
      input.endFrame();
    }
  };
  const press = (key: Key): void => {
    input.down.add(key);
    input.pressedNow.add(key);
  };
  const tap = (key: Key): void => {
    press(key);
    frames(2);
    input.down.delete(key);
    frames(2);
  };
  game.teleport(10.5, 4.5);
  game.aimOverride = { x: 16, y: 4.5 };
  frames(30);
  const me = server.state.soldiers.find((s) => s.id === game.localId)!;
  const other = server.state.soldiers.find((s) => s.id !== game.localId)!;
  return { game, input, server, me, other, frames, press, tap };
}

const NETS = [["alone", undefined], ["ping 60", { ping: 60, jitter: 5, seed: 1 }]] as const;

describe("cuffs and hands, through the server", () => {
  for (const [name, net] of NETS) {
    test(`${name}: cuffs in hand, E held behind Viper, who faces away — he is cuffed; the replica saw it coming`, () => {
      const { game, input, server, me, other: viper, frames, press } = scene([0, 1], net);
      game.teleport(11.5, 4.5, viper.id);
      frames(20);
      viper.aim = 0;
      server.dispatch({ type: "give", id: me.id, item: "cuffs" });
      frames(30);
      expect(held(me)?.def).toBe("cuffs");
      press("use");
      frames(Math.round(1 / DT));
      // A second in: the player's replica is told the cuffs are going on him (presence), and nothing is on yet.
      expect(statusOf(game.sim.soldier(viper.id)!, SEIZED)?.amount ?? 0).toBeGreaterThan(0.2);
      expect(statusOf(viper, "cuffed")).toBeUndefined();
      frames(Math.round(1.5 / DT) + (net ? 20 : 0));
      input.down.delete("use");
      expect(statusOf(viper, "cuffed")?.amount).toBe(1);
      expect(cuffsOn(server, viper.id)).toMatchObject({ on: viper.id, owner: me.id });
      frames(net ? 30 : 4);
      expect(statusOf(game.sim.soldier(viper.id)!, "cuffed")?.amount).toBe(1);
      expect(game.sim.world.all(CUFFS).length).toBe(1);
    }, 60_000);

    test(`${name}: a cuffed friend, keys in the kit, E held a second — he is free, and the replica is told`, () => {
      const { game, input, server, me, other: friend, frames, press } = scene([1, 0], net);
      game.teleport(11.5, 4.5, friend.id);
      frames(20);
      applyStatus(server, friend, "cuffed", 1, { source: "cuffs", by: -1, hold: RESTRAINED_HOLD });
      lockCuffs(server, me, friend, "cuffs", "cuffed");
      server.dispatch({ type: "give", id: me.id, item: "keys" });
      frames(net ? 40 : 10);
      expect(statusOf(game.sim.soldier(friend.id)!, "cuffed")?.amount).toBe(1);
      press("use");
      frames(Math.round(1.4 / DT) + (net ? 20 : 0));
      input.down.delete("use");
      expect(statusOf(friend, "cuffed")).toBeUndefined();
      expect(server.world.all(CUFFS)).toEqual([]);
      frames(net ? 30 : 4);
      expect(statusOf(game.sim.soldier(friend.id)!, "cuffed")).toBeUndefined();
      expect(game.sim.world.all(CUFFS).length).toBe(0);
    }, 60_000);

    test(`${name}: holstered, J puts the hands up — the server's soldier, and the replica's`, () => {
      const { game, server, me, other: foe, frames, tap } = scene([0, 1], net);
      game.teleport(14.5, 4.5, foe.id);
      tap("holster");
      frames(10);
      expect(held(me)).toBeNull();
      tap("handsUp");
      frames(net ? 30 : 4);
      expect(me.handsUp).toBe(true);
      expect(game.sim.soldier(me.id)!.handsUp).toBe(true);
      // A slot's key takes the pistol up: they come down.
      tap("slot2");
      frames(net ? 30 : 4);
      expect(me.handsUp).toBe(false);
      expect(game.sim.soldier(me.id)!.handsUp).toBe(false);
    }, 60_000);
  }
});
