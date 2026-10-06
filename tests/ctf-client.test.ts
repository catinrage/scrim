/**
 * Capture the Flag on the client, in a real game, headless (client/systems/ctf/ctf-system.ts, client/renderers/flag.ts):
 * the flags' cards as the game shows them, a take's news the moment the replica is told, the carrier's line; the flag
 * drawn — on its stand, on its carrier's back, lying —, nothing round it; and the view in a (fake) page: the cards, the
 * news up for its hold and gone, the panel gone in another mode.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { clothCorners, cloth } from "../src/client/ctf/flag-cloth";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { FLAG_LOOKS } from "../src/client/looks/ctf/looks";
import { livePose } from "../src/client/rig/anchors";
import { BODY } from "../src/client/rig/body";
import { DRAW_SCALE } from "../src/client/rig/space";
import type { EntityDraw } from "../src/render/frame";
import { CTF_MODE, FLAG_STATE } from "../src/sim/ctf/types";
import { CtfHud } from "../src/ui/ctf-hud";
import { ctfPanel, flagHeadline, type CtfPanel } from "../src/ui/ctf-model";
import { CTF_YARD_DEF, ctfSim, flagOf, pair, SPOT, touch } from "./ctf-fixtures";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";
import { of } from "./sim-fixtures";

const games = gamesToEnd();
let dom: FakeDom | null = null;
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

const ext = (name: string, fn: string): ((...args: unknown[]) => unknown) => (DEBUG_EXT[name] as Record<string, (...args: unknown[]) => unknown>)[fn]!;
const shown = () => ext("ctf", "state")() as { panel: CtfPanel | null; news: { line: string } | null };

/** A game of Capture the Flag on the flag yard, the player a raider with a bot against two. */
function ctfGame() {
  const made = games.make({ map: CTF_YARD_DEF, mode: CTF_MODE, bots: [1, 2], settings: { botsAi: false } });
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) made.game.advance(1 / 60, false);
  };
  return { ...made, frames, truth: made.game.authority };
}

describe("in a game", () => {
  test("the cards as the game shows them, the news of a take, the carrier's line; the flag drawn on its stand and on a back", () => {
    const { game, frames, truth, renderer } = ctfGame();
    frames(2);
    expect(shown().panel!.flags.map((f) => [f.whose, f.word])).toEqual([
      ["Your flag", "Home"],
      ["Enemy flag", "Home"],
    ]);
    const drawn = (): number => renderer.frames.at(-1)!.entities.length;
    game.advance(1 / 60, true);
    const home = drawn();
    expect(home).toBeGreaterThan(0);
    // The player on the enemy's stand: the flag on its back, the news, the line.
    const me = truth.soldier(game.localId)!;
    [me.x, me.y] = [SPOT.east.x, SPOT.east.y];
    frames(4);
    expect(flagOf(truth, 1)).toMatchObject({ state: FLAG_STATE.Carried, carrier: me.id });
    expect(shown().panel!.flags[1]!.word).toBe("Taken · You");
    expect(shown().panel!.carry).toBe("You have their flag · bring it home");
    expect(shown().news?.line).toBe("You have their flag");
    game.advance(1 / 60, true);
    // (Its stand still where it was, and the flag on the back: no fewer draws for it.)
    expect(drawn()).toBeGreaterThanOrEqual(home);
  });
});

/** The cloths drawn in the last frame, as their look's numbers (client/ctf/flag-cloth.ts). */
function cloths(entities: readonly EntityDraw[]) {
  return entities
    .filter((d) => d.shader === "flag-cloth")
    .map((d) => {
      const p = d.params;
      const c = Object.assign(cloth(), { x: p[0]!, y: p[1]!, z: p[2]!, heading: p[3]!, length: p[4]!, height: p[5]!, lean: p[6]!, amplitude: p[8]!, waves: p[9]! });
      return { c, corners: clothCorners(c), depth: d.depth === true };
    });
}

describe("the cloth", () => {
  const look = FLAG_LOOKS.flag!;

  test("on its stand: the look's size, flying off the pole's top, its depth written; none for the flag carried", () => {
    const { game, truth, renderer } = ctfGame();
    game.advance(1 / 60, true);
    const home = cloths(renderer.frames.at(-1)!.entities);
    expect(home.length).toBe(2);
    for (const { c, depth } of home) {
      expect([c.length, depth]).toEqual([look.cloth.length, true]);
      expect(c.height).toBeCloseTo(look.cloth.height, 5);
      // Above head height, leaning well toward flat (seen from overhead, a cloth that hangs is a line).
      expect(c.z).toBeGreaterThan(1.8);
      expect(Math.abs(c.lean)).toBeGreaterThan(1);
    }
    const me = truth.soldier(game.localId)!;
    [me.x, me.y] = [SPOT.east.x, SPOT.east.y];
    for (let i = 0; i < 4; i++) game.advance(1 / 60, false);
    game.advance(1 / 60, true);
    // The stand's own is still there; the other is on the player's back, smaller.
    const now = cloths(renderer.frames.at(-1)!.entities);
    const lengths = now.map(({ c }) => c.length).sort();
    expect(lengths[0]!).toBeCloseTo(look.worn.length * DRAW_SCALE.z, 5);
    expect(lengths[1]!).toBe(look.cloth.length);
  });

  test("on a back: behind the carrier, and never wider than he is from above — still or running", () => {
    const { game, truth, renderer, input } = ctfGame();
    const me = truth.soldier(game.localId)!;
    [me.x, me.y] = [SPOT.east.x, SPOT.east.y];
    for (let i = 0; i < 4; i++) game.advance(1 / 60, false);
    const shoulders = BODY.shoulderHalfWidth * DRAW_SCALE.xy;
    for (const run of [0, 1]) {
      input.move = { x: -run, y: 0 };
      for (let i = 0; i < 40; i++) game.advance(1 / 60, false);
      game.advance(1 / 60, true);
      const worn = cloths(renderer.frames.at(-1)!.entities).find(({ c }) => c.length < look.cloth.length)!;
      const s = truth.soldier(game.localId)!;
      const fwd = livePose(s.id)!.chestForward;
      const f = Math.atan2(fwd.y, fwd.x);
      const across: number[] = [];
      const along: number[] = [];
      for (let i = 0; i < 12; i += 3) {
        const dx = worn.corners[i]! - s.x;
        const dy = worn.corners[i + 1]! - s.y;
        across.push(-Math.sin(f) * dx + Math.cos(f) * dy);
        along.push(Math.cos(f) * dx + Math.sin(f) * dy);
      }
      expect([run, Math.max(...across.map(Math.abs)) <= shoulders + 0.05]).toEqual([run, true]);
      expect([run, Math.max(...along) <= 0.05]).toEqual([run, true]);
    }
  });
});

describe("the view in a page", () => {
  test("the cards, a headline while it is up and gone after; no panel outside a match of it", () => {
    dom = installFakeDom();
    const sim = ctfSim();
    const [raider, task] = pair(sim);
    const mount = dom.document.getElementById("ui") as unknown as HTMLElement;
    const hud = new CtfHud(mount);
    const root = hud.root as unknown as FakeElement;
    hud.render(ctfPanel(sim.state, raider.id), null);
    expect(root.hidden).toBe(false);
    const cards = () => root.querySelectorAll<FakeElement>(".ctf-flag").map((n) => [n.dataset.state, n.querySelector(".ctf-flag-word")!.textContent]);
    expect(cards()).toEqual([
      ["home", "Home"],
      ["home", "Home"],
    ]);
    const log = touch(sim, task, SPOT.west);
    const headline = flagHeadline(sim.state, of(log, "flag")[0]!, raider.id)!;
    hud.render(ctfPanel(sim.state, raider.id), headline);
    const news = root.querySelector<FakeElement>('[data-ui="ctf-news"]')!;
    expect([news.hidden, news.dataset.tone, news.textContent]).toEqual([false, "bad", "Flag takentask has your flag"]);
    expect(cards()[0]).toEqual(["carried", "Taken · task"]);
    hud.render(ctfPanel(sim.state, raider.id), null);
    expect(news.hidden).toBe(true);
    hud.render(null, null);
    expect(root.hidden).toBe(true);
    hud.dispose();
  });
});
