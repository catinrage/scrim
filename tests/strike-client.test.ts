/**
 * Strike on the client: the buy list's hands (client/strike/buy-control.ts) — what the keys, the wheel, the pointer and
 * the other menus do to it —, its picture in a (fake) page (ui/buy-menu.ts), whom the dead watch
 * (sim/perception/watch.ts, client/systems/spectate.ts), and both systems in a real game, headless: the purse, a purchase asked of the server
 * and answered, the list holding the controls, the camera on a living team mate until the next round.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DEBUG_EXT } from "../src/client/debug-ext";
import { BuyControl, type BuyFrame, type BuyInput } from "../src/client/strike/buy-control";
import { WATCH_DRAIN } from "../src/client/systems/spectate";
import { nextWatched, watchable as mayWatch } from "../src/sim/perception/watch";
import { ownSoldier } from "../src/sim/view";
import type { Action } from "../src/core/input";
import { Sim } from "../src/sim/sim";
import { buy } from "../src/sim/strike/buy";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { BuyMenuView } from "../src/ui/buy-menu";
import { BUY_GROUPS, buyList } from "../src/ui/buy-menu-model";
import type { NavAction } from "../src/ui/kit/nav";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { gamesToEnd } from "./game-fixtures";
import { addAt } from "./sim-fixtures";
import { goLive, kill, QUICK, sides, strike, STRIKE_YARD, STRIKE_YARD_DEF, strikeSim, winRound } from "./strike-fixtures";

const games = gamesToEnd();
let dom: FakeDom | null = null;
afterEach(() => {
  games.end();
  dom?.restore();
  dom = null;
});

const GROUPS: readonly (readonly string[])[] = [["glock-18", "p250", "deagle"], ["mac10", "mp7"], [], ["kevlar", "kevlar-helmet"]];
const keys = (...pressed: Action[]): BuyInput => ({ pressed: (a) => pressed.includes(a) });
const frame = (over: Partial<BuyFrame> = {}): BuyFrame => ({ able: true, live: true, taken: false, passed: false, nav: [], pick: -1, refund: false, tab: -1, groups: GROUPS, ...over });
const nav = (...actions: NavAction[]): BuyFrame => frame({ nav: actions });
/** A control with its list open. */
function opened(): BuyControl {
  const c = new BuyControl();
  expect(c.update(keys("buy"), frame())).toBe("open");
  return c;
}

describe("the buy list's hands", () => {
  test("the buy key opens it — for a living player whose controls are its own — and shuts it again", () => {
    const c = new BuyControl();
    expect([c.update(keys(), frame()), c.open]).toEqual([null, false]);
    expect(c.update(keys("buy"), frame({ able: false }))).toBeNull();
    expect(c.update(keys("buy"), frame({ live: false }))).toBeNull();
    expect(c.update(keys("buy"), frame({ taken: true }))).toBeNull();
    expect([c.update(keys("buy"), frame()), c.open, c.group, c.focus]).toEqual(["open", true, 0, 0]);
    expect([c.update(keys("buy"), frame()), c.open]).toEqual(["close", false]);
    // The right button and the menu's back shut it too.
    expect(opened().update(keys("alt"), frame())).toBe("close");
    expect(opened().update(keys(), nav("back"))).toBe("close");
  });

  test("another menu takes the controls: it shuts and leaves them to that one; its moment passed, or nobody left to buy: it shuts", () => {
    expect(opened().update(keys(), frame({ taken: true }))).toBe("yield");
    // (Which keys those are is the system's to say: a key that opens nothing here takes nothing.)
    expect([opened().update(keys("pause"), frame()), opened().update(keys("panel"), frame())]).toEqual([null, null]);
    const c = opened();
    expect([c.update(keys(), frame({ able: false })), c.open]).toEqual(["close", false]);
    // The round went live, or buy time ran out: shut, the keys the player's to run with — and it opens again when asked.
    const d = opened();
    expect([d.update(keys(), frame({ passed: true })), d.open]).toEqual(["close", false]);
    expect(d.update(keys("buy"), frame())).toBe("open");
    // Shut already, the moment passing does nothing.
    expect(new BuyControl().update(keys(), frame({ passed: true }))).toBeNull();
  });

  test("left and right turn the groups, round and round, the focus on the first row; a click on a tab goes to it", () => {
    const c = opened();
    expect([c.update(keys(), nav("right")), c.group, c.focus]).toEqual(["turn", 1, 0]);
    c.update(keys(), nav("down"));
    expect([c.update(keys(), nav("next")), c.group, c.focus]).toEqual(["turn", 2, 0]);
    expect([c.update(keys(), nav("left", "left", "left")), c.group]).toEqual(["turn", 3]);
    expect([c.update(keys(), nav("prev")), c.group]).toEqual(["turn", 2]);
    expect([c.update(keys(), frame({ tab: 0 })), c.group, c.focus]).toEqual(["turn", 0, 0]);
    // The tab already open, or one that is not there: nothing.
    expect(c.update(keys(), frame({ tab: 0 }))).toBeNull();
    expect(c.update(keys(), frame({ tab: 9 }))).toBeNull();
  });

  test("up and down, and the wheel, walk the rows of the open group, round its ends; an empty group has nothing to walk", () => {
    const c = opened();
    expect([c.update(keys(), nav("down")), c.focus]).toEqual(["move", 1]);
    expect([c.update(keys(), nav("down", "down")), c.focus]).toEqual(["move", 0]);
    expect([c.update(keys(), nav("up")), c.focus]).toEqual(["move", 2]);
    expect([c.update(keys("next"), frame()), c.focus]).toEqual(["move", 0]);
    expect([c.update(keys("prev"), frame()), c.focus]).toEqual(["move", 2]);
    c.update(keys(), frame({ tab: 2 }));
    expect([c.update(keys(), nav("down")), c.update(keys("next"), frame()), c.focus]).toEqual([null, null, 0]);
    // The pointer over a row takes the focus; over the one in focus, or none, nothing.
    c.update(keys(), frame({ tab: 0 }));
    expect([c.point(2, 3), c.focus, c.point(2, 3), c.point(5, 3), c.point(-1, 3)]).toEqual([true, 2, false, false, false]);
  });

  test("Enter asks for the row in focus, Delete for its last purchase back, R for last round's again; a row's number or a click asks at once — one ask a frame, gone the next", () => {
    const c = opened();
    c.update(keys(), nav("down"));
    expect([c.update(keys(), nav("accept")), c.ask]).toEqual(["ask", { what: "buy", id: "p250" }]);
    expect([c.update(keys(), frame()), c.ask]).toEqual([null, null]);
    expect([c.update(keys(), nav("clear")), c.ask]).toEqual(["ask", { what: "refund", id: "p250" }]);
    // R: the rebuy (which entries is the system's to say), nothing of the row in focus.
    expect([c.update(keys(), nav("reset")), c.ask, c.open]).toEqual(["rebuy", null, true]);
    // The third row by its number (or a click on it): the focus goes there, and it is asked for.
    expect([c.update(keys(), frame({ pick: 2 })), c.ask, c.focus]).toEqual(["ask", { what: "buy", id: "deagle" }, 2]);
    expect([c.update(keys(), frame({ pick: 0, refund: true })), c.ask, c.focus]).toEqual(["ask", { what: "refund", id: "glock-18" }, 0]);
    // A number with no row, an empty group: nothing is asked.
    expect([c.update(keys(), frame({ pick: 7 })), c.ask]).toEqual([null, null]);
    c.update(keys(), frame({ tab: 2 }));
    expect([c.update(keys(), nav("accept")), c.ask]).toEqual([null, null]);
    // It stays open through a purchase: several things are bought in one visit.
    expect(c.open).toBe(true);
  });

  test("shut, it asks nothing and hears no menu key; opened again it is where it was, on rows that are still there; a reset forgets", () => {
    const c = opened();
    c.update(keys(), nav("right", "down"));
    c.update(keys("buy"), frame());
    expect([c.update(keys(), nav("accept", "down")), c.ask, c.open]).toEqual([null, null, false]);
    expect([c.update(keys("buy"), frame()), c.group, c.focus]).toEqual(["open", 1, 1]);
    c.update(keys("buy"), frame());
    // Fewer groups and rows than it remembers (the other side's list after the swap).
    expect([c.update(keys("buy"), frame({ groups: [["usp-s"]] })), c.group, c.focus]).toEqual(["open", 0, 0]);
    c.reset();
    expect([c.open, c.group, c.focus, c.ask]).toEqual([false, 0, 0, null]);
  });
});

/** Whom the local player may watch while it is down (none while it lives, or with no soldier). */
const watchable = (ctx: { sim: Sim; localId: number }): number[] => {
  const me = ownSoldier(ctx.sim, ctx.localId);
  return me && !me.alive ? mayWatch(ctx.sim.state, me) : [];
};

describe("whom the dead watch", () => {
  test("the living team mates, in roster order — nobody while the player lives, nobody in a mode whose dead do not watch their side", () => {
    const sim = strikeSim();
    const [[a0, a1, a2], [b0]] = sides(sim, 3);
    goLive(sim);
    const ctx = { sim, localId: a1!.id };
    expect(watchable(ctx)).toEqual([]);
    kill(sim, a1!, b0!);
    expect(watchable(ctx)).toEqual([a0!.id, a2!.id]);
    kill(sim, a0!, b0!);
    expect(watchable(ctx)).toEqual([a2!.id]);
    expect(watchable({ sim, localId: -1 })).toEqual([]);
    // Team Deathmatch's dead wait for their own respawn: nobody to watch.
    const tdm = new Sim(STRIKE_YARD, { mode: "tdm", rules: { botsAi: false } });
    const me = addAt(tdm, 3.5, 2.5);
    addAt(tdm, 3.5, 3.5);
    me.alive = false;
    expect(watchable({ sim: tdm, localId: me.id })).toEqual([]);
  });

  test("the one watched stays while it lives; the buttons step on and back, round the ends; one that falls gives way to the next after it", () => {
    expect(nextWatched([], 4, 0)).toBe(-1);
    expect(nextWatched([2, 5, 7], -1, 0)).toBe(2);
    expect([nextWatched([2, 5, 7], 5, 0), nextWatched([2, 5, 7], 5, 1), nextWatched([2, 5, 7], 5, -1)]).toEqual([5, 7, 2]);
    expect([nextWatched([2, 5, 7], 7, 1), nextWatched([2, 5, 7], 2, -1)]).toEqual([2, 7]);
    // The one it watched fell: the next after it in the roster, else the first.
    expect([nextWatched([2, 7], 5, 0), nextWatched([2, 5], 7, 0), nextWatched([5], 5, 1)]).toEqual([7, 2, 5]);
  });
});

type Helper = (...args: unknown[]) => unknown;
const ext = (track: string, name: string): Helper => DEBUG_EXT[track]![name] as unknown as Helper;
interface StrikeDebug {
  open: boolean;
  group: number;
  focus: number;
  said: string;
  money: number | null;
  place: string;
  buy: boolean;
  rebuy: string[];
}
const shown = (): StrikeDebug => ext("strike", "state")() as StrikeDebug;

/** A game of Strike on the small yard, the player with one bot beside it against two; the clocks short. */
function strikeGame(modeOptions = QUICK) {
  const made = games.make({ map: STRIKE_YARD_DEF, mode: STRIKE_MODE, modeOptions, bots: [2, 2], settings: { botsAi: false } });
  const frames = (n: number): void => {
    for (let i = 0; i < n; i++) made.game.advance(1 / 60, false);
  };
  return { ...made, frames, truth: made.game.authority };
}

describe("in a game", () => {
  test("the purse: the player's money, where it stands, and the way to the list while it may buy", () => {
    const { game, frames, truth } = strikeGame();
    frames(2);
    expect(shown()).toEqual({ open: false, group: 0, focus: 0, said: "", money: 800, place: "", buy: true, rebuy: [] });
    // Out of its buy zone, under the yard's named place: no buying there.
    const me = truth.soldier(game.localId)!;
    [me.x, me.y] = [17, 2];
    frames(2);
    expect(shown()).toMatchObject({ place: "North", buy: false });
    [me.x, me.y] = [24.5, 5.5];
    frames(2);
    expect(shown().place).toBe("Site A");
    // In another mode there is no purse.
    const other = games.make({ map: STRIKE_YARD_DEF, mode: "tdm", bots: [0, 1], settings: { botsAi: false } });
    other.game.advance(1 / 60, false);
    expect(shown()).toMatchObject({ money: null, buy: false });
  });

  test("a purchase is asked of the server: its soldier has it with the server's word, and a refusal is said in words", () => {
    const { game, frames, truth } = strikeGame({ ...QUICK, freezeTime: 8 });
    frames(2);
    ext("strike", "buy")("kevlar");
    frames(2);
    const me = truth.soldier(game.localId)!;
    expect([me.armour, me.money, me.bought.map((p) => p.buy)]).toEqual([100, 150, ["kevlar"]]);
    // The game's own picture of its soldier has it too: the list reads it.
    expect(shown()).toMatchObject({ money: 150, said: "" });
    const mine = game.sim.soldier(game.localId)!;
    expect([mine.armour, buyList(game.sim, strike(game.sim), mine as never).groups.flat().find((r) => r.id === "kevlar")]).toEqual([100, { id: "kevlar", name: "Kevlar", price: 650, refused: "room", bought: 1 }]);
    ext("strike", "buy")("ak47");
    frames(1);
    expect(shown().said).toBe("Not enough money");
    // The answer stays a moment, then goes.
    frames(60 * 3);
    expect(shown().said).toBe("");
    ext("strike", "refund")("kevlar");
    frames(2);
    expect([me.armour, me.money, me.bought]).toEqual([0, 800, []]);
  });

  test("R buys again what was bought the round before, as far as the player lacks it, and names what it could not", () => {
    const { game, frames, truth } = strikeGame({ ...QUICK, freezeTime: 3, roundTime: 30, startMoney: 2000 });
    frames(2);
    ext("strike", "rebuy")();
    frames(1);
    expect(shown().said).toBe("Nothing bought in an earlier round");
    for (const id of ["kevlar", "p250", "flash"]) ext("strike", "buy")(id);
    frames(2);
    const me = truth.soldier(game.localId)!;
    expect([me.money, me.bought.map((p) => p.buy), shown().rebuy]).toEqual([850, ["kevlar", "p250", "flash"], []]);
    // The round is lost: the player starts the next with its side's pistol and its money.
    while (strike(truth).phase !== STRIKE_PHASE.Live) frames(1);
    winRound(truth, 1 - me.team);
    while (strike(truth).phase !== STRIKE_PHASE.Freeze) frames(1);
    frames(2);
    const has = (item: string): boolean => me.items.some((it) => it.def === item);
    expect([me.alive, me.armour, has("glock-18"), has("p250"), has("flash"), shown().rebuy]).toEqual([true, 0, true, false, false, ["kevlar", "p250", "flash"]]);
    const money = me.money;
    ext("strike", "rebuy")();
    frames(2);
    expect([me.money, me.bought.map((p) => p.buy), me.armour, has("p250"), has("flash"), shown().said]).toEqual([money - 1150, ["kevlar", "p250", "flash"], 100, true, true, ""]);
    // All of it is there: nothing to buy again.
    ext("strike", "rebuy")();
    frames(1);
    expect(shown().said).toBe("Nothing to buy again");
    // What cannot be paid for is named.
    me.armour = 0;
    me.money = 100;
    frames(1);
    ext("strike", "rebuy")();
    frames(2);
    expect([me.armour, shown().said]).toEqual([0, "Kevlar: Not enough money"]);
  });

  test("the buy key opens the list, which holds the controls; a row's key buys it; B gives them back; the pause menu takes them", () => {
    const { game, input, frames, truth } = strikeGame();
    frames(2);
    expect(game.controlsLive).toBe(true);
    input.pressedNow.add("buy");
    frames(1);
    expect([shown().open, game.controlsLive]).toEqual([true, false]);
    // The wheel walks the rows (Pistols for an attacker: the Glock, the P250 …).
    input.pressedNow.add("next");
    frames(1);
    expect(shown()).toMatchObject({ group: 0, focus: 1 });
    input.pressedNow.add("buy");
    frames(1);
    expect([shown().open, game.controlsLive]).toEqual([false, true]);
    // Open again, the pause menu comes over it: the list shuts and the controls are the pause menu's to give back.
    input.pressedNow.add("buy");
    frames(1);
    game.setPaused(true);
    frames(1);
    expect([shown().open, game.controlsLive]).toEqual([false, false]);
    game.setPaused(false);
    expect(game.controlsLive).toBe(true);
    // The sandbox's panel is no part of the competitive game: its key takes nothing from the list.
    input.pressedNow.add("buy");
    frames(1);
    input.pressedNow.add("panel");
    frames(1);
    expect([shown().open, game.controlsLive]).toEqual([true, false]);
    input.pressedNow.add("buy");
    frames(1);
    expect([shown().open, game.controlsLive]).toEqual([false, true]);
    // Left open as the round goes live, it shuts by itself: the keys are the player's to run with.
    input.pressedNow.add("buy");
    frames(1);
    expect([shown().open, strike(truth).phase]).toEqual([true, STRIKE_PHASE.Freeze]);
    while (strike(truth).phase === STRIKE_PHASE.Freeze) frames(1);
    frames(1);
    expect([shown().open, game.controlsLive, shown().buy]).toEqual([false, true, true]);
    // Buy time still runs: opened again, it stays until that is over.
    input.pressedNow.add("buy");
    frames(1);
    expect(shown().open).toBe(true);
    frames(60);
    expect(shown().open).toBe(true);
    frames(70);
    expect([shown().open, game.controlsLive, shown().buy]).toEqual([false, true, false]);
    // Opened after it (its rows say why nothing can be bought), it shuts when the player is down.
    input.pressedNow.add("buy");
    frames(1);
    expect(shown().open).toBe(true);
    kill(truth, truth.soldier(game.localId)!);
    frames(2);
    expect([shown().open, game.controlsLive]).toEqual([false, true]);
  });

  test("down, the player watches a living team mate — the camera on it, the spectating's buttons to the next — and has its own camera back with the next round", () => {
    const { game, input, renderer, frames, truth } = strikeGame({ ...QUICK, roundTime: 30 });
    const watch = (): { watched: number; mates: number[] } => {
      const { watched, mates } = ext("spectate", "state")() as { watched: number; mates: number[] };
      return { watched, mates };
    };
    while (strike(truth).phase !== STRIKE_PHASE.Live) frames(1);
    frames(2);
    const me = truth.soldier(game.localId)!;
    const mates = truth.state.soldiers.filter((s) => s.team === me.team && s.id !== me.id);
    const foe = truth.state.soldiers.find((s) => s.team !== me.team)!;
    expect([watch(), game.camera.follow]).toEqual([{ watched: -1, mates: [] }, null]);
    // The team mates stand apart, so the camera's place says whom it follows.
    [mates[0]!.x, mates[0]!.y] = [8.5, 2.5];
    [mates[1]!.x, mates[1]!.y] = [8.5, 8.5];
    kill(truth, me, foe);
    frames(3);
    expect(watch()).toEqual({ watched: mates[0]!.id, mates: mates.map((s) => s.id) });
    expect(game.camera.follow).toEqual({ x: 8.5, y: 2.5 });
    // With no pointer on the screen the camera leans where the one watched looks (east: it faces the yard), not
    // toward the fallen body's aim; with one, toward the pointer, as in play.
    expect(game.camera.followAim).toEqual({ x: 8.5 + 4 * Math.cos(mates[0]!.aim), y: 2.5 + 4 * Math.sin(mates[0]!.aim) });
    input.mouseInside = true;
    frames(1);
    expect(game.camera.followAim).toBeNull();
    input.mouseInside = false;
    // The picture has its colour back: the death's drain is all but gone from what is watched.
    game.advance(1 / 60, true);
    expect(renderer.frames.at(-1)!.post.lowHp).toBe(WATCH_DRAIN);
    input.pressedNow.add("spectateNext");
    frames(1);
    expect([watch().watched, game.camera.follow]).toEqual([mates[1]!.id, { x: 8.5, y: 8.5 }]);
    input.pressedNow.add("spectateNext");
    frames(1);
    expect(watch().watched).toBe(mates[0]!.id);
    input.pressedNow.add("spectatePrev");
    frames(1);
    expect(watch().watched).toBe(mates[1]!.id);
    // The one watched falls: the other is watched.
    kill(truth, mates[1]!, foe);
    frames(2);
    expect([watch().watched, watch().mates]).toEqual([mates[0]!.id, [mates[0]!.id]]);
    // The round goes to the player's side; in the next one it is alive, and the camera its own.
    winRound(truth, me.team);
    while (strike(truth).phase !== STRIKE_PHASE.Freeze) frames(1);
    frames(2);
    expect([truth.soldier(game.localId)!.alive, watch(), game.camera.follow, game.camera.followAim]).toEqual([true, { watched: -1, mates: [] }, null, null]);
    game.advance(1 / 60, true);
    expect(renderer.frames.at(-1)!.post.lowHp).toBe(0);
  });
});

describe("the list's picture", () => {
  /** The text of every element of class `cls` under `root`. */
  const texts = (root: FakeElement, cls: string): string[] => root.querySelectorAll<FakeElement>(`.${cls}`).map((n) => n.textContent ?? "");

  test("the money and buy time over the groups' tabs; a row an entry with its price, what cannot be bought dimmed; the note and Refund under them", () => {
    dom = installFakeDom();
    const sim = strikeSim();
    const [[a]] = sides(sim);
    a!.money = 1200;
    expect(buy(sim, strike(sim), a!, "p250")).toBe("");
    const mount = dom.document.getElementById("ui") as unknown as HTMLElement;
    const asked: string[] = [];
    const view = new BuyMenuView(mount, { point: (row) => asked.push(`point ${row}`), press: (row) => asked.push(`press ${row}`), tab: (tab) => asked.push(`tab ${tab}`), refund: () => asked.push("refund") });
    const root = view.root as unknown as FakeElement;
    expect(root.hidden).toBe(true);
    const model = buyList(sim, strike(sim), a!);
    view.render(model, 0, 1, "keys", "");
    expect([root.hidden, root.dataset.nav]).toEqual([false, "keys"]);
    // The layer is told the list is up: the radar, the vitals and the purse step back from under it.
    const layer = mount as unknown as FakeElement;
    expect(layer.classList.contains("has-buymenu")).toBe(true);
    expect([texts(root, "buymenu-money"), texts(root, "buymenu-time")]).toEqual([["$900"], ["0:03 left"]]);
    expect(texts(root, "k-tab-label").length === BUY_GROUPS.length || texts(root, "k-tab").length === BUY_GROUPS.length).toBe(true);
    // The attackers' pistols: the P250 bought and in hand (the Glock it took the place of lies at the buyer's feet, and
    // could be bought again); everything else within what $900 pays for.
    const rows = root.querySelectorAll<FakeElement>(".k-entry");
    expect(texts(root, "buymenu-price")).toEqual(["$200", "$300", "$500", "$500", "$600", "$700"]);
    expect(rows.map((b) => b.classList.contains("is-off"))).toEqual([false, true, false, false, false, false]);
    expect(rows.some((b) => b.classList.contains("is-dear"))).toBe(false);
    expect(texts(root, "buymenu-bought")).toEqual(["bought"]);
    expect([texts(root, "buymenu-note"), (root.querySelector(".buymenu-refund") as FakeElement).hidden]).toEqual([["Bought this round"], false]);
    // Another row in focus: nothing to say of it, nothing to give back.
    view.render(model, 0, 2, "pointer", "");
    expect([texts(root, "buymenu-note"), (root.querySelector(".buymenu-refund") as FakeElement).hidden, root.dataset.nav]).toEqual([[""], true, "pointer"]);
    // The server's answer is the note's while it lasts.
    view.render(model, 0, 2, "pointer", "Not enough money");
    expect(texts(root, "buymenu-note")).toEqual(["Not enough money"]);
    // Clicks are reported, never acted on here.
    rows[3]!.dispatchEvent(fakeEvent("click"));
    (root.querySelector(".buymenu-refund") as FakeElement).dispatchEvent(fakeEvent("click"));
    expect(asked).toEqual(["press 3", "refund"]);
    // Another group: its rows; two of a kind bought are counted.
    buy(sim, strike(sim), a!, "flash");
    buy(sim, strike(sim), a!, "flash");
    view.render(buyList(sim, strike(sim), a!), 4, 0, "keys", "");
    expect([texts(root, "buymenu-price"), texts(root, "buymenu-bought"), texts(root, "buymenu-money")]).toEqual([["$200", "$300", "$300", "$400"], ["× 2"], ["$500"]]);
    // The rifles: every price past the money is marked so (the alarm's red), and the row not to be had.
    view.render(buyList(sim, strike(sim), a!), 2, 0, "keys", "");
    const rifles = root.querySelectorAll<FakeElement>(".k-entry");
    expect(rifles.map((b) => [b.classList.contains("is-off"), b.classList.contains("is-dear")])).toEqual(rifles.map(() => [true, true]));
    expect(texts(root, "buymenu-note")).toEqual(["Not enough money"]);
    // Hidden again; taken out with its match.
    view.render(null, 0, 0, "keys", "");
    expect([root.hidden, layer.classList.contains("has-buymenu")]).toEqual([true, false]);
    view.render(model, 0, 0, "keys", "");
    expect(layer.classList.contains("has-buymenu")).toBe(true);
    view.dispose();
    expect([dom.document.querySelector(".buymenu"), layer.classList.contains("has-buymenu")]).toEqual([null, false]);
  });
});
