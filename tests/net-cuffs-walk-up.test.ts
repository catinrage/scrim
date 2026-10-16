/**
 * Handcuffs as a player uses them (the owner, 2026-10-16: "handcuff can not be used, for some reason"). The real
 * `Game`, through its server, alone and on a link of ping 60: the player tases Viper from 4 m, walks up to him, and
 * the moment the HUD says "Hold [E] Cuff Viper" lets go of the keys and holds E. A held E (or Fire) breaks on a run
 * (sim/items/channel.ts: the action's `breaks.speed`) — and it was judged on the soldier's velocity alone, so the skid
 * of the walk up (4 m/s, braking to a stop in a tenth of a second) broke the channel on the tick it began: "moved",
 * every time, and E is a press — held on, it never began again. A run is the legs' own: the skid of a stop does not
 * break it; walking on does.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { LagOptions } from "../src/client/net/lag";
import { statusOf } from "../src/sim/damage/status";
import { cuffsOn } from "../src/sim/heist/cuffs";
import { cuffHint } from "../src/ui/cuff-hints";
import { gamesToEnd, type ScriptedInput } from "./game-fixtures";
import { RANGE_DEF } from "./sim-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const DT = 1 / 60;
type Key = Parameters<ScriptedInput["down"]["add"]>[0];

/** The range, bots still; the player at (10.5, 4.5) with a taser in hand and cuffs in the pouch, Viper 4 m east. */
function scene(net?: LagOptions) {
  const { game, input } = games.make({ map: RANGE_DEF, bots: [0, 1], settings: { botsAi: false }, ...(net ? { net } : {}) });
  input.mouseInside = true;
  const server = game.authority;
  const [me, viper] = server.state.soldiers;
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
  game.teleport(10.5, 4.5);
  game.teleport(14.5, 4.5, viper!.id);
  frames(30);
  server.dispatch({ type: "give", id: game.localId, item: "cuffs" });
  server.dispatch({ type: "give", id: game.localId, item: "taser" });
  frames(60);
  return { game, input, me: me!, viper: viper!, frames, press };
}

describe("handcuffs, walked up to a stunned enemy", () => {
  for (const [name, net] of [["alone", undefined], ["ping 60", { ping: 60, jitter: 5, seed: 1 }]] as const) {
    test(`${name}: tased, walked up to, keys let go as the HUD offers the cuffs, E held — he is cuffed`, () => {
      const { game, input, me, viper, frames, press } = scene(net);
      game.aimOverride = { x: viper.x, y: viper.y };
      press("fire");
      frames(3);
      input.down.delete("fire");
      frames(6);
      expect(statusOf(viper, "stunned")).toBeDefined();
      // Up to him, as the player sees him, until the HUD offers the cuffs.
      const mine = () => game.sim.soldier(game.localId)!;
      let offered = "";
      for (let f = 0; f < 120 && !offered; f++) {
        const r = mine();
        const t = game.sim.soldier(viper.id)!;
        const d = Math.hypot(t.x - r.x, t.y - r.y);
        input.move = { x: (t.x - r.x) / d, y: (t.y - r.y) / d };
        frames(1);
        offered = cuffHint(game.sim, mine());
      }
      expect(offered).toBe("Hold [E] Cuff Viper");
      // Still on the move as the keys are let go and E goes down.
      expect(Math.hypot(mine().vx, mine().vy)).toBeGreaterThan(2);
      const broken: string[] = [];
      game.authority.events.on("busy", (e) => void (e.soldierId === me.id && e.state === "cancel" && broken.push(e.reason ?? "")));
      input.move = { x: 0, y: 0 };
      press("use");
      frames(Math.round((2 + 0.5) / DT) + (net ? 20 : 0));
      expect(broken).toEqual([]);
      expect(statusOf(viper, "cuffed")?.amount).toBe(1);
      expect(cuffsOn(game.authority, viper.id)).toMatchObject({ on: viper.id, owner: me.id, item: "cuffs" });
    }, 60_000);
  }
});
