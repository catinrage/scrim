/**
 * Zero-VPS Networking — Dropped-player reconnect & seat hold tests (`src/server/seat-hold.ts`,
 * `src/server/match-server.ts`, `src/client/join/reconnect-tokens.ts`, `src/ui/link-notice.ts`,
 * `src/ui/shell/join-screen.ts`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import { configOf, parseArgs as serverArgs } from "../server/config";
import { clearReconnectTokens, forgetReconnectToken, getReconnectToken, rememberReconnectToken } from "../src/client/join/reconnect-tokens";
import { DEFAULT_SEAT_HOLD_S, generateReconnectToken, RECONNECT_TOKEN_LENGTH, resolveSeatHoldSeconds, SeatHoldLedger } from "../src/server/seat-hold";
import { flagOf, ruleById, variableOf } from "../src/sim/match-rules";
import { DEFAULT_RULES } from "../src/sim/state";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_PHASE } from "../src/sim/strike/types";
import { LinkNoticeView } from "../src/ui/link-notice";
import { joinView } from "../src/ui/shell/join-screen";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { held, type Held } from "./holding-fixtures";
import { killTeam } from "./net-strike-fixtures";

const QUICK_STRIKE = { freezeTime: 1, roundTime: 60, overTime: 1, buyTime: 2 } as const;
const strikePhase = (h: Held): string => strikeOf(h.dedicated.match.sim.state)!.phase;

describe("Seat hold rule (mp.seat_hold_s) & cryptographic token generation", () => {
  test("mp.seat_hold_s defaults to 90s and is configurable via match rules and server flags", () => {
    const def = ruleById("seatHoldS")!;
    expect(def).toBeDefined();
    expect(variableOf(def)).toBe("mp.seat_hold_s");
    expect(flagOf(def)).toBe("seat-hold-s");
    expect(DEFAULT_RULES.seatHoldS).toBe(DEFAULT_SEAT_HOLD_S);
    expect(DEFAULT_SEAT_HOLD_S).toBe(90);

    const parsed = serverArgs(["--seat-hold-s=45"]);
    const built = configOf(undefined, parsed.values);
    expect([parsed.errors, built.errors]).toEqual([[], []]);
    expect(built.config.matchRules.seatHoldS).toBe(45);

    expect(resolveSeatHoldSeconds({ seatHoldS: 90 })).toBe(90);
    expect(resolveSeatHoldSeconds({ seatHoldS: 90 }, 30)).toBe(30);
    expect(resolveSeatHoldSeconds({ seatHoldS: 0 })).toBe(0);
  });

  test("generateReconnectToken issues unique 192-bit cryptographic hex tokens", () => {
    const a = generateReconnectToken();
    const b = generateReconnectToken();
    expect(a.length).toBe(RECONNECT_TOKEN_LENGTH);
    expect(b.length).toBe(RECONNECT_TOKEN_LENGTH);
    expect(/^[0-9a-f]{48}$/.test(a)).toBe(true);
    expect(a).not.toBe(b);
  });

  test("SeatHoldLedger captures and restores score row, Strike money, armour, helmet, and inventory", () => {
    const h = held({ mode: "strike", map: "dust-yard", bots: "1v1", maxPlayers: 2, modeOptions: QUICK_STRIKE });
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(0.1);
    const body = h.dedicated.match.sim.soldier(ada.you)!;
    body.kills = 7;
    body.deaths = 2;
    body.assists = 3;
    body.money = 4750;
    body.armour = 100;
    body.helmet = true;

    const ledger = new SeatHoldLedger();
    const snap = ledger.capture(1, body);
    expect(snap).toMatchObject({ seatId: 1, soldierId: body.id, name: "Ada", team: body.team, kills: 7, deaths: 2, assists: 3, money: 4750, armour: 100, helmet: true });

    // Simulate bench reset wiping loadout/economy.
    body.kills = 0;
    body.money = 800;
    body.armour = 0;
    body.helmet = false;
    body.items = [];

    const restored = ledger.restore(1, body, true);
    expect(restored).not.toBeNull();
    expect([body.kills, body.deaths, body.assists, body.money, body.armour, body.helmet, body.items.length]).toEqual([7, 2, 3, 4750, 100, true, snap.items.length]);
    expect(ledger.size).toBe(0);
  });
});

describe("Mid-match disconnect, placeholder bot guard, and seamless Strike reconnect", () => {
  test("holds seat for mp.seat_hold_s, preserves score row & Strike economy across rounds, and rebinds on reconnect", () => {
    const h = held({ mode: "strike", map: "dust-yard", bots: "1v1", maxPlayers: 2, modeOptions: QUICK_STRIKE, rules: { seatHoldS: 90 } });
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada", "10.0.0.1");
    const bo = h.join("Bo", "10.0.0.2");
    ada.ready(0);
    bo.ready(1);
    expect(ada.hello.hold).toBe(90);
    expect(ada.hello.resume?.length).toBe(RECONNECT_TOKEN_LENGTH);

    for (let i = 0; i < 300 && strikePhase(h) !== STRIKE_PHASE.Live; i++) h.pass(1 / 64);
    const body = sim.soldier(ada.you)!;
    body.kills = 4;
    body.deaths = 1;
    body.assists = 2;
    body.money = 5200;
    body.armour = 100;
    body.helmet = true;
    const savedTeam = body.team;
    const savedItems = body.items.map((it) => it.def);
    const token = ada.hello.resume!;

    // Human disconnects mid-match: placeholder bot guards the soldier and SeatHoldLedger captures state.
    ada.cut();
    h.pass(0.25);
    expect([body.isBot, body.away, h.dedicated.match.seatHold.size]).toEqual([true, true, 1]);

    // Advance while placeholder bot guards the soldier in the live round.
    h.pass(5);
    expect([body.isBot, body.away, body.money]).toEqual([true, true, 5200]);

    // Reconnect within the 90s hold window with valid token: seamlessly rebound to held soldier (not spectator/new joiner).
    const res = ada.back(token);
    expect(res?.t).toBe("hello");
    expect([ada.hello.resumed, ada.hello.you, ada.hello.watch]).toEqual([true, body.id, undefined]);
    expect([body.isBot, body.away, body.team, body.kills, body.deaths, body.assists]).toEqual([false, undefined, savedTeam, 4, 1, 2]);
    expect(body.money).toBe(5200);
    expect(body.items.map((it) => it.def)).toEqual(savedItems);
    expect(h.dedicated.match.seatHold.size).toBe(0);
    // And across a round win, Strike's economy continues seamlessly on the same soldier.
    killTeam(sim, 1);
    for (let i = 0; i < 400 && strikeOf(sim.state)!.round < 2; i++) h.pass(1 / 64);
    expect(body.money).toBeGreaterThan(5200);
  });

  test("console mp.seat_hold_s updates hold window live and expiration releases seat & invalidates token", () => {
    const h = held({ mode: "tdm", map: "dust-yard", bots: "2v2", maxPlayers: 4 });
    h.dedicated.run("mp.seat_hold_s 15");
    expect(h.dedicated.settings.reconnectTime).toBe(15);

    const ada = h.join("Ada");
    ada.ready(0);
    expect(ada.hello.hold).toBe(15);
    const token = ada.hello.resume!;
    h.pass(0.2);

    ada.cut();
    h.pass(10);
    expect(h.dedicated.status().held).toBe(1);
    h.pass(6);
    expect(h.dedicated.status().held).toBe(0);
    expect(h.dedicated.match.seatHold.size).toBe(0);
    expect(ada.back(token)).toMatchObject({ t: "refused", reason: "resume" });
  });
});

describe("Client reconnect token memory & auto-reconnect prompt UI", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    clearReconnectTokens();
    dom?.restore();
    dom = null;
  });

  test("remembers tokens per normalized server address in memory, expires after holdS, and forgets on leave", () => {
    const t0 = 10_000;
    rememberReconnectToken("192.168.1.20:4477", "a".repeat(48), 90, t0);
    expect(getReconnectToken("ws://192.168.1.20:4477", t0 + 30_000)).toEqual({ token: "a".repeat(48), remainingS: 60 });
    expect(getReconnectToken("192.168.1.20:4477", t0 + 91_000)).toBeNull();

    rememberReconnectToken("192.168.1.20", "b".repeat(48), 90, t0);
    expect(getReconnectToken("ws://192.168.1.20:4477", t0 + 1000)?.token).toBe("b".repeat(48));
    forgetReconnectToken("192.168.1.20");
    expect(getReconnectToken("192.168.1.20", t0 + 1000)).toBeNull();
  });

  test("LinkNoticeView renders clickable Reconnect now button on unexpected drop and JoinScreen shows Reconnect when token is held", () => {
    dom = installFakeDom();
    const mount = dom.document.createElement("div") as unknown as HTMLElement;
    let clicked = 0;
    const notice = new LinkNoticeView(mount, () => {
      clicked++;
    });
    notice.render({ phase: "lost", seconds: 3, left: 87 }, true);
    const btn = (mount as unknown as FakeElement).querySelector('[data-action="reconnect"]') as unknown as FakeElement;
    expect(btn).not.toBeNull();
    expect(btn.hidden).toBe(false);
    expect(btn.textContent).toBe("Reconnect now");
    btn.dispatchEvent(fakeEvent("click", { target: btn }));
    expect(clicked).toBe(1);

    // Quiet phase does not show the Reconnect button.
    notice.render({ phase: "quiet", seconds: 2, left: 0 }, true);
    expect(btn.hidden).toBe(true);
    notice.dispose();

    // JoinScreen failure modal shows "Reconnect" when canReconnect is true.
    const modal = joinView(
      {
        kind: "failed",
        address: "192.168.1.20:4477",
        failure: { kind: "closed", title: "Connection lost", message: "The connection to the server was lost." },
        retry: () => {},
        leave: () => {},
        canReconnect: true,
      },
      0,
    )!;
    expect(modal.answers[0]).toEqual({ id: "retry", label: "Reconnect" });
    expect(modal.text).toContain("seat is held");
  });
});
