/**
 * Capture the Flag on the client, in a real game, headless (client/systems/ctf/ctf-system.ts, client/renderers/flag.ts):
 * the flags' cards as the game shows them, a take's news the moment the replica is told, the carrier's line; the flag
 * drawn — on its stand, on its carrier's back, lying —, nothing round it; and the view in a (fake) page: the cards, the
 * news up for its hold and gone, the panel gone in another mode.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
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
