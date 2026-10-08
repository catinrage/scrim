/**
 * The quad's pillion on a real link (client/net/prediction.ts, prediction-seat.ts): the real `Game` on a link of ping
 * 250 ± 20 (client/net/lag.ts), its player the pillion of a quad, firing its own carbine — the shot is heard on the
 * frame of the click, predicted, and once: the server's copy is not heard again; its number keys switch its own
 * weapons at once (the prediction keeps them: they are not the seats' at a "hands" seat), and the server agrees.
 */
import { afterEach, describe, expect, test } from "bun:test";
import type { Game } from "../src/client/game";
import { PREDICTED } from "../src/client/replica-driver";
import { held } from "../src/sim/items/inventory";
import { takeSeat } from "../src/sim/seats/seats";
import { VEHICLE } from "../src/sim/vehicles/vehicle";
import { gamesToEnd, type FakeRenderer, type ScriptedInput } from "./game-fixtures";
import { PILLION, QUAD_AT } from "./quad-fixtures";
import { YARD_DEF } from "./vehicle-fixtures";

const games = gamesToEnd();
afterEach(() => games.end());

const FPS = 60;

/** A game on the yard with a quad, on a link of ping 250, its player put on the pillion (in the server's sim). */
function pillion(): { game: Game; input: ScriptedInput; frames(n: number): void } {
  const map = { ...YARD_DEF, entities: [{ kind: "quad", x: QUAD_AT.x, y: QUAD_AT.y, angle: 0 }] };
  const { game, renderer, input } = games.make({ map, seed: 3, prefs: {}, bots: [0, 1], settings: { botsAi: false, godMode: true }, net: { ping: 250, jitter: 20, seed: 5 } });
  input.mouseInside = true;
  const frames = (n: number): void => {
    for (let f = 0; f < n; f++) {
      game.advance(1 / FPS);
      (renderer as FakeRenderer).frames.length = 0;
      input.endFrame();
    }
  };
  frames(2 * FPS);
  const sim = game.authority;
  const e = sim.world.all(VEHICLE)[0]!;
  expect(takeSeat(sim, sim.soldier(game.localId)!, e, PILLION)).toBe(true);
  frames(3 * FPS);
  return { game, input, frames };
}

describe("the quad's pillion on a link of ping 250", () => {
  test("its own shot is heard on the frame of the click, and once; its number key switches its weapon at once", () => {
    const p = pillion();
    const me = p.game.localId;
    expect(p.game.driver.own).not.toBeNull();
    const at = p.game.sim.soldier(me)!;
    p.game.aimOverride = { x: at.x, y: at.y + 9 };
    p.frames(FPS);
    const heard: { predicted: boolean; frame: number }[] = [];
    let frame = 0;
    p.game.sim.events.on("shot", (e, stamp) => {
      if (e.soldierId === me && e.mountId === undefined) heard.push({ predicted: stamp.seq === PREDICTED, frame });
    });
    let made = 0;
    p.game.authority.events.on("shot", (e) => void (e.soldierId === me && e.mountId === undefined && made++));
    p.input.down.add("fire");
    p.input.pressedNow.add("fire");
    for (; frame < 20; frame++) p.frames(1);
    p.input.down.delete("fire");
    p.frames(2 * FPS);
    expect(heard[0]).toEqual({ predicted: true, frame: 0 });
    expect(made).toBeGreaterThan(2);
    expect(heard.length).toBe(made);
    expect(heard.every((h) => h.predicted)).toBe(true);
    // Key 2: its sidearm, on the frame — the server's a round trip later — and still the pillion.
    let switched = -1;
    p.game.sim.events.on("switch", (e, stamp) => {
      if (e.soldierId === me && e.to === "sidearm" && stamp.seq === PREDICTED && switched < 0) switched = frame;
    });
    frame = 0;
    p.input.pressedNow.add("slot2");
    for (; frame < 3 * FPS; frame++) p.frames(1);
    expect(switched).toBe(0);
    const server = p.game.authority.soldier(me)!;
    expect(held(server)?.def).toBe("sidearm");
    expect(server.seatIndex).toBe(PILLION);
  }, 60_000);
});
