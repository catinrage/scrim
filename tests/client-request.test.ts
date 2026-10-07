/**
 * No answer at once (docs/plan M8a): what the client asks of its match and
 * what came of it, alone and over a link that delivers later. A server in the
 * page answers before the call returns; one elsewhere answers with its next
 * word — and the places that show an action's outcome behave the same either
 * way: the game's restart and take-over, the Give and the Vehicles groups,
 * the bots' rows, the backdrop's guards, the debug helpers.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { Sentries, type SentryHost } from "../src/client/backdrop/sentries";
import { debugOp } from "../src/client/debug-ext";
import type { OpenedMatch } from "../src/client/listen";
import { requestOf, type ClientContext } from "../src/client/system";
import { DUST_YARD } from "../src/maps/dust-yard";
import { requestBy, type Request } from "../src/sim/actions";
import { BUTTON, idleCommand, type Command } from "../src/sim/command";
import type { MatchRecipe } from "../src/sim/recipe";
import { rosterOf } from "../src/sim/interest";
import { TICK_DT } from "../src/sim/types";
import { givePicker } from "../src/ui/give-picker";
import { addBot, botCount, removeBot } from "../src/ui/roster";
import { vehiclesPicker } from "../src/ui/vehicles-picker";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";
import { serve } from "./server-fixtures";

const YARD: MatchRecipe = { mode: "sandbox", map: DUST_YARD, bots: [1, 1], seed: 4, options: { players: [{ name: "P", team: 0 }], rules: { botsAi: false } } };
/** A server elsewhere: nothing arrives, either way, until the link is flushed. */
const ELSEWHERE = { remote: true, link: { deferred: true, copy: "json" } } as const;

let dom: FakeDom | null = null;
const games = gamesToEnd();
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

const fake = (node: unknown): FakeElement => node as FakeElement;
const click = (node: unknown): void => void fake(node).dispatchEvent(fakeEvent("click", { target: node }));

describe("asking, and hearing the answer when it is known", () => {
  test("a server in the page answers before the call returns; one elsewhere, with its next word — after the state that shows what was done", () => {
    const here = serve(YARD);
    const heard: unknown[] = [];
    here.driver.request({ type: "give", id: here.driver.you, item: "scattergun" }, (done) => void heard.push(done));
    expect(heard).toEqual([true]);
    // (A debug operation is its page's harness's: server/policy.ts.)
    const there = serve(YARD, { ...ELSEWHERE, harness: true });
    const me = there.driver.you;
    const order: string[] = [];
    there.replica.events.on("give", () => void order.push("event"));
    there.driver.request({ type: "give", id: me, item: "scattergun" }, (done) => {
      order.push(`answer ${done}`);
      // The state that shows it is the replica's by now.
      order.push(`held ${there.replica.soldier(me)!.items.some((i) => i.def === "scattergun")}`);
    });
    expect(order).toEqual([]);
    there.link.flush();
    expect(order).toEqual(["event", "answer true", "held true"]);
    // Refused, and an operation that throws: said the same way.
    const more: unknown[] = [];
    there.driver.request({ type: "give", id: 9999, item: "scattergun" }, (done) => void more.push(done));
    there.driver.request({ type: "debug", op: "mines.plant", args: ["ap-mine", 9999, 5, 5, 0] }, (done, error) => void more.push([done, error]));
    // Nobody listening for an answer is fine too.
    there.driver.request({ type: "refill", id: me });
    there.link.flush();
    expect(more).toEqual([false, [undefined, "No soldier 9999 to own the mine"]]);
  });

  test("a context without `request` (a test's, a sim stepped in the page) answers by its dispatch, at once", () => {
    const { server } = serve(YARD);
    const ctx = { dispatch: (a: Parameters<typeof server.sim.dispatch>[0]) => server.sim.dispatch(a) } as Pick<ClientContext, "dispatch" | "request">;
    let id: unknown;
    requestOf(ctx)({ type: "addSoldier", init: { name: "Late", team: 1, isBot: true } }, (joined) => (id = joined));
    expect(server.sim.soldier(id as number)!.name).toBe("Late");
  });
});

describe("the game", () => {
  /** A real game on a replica of a server elsewhere: what it is sent arrives when the test flushes the link. */
  function remoteGame() {
    const s = serve({ ...YARD, bots: [2, 2] }, ELSEWHERE);
    const opened: OpenedMatch = { sim: s.replica, driver: s.driver, you: s.driver.you };
    const { game } = games.make({ map: DUST_YARD, open: () => opened, watchReplica: false });
    return { ...s, game };
  }

  test("restart: over a socket the scene starts afresh when the server's reset arrives, and the player keeps its place", () => {
    const { server, link, game } = remoteGame();
    expect([game.remote, game.guest, game.localId]).toEqual([true, false, server.players[0]!]);
    const me = game.localId;
    // A bot comes and goes first, so the roster deals other ids at the restart.
    game.dispatch({ type: "removeSoldier", id: server.sim.state.soldiers.find((x) => x.isBot)!.id });
    link.flush();
    for (let t = 0; t < 30; t++) server.step();
    link.flush();
    game.advance(TICK_DT, false);
    expect(game.sim.state.tick).toBe(30);
    game.fade.clear(game.post);
    game.restart();
    // Asked, not answered: nothing has changed here yet.
    expect([game.sim.state.tick, game.fade.active]).toEqual([30, false]);
    link.flush();
    expect(game.sim.state.tick).toBe(0);
    game.advance(0, false);
    expect([game.fade.active, game.localId, game.sim.soldier(game.localId)!.name]).toEqual([true, me, "P"]);
    expect(rosterOf(game.sim.state).map((r) => r.name)).toEqual(rosterOf(server.sim.state).map((r) => r.name));
  });

  test("restart in a match stepped in the page: done before the call returns, as it always was", () => {
    const { game } = games.make({ map: DUST_YARD, bots: [1, 1] });
    for (let i = 0; i < 20; i++) game.advance(TICK_DT, false);
    game.fade.clear(game.post);
    const me = game.localId;
    game.restart();
    expect([game.sim.state.tick, game.fade.active, game.localId]).toEqual([0, true, me]);
    game.restart(false);
    expect(game.fade.active).toBe(false);
  });

  test("take control: asked of a server elsewhere, the player is the other soldier once the server's `control` arrives", () => {
    const { server, link, game } = remoteGame();
    const me = game.localId;
    const mate = server.sim.state.soldiers.find((x) => x.isBot && x.team === 0)!.id;
    expect(game.takeControl(mate)).toBe(true);
    expect(game.localId).toBe(me);
    link.flush();
    expect([game.localId, game.homeId]).toEqual([mate, me]);
    // Refused at once where that is known: in a page's own match, a soldier that is not there.
    const local = games.make({ map: DUST_YARD }).game;
    expect(local.takeControl(9999)).toBe(false);
  });

  test("its settings ask nothing of a match it does not run: they follow the server's rules", () => {
    const s = serve({ ...YARD, options: { ...YARD.options, rules: { botsAi: false, friendlyFire: true, fogOfWar: true } } }, { ...ELSEWHERE, seat: { soldier: 1, operator: false } });
    s.link.flush();
    const sent = s.link.stats.up;
    const { game } = games.make({ map: DUST_YARD, open: () => ({ sim: s.replica, driver: s.driver, you: s.driver.you }), settings: { friendlyFire: false, godMode: true, timeOfDay: 3 }, watchReplica: false });
    expect([game.guest, game.settings.friendlyFire, game.settings.godMode]).toEqual([true, true, false]);
    game.settings.fogOfWar = false;
    game.applySettings();
    game.setPaused(true);
    game.advance(TICK_DT, false);
    expect([game.settings.fogOfWar, game.settings.timeOfDay]).toEqual([true, s.replica.state.env!.hour]);
    s.link.flush();
    // What went up: a tick's commands, and its kit — nothing of the rules, the hour, the weather or the clock.
    expect(s.server.sim.actionLog.every((a) => a.action.type !== "setRules" && a.action.type !== "setTimeOfDay" && a.action.type !== "setWeatherTarget")).toBe(true);
    expect(s.link.stats.up - sent).toBeLessThanOrEqual(3);
    expect(s.server.timeScale).toBe(1);
  });
});

describe("the sandbox's tools", () => {
  test("Give: the button says what its click did once the match has answered; the item in hand is marked from the state that came with it", () => {
    dom = installFakeDom();
    for (const where of ["here", "there"] as const) {
      const s = serve(YARD, where === "there" ? ELSEWHERE : {});
      const me = s.driver.you;
      const picker = givePicker(() => s.replica, () => me, s.driver.request);
      const button = (id: string): FakeElement => fake(picker.node).querySelector(`[data-control="give-${id}"]`)!;
      click(button("scattergun"));
      if (where === "there") {
        expect(button("scattergun").classList.contains("is-held")).toBe(false);
        s.link.flush();
      }
      expect({ where, held: button("scattergun").classList.contains("is-held") }).toEqual({ where, held: true });
      // Down, nothing can be given: refused — said on the button when the answer is there.
      s.server.sim.soldier(me)!.alive = false;
      s.server.sync();
      s.link.flush();
      click(button("carbine"));
      if (where === "there") {
        expect(button("carbine").classList.contains("is-refused")).toBe(false);
        s.link.flush();
      }
      expect({ where, refused: button("carbine").classList.contains("is-refused") }).toEqual({ where, refused: true });
      const refill = fake(picker.node).querySelector('[data-control="refill-ammo"]')!;
      click(refill);
      s.link.flush();
      expect({ where, refill: refill.classList.contains("is-refused") }).toEqual({ where, refill: true });
    }
  });

  test("Vehicles: a spawn and a removal flash done or refused by the match's answer", () => {
    dom = installFakeDom();
    for (const where of ["here", "there"] as const) {
      const s = serve(YARD, where === "there" ? ELSEWHERE : {});
      const picker = vehiclesPicker(() => s.replica, () => s.driver.you, s.driver.request);
      const remove = fake(picker.node).querySelector('[data-control="remove-vehicles"]')!;
      const spawn = fake(picker.node).querySelector('[data-control="spawn-pickup"]')!;
      click(remove);
      if (where === "there") expect(remove.classList.contains("is-refused")).toBe(false);
      s.link.flush();
      // None to remove: refused.
      expect({ where, refused: remove.classList.contains("is-refused") }).toEqual({ where, refused: true });
      click(spawn);
      if (where === "there") expect(spawn.classList.contains("is-done")).toBe(false);
      s.link.flush();
      expect({ where, done: spawn.classList.contains("is-done"), vehicles: s.server.sim.state.entities.filter((e) => e.kind === "vehicle").length }).toEqual({ where, done: true, vehicles: 1 });
    }
  });

  test("the bots' rows: a bot added or removed is told when the match has answered; its id at once where that is known", () => {
    const here = serve(YARD);
    const host = (s: typeof here) => ({ state: s.replica.state, dispatch: s.driver.dispatch, request: s.driver.request });
    const told: number[] = [];
    const id = addBot(host(here), 1, here.driver.you, (joined) => void told.push(joined));
    expect([id > 0, told]).toEqual([true, [id]]);
    expect(botCount(here.replica, 1)).toBe(2);
    const there = serve(YARD, ELSEWHERE);
    const later: number[] = [];
    expect(addBot(host(there), 1, there.driver.you, (joined) => void later.push(joined))).toBe(-1);
    expect([later, botCount(there.replica, 1)]).toEqual([[], 1]);
    there.link.flush();
    expect([later.length, later[0]! > 0, botCount(there.replica, 1)]).toEqual([1, true, 2]);
    let removed = 0;
    removeBot(host(there), 1, there.driver.you, () => removed++);
    expect([removed, botCount(there.replica, 1)]).toEqual([0, 2]);
    there.link.flush();
    expect([removed, botCount(there.replica, 1)]).toEqual([1, 1]);
    // A plain sim is asked by its dispatch, as before.
    const sim = here.server.sim;
    expect(addBot(sim, 0)).toBeGreaterThan(0);
  });
});

describe("the backdrop's guards", () => {
  test("each is a guard once the match has said who it is: at once in a page's own match, with the server's word otherwise", () => {
    const posts = [{ beat: [[20.5, 20.5], [24.5, 20.5]] as [number, number][] }, { beat: [[30.5, 22.5]] as [number, number][] }];
    for (const where of ["here", "there"] as const) {
      const s = serve(YARD, where === "there" ? ELSEWHERE : {});
      const puppets = new Map<number, Partial<Command>>();
      const host: SentryHost = { sim: s.replica, dispatch: s.driver.dispatch, request: s.driver.request, puppets };
      const sentries = new Sentries(host, posts);
      if (where === "there") {
        expect([sentries.ids, puppets.size]).toEqual([[], 0]);
        s.link.flush();
      }
      expect({ where, guards: sentries.ids.length, puppets: puppets.size }).toEqual({ where, guards: 2, puppets: 2 });
      expect(sentries.ids.map((id) => s.replica.soldier(id)!.x)).toEqual([20.5, 30.5]);
      expect(puppets.get(sentries.ids[0]!)!.buttons).toBe(BUTTON.Walk);
      void idleCommand;
    }
    // A host with no `request` is asked by its dispatch.
    const s = serve(YARD);
    const plain = new Sentries({ sim: s.server.sim, dispatch: (a) => s.server.sim.dispatch(a), puppets: new Map() }, posts);
    expect(plain.ids).toHaveLength(2);
  });
});

describe("a debug helper's operation", () => {
  test("answers at once where the match is stepped in the page — throwing what it throws — and as a promise where its server is elsewhere", async () => {
    // (A debug operation is its page's harness's: server/policy.ts.)
    const here = serve(YARD, { harness: true });
    const ctx = (r: Request, d = here.driver.dispatch) => ({ dispatch: d, request: r });
    const now = debugOp(ctx(here.driver.request), "mines.plant", "ap-mine", here.driver.you, 5, 5, 0, {});
    expect(typeof now).toBe("number");
    expect(here.server.sim.world.get(now as number)!.kind).toBe("mine");
    expect(() => debugOp(ctx(here.driver.request), "mines.plant", "ap-mine", 9999, 5, 5, 0, {})).toThrow("No soldier 9999 to own the mine");
    // A bare context: its dispatch's answer.
    expect(typeof debugOp({ dispatch: requestBy(here.driver.dispatch) as never }, "mines.clear")).toBe("undefined");
    const there = serve(YARD, { ...ELSEWHERE, harness: true });
    const later = debugOp(ctx(there.driver.request, there.driver.dispatch), "mines.plant", "ap-mine", there.driver.you, 5, 5, 0, {});
    const failing = debugOp(ctx(there.driver.request, there.driver.dispatch), "mines.plant", "ap-mine", 9999, 5, 5, 0, {});
    expect([later instanceof Promise, failing instanceof Promise]).toEqual([true, true]);
    there.link.flush();
    const id = await later;
    expect(there.replica.world.get(id)!.kind).toBe("mine");
    await expect(failing as Promise<number>).rejects.toThrow("No soldier 9999 to own the mine");
  });
});
