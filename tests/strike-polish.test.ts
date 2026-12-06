/**
 * Strike flagship polish tests (M6):
 * - Smart bot economy (eco, force, full, pistol; defuse kit & helmet buying)
 * - Tactical roles & site coverage (entry/support/lurker, balanced A/B anchors + mid rotator)
 * - Freeze-time team switch without death penalty & preserved K/D/A score row (and 1-bomb invariant)
 * - Buy menu polish (kill rewards, owned/affordability states, team economy summary) & HUD round-history strip
 * - Multi-round 5v5 soak on Dust Strike (money >= 0, exactly one bomb, no NaNs, no stuck bots, balanced rounds)
 */
import { afterEach, describe, expect, test } from "bun:test";
import { DUST_STRIKE, STRIKE_SPOTS } from "../src/maps/dust-strike";
import { parseMap } from "../src/sim/map-parser";
import { Sim } from "../src/sim/sim";
import { DEFUSE_KIT } from "../src/sim/content/strike-bomb";
import { ITEMS } from "../src/sim/content";
import { botBuy, BUY_CALL, ecoReserve, teamBuyCall } from "../src/sim/strike/bots";
import { mindOf, takeNews } from "../src/sim/strike/bot-team";
import { ROLE, TACTIC } from "../src/sim/strike/bot-types";
import { buy } from "../src/sim/strike/buy";
import { strikeProblems } from "../src/sim/strike/invariants";
import { STRIKE_SIDE } from "../src/sim/strike/map";
import { strikeOf } from "../src/sim/strike/state";
import { STRIKE_MODE, STRIKE_PHASE } from "../src/sim/strike/types";
import { TICK_DT } from "../src/sim/types";
import { roundMark, strikeHud } from "../src/client/looks/mode-hud-strike";
import { barHtml, historyHtml } from "../src/ui/mode-hud";
import { BuyMenuView, teamEconomyHtml } from "../src/ui/buy-menu";
import { buyList, killRewardFor, rewardText, rowState, teamEconomy } from "../src/ui/buy-menu-model";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { held } from "./holding-fixtures";
import { runTicks } from "./sim-fixtures";
import { goLive, QUICK, sides, strike, strikeSim, winRound, until } from "./strike-fixtures";
import { bombOf, plant, stand } from "./strike-bomb-fixtures";

const MAP = parseMap(DUST_STRIKE);

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

function hasDef(s: { readonly items: readonly { readonly def: string }[] }, def: string): boolean {
  return s.items.some((it) => it.def === def);
}

function hasPrimary(s: { readonly items: readonly { readonly def: string }[] }): boolean {
  return s.items.some((it) => ITEMS.get(it.def).category === "primary");
}

function grenadeCount(s: { readonly items: readonly { readonly def: string; readonly count: number }[] }): number {
  let n = 0;
  for (const it of s.items) if (ITEMS.get(it.def).category === "grenade") n += it.count;
  return n;
}

describe("Strike bot economy brain", () => {
  test("calls eco when team bank is low, preserves eco reserve, and only spends surplus on light gear", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 4 });
    const [[a0, a1, a2, a3, a4]] = sides(sim, 5, true);
    const st = strike(sim);
    st.round = 2;
    st.losses[0] = 1; // Next loss pays $1,900 -> reserve is $2,100
    const reserve = ecoReserve(st, 0);
    expect(reserve).toBe(2100);
    // Low-bank teammates save completely; one richer teammate spends only surplus above reserve.
    for (const s of [a0!, a1!, a2!, a3!]) s.money = 1900;
    a4!.money = 2800; // $700 surplus
    expect(teamBuyCall(sim, st, 0)).toBe(BUY_CALL.Eco);
    for (const s of [a0!, a1!, a2!, a3!, a4!]) botBuy(sim, st, s, BUY_CALL.Eco);
    for (const s of [a0!, a1!, a2!, a3!]) {
      expect(s.money).toBe(1900);
      expect(hasPrimary(s)).toBe(false);
    }
    expect(a4!.money).toBeGreaterThanOrEqual(reserve);
    expect(a4!.money).toBeLessThan(2800);
    expect(a4!.armour === 100 || hasDef(a4!, "p250") || hasDef(a4!, "tec-9")).toBe(true);
  });

  test("calls force buy on the final round before halftime and on match point", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 7, rounds: 12, freezeTime: 4 });
    const [[a0, a1, a2], [d0, d1, d2]] = sides(sim, 3, true);
    const st = strike(sim);
    // Final round before halftime (round 6 of 12): force buy even at $2,400.
    st.round = 6;
    for (const s of [a0!, a1!, a2!, d0!, d1!, d2!]) s.money = 2400;
    expect(teamBuyCall(sim, st, 0)).toBe(BUY_CALL.Force);
    expect(teamBuyCall(sim, st, 1)).toBe(BUY_CALL.Force);
    botBuy(sim, st, a0!, BUY_CALL.Force);
    expect(a0!.money).toBeLessThan(1200);
    expect(hasPrimary(a0!) || a0!.armour === 100).toBe(true);

    // Match point (scoreLimit - 1 = 6): force buy even on a non-halftime round.
    st.round = 9;
    sim.state.teams[1]!.score = 6;
    expect(teamBuyCall(sim, st, 0)).toBe(BUY_CALL.Force);
  });

  test("full buy equips rifles, kevlar+helmet, defender defuse kits, utility, and at most one AWP when rich", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 4 });
    const [attackers, defenders] = sides(sim, 5, true);
    const st = strike(sim);
    st.round = 4;
    for (const s of attackers) s.money = 7500;
    for (const s of defenders) s.money = 7500;
    expect([teamBuyCall(sim, st, 0), teamBuyCall(sim, st, 1)]).toEqual([BUY_CALL.Full, BUY_CALL.Full]);
    runTicks(sim, Math.round(1.1 / TICK_DT));
    expect(st.botsBought).toBe(1);
    for (const s of [...attackers, ...defenders]) {
      expect(hasPrimary(s)).toBe(true);
      expect(s.armour).toBe(100);
      expect(s.helmet).toBe(true);
      expect(grenadeCount(s)).toBeGreaterThanOrEqual(2);
    }
    // Defenders buy 2-3 defuse kits; attackers buy none.
    const defKits = defenders.filter((s) => hasDef(s, DEFUSE_KIT.id)).length;
    const attKits = attackers.filter((s) => hasDef(s, DEFUSE_KIT.id)).length;
    expect(defKits).toBeGreaterThanOrEqual(2);
    expect(defKits).toBeLessThanOrEqual(3);
    expect(attKits).toBe(0);
    // At most 1 AWP per side even when everyone can afford one.
    expect(attackers.filter((s) => hasDef(s, "awp")).length).toBeLessThanOrEqual(1);
    expect(defenders.filter((s) => hasDef(s, "awp")).length).toBeLessThanOrEqual(1);
  });

  test("defender with whole kevlar upgrades to helmet for $350 and buys a defuse kit", () => {
    const sim = strikeSim({ ...QUICK, freezeTime: 4 });
    const [[], [d]] = sides(sim, 1, true);
    const st = strike(sim);
    st.round = 4;
    d!.money = 5000;
    buy(sim, st, d!, "m4a1s");
    buy(sim, st, d!, "kevlar");
    expect([d!.armour, d!.helmet, hasDef(d!, DEFUSE_KIT.id)]).toEqual([100, false, false]);
    botBuy(sim, st, d!, BUY_CALL.Full);
    expect([d!.armour, d!.helmet, hasDef(d!, DEFUSE_KIT.id)]).toEqual([100, true, true]);
  });
});

describe("Strike bot roles & site coverage", () => {
  test("5v5 assigns coordinated attacker roles (entry, support, lurker) and balanced defender A/B anchors + mid rotator", () => {
    const sim = new Sim(MAP, { seed: 77, mode: STRIKE_MODE, modeOptions: { freezeTime: 1, overTime: 2 } });
    const attackers = Array.from({ length: 5 }, (_, i) => sim.addSoldier({ name: `r${i}`, team: 0, isBot: true }));
    const defenders = Array.from({ length: 5 }, (_, i) => sim.addSoldier({ name: `t${i}`, team: 1, isBot: true }));
    goLive(sim);
    const st = strike(sim);
    const attMinds = attackers.map((s) => mindOf(sim, st, s, s.bot!)!);
    const defMinds = defenders.map((s) => mindOf(sim, st, s, s.bot!)!);

    // Attackers: coordinated target site, valid tactic, 1 entry fragger, support(s), and optional lurker.
    const goals = new Set(attMinds.map((m) => m.goal));
    expect(goals.size).toBe(1);
    expect([0, 1]).toContain(attMinds[0]!.goal);
    expect([TACTIC.Execute, TACTIC.Split] as readonly string[]).toContain(attMinds[0]!.tactic);
    expect(attMinds.filter((m) => m.role === ROLE.Entry).length).toBe(1);
    expect(attMinds.filter((m) => m.role === ROLE.Support).length).toBeGreaterThanOrEqual(2);
    for (const m of attMinds) {
      expect([ROLE.Entry, ROLE.Support, ROLE.Lurker] as readonly string[]).toContain(m.role);
      if (m.role === ROLE.Lurker) expect(m.site).not.toBe(m.goal);
    }

    // Defenders: 1 mid rotator (site === -1) + 4 anchors split evenly 2 on A and 2 on B.
    const rotators = defMinds.filter((m) => m.role === ROLE.Rotator);
    const anchors = defMinds.filter((m) => m.role === ROLE.Anchor);
    expect(rotators.length).toBe(1);
    expect(rotators[0]!.site).toBe(-1);
    expect(anchors.length).toBe(4);
    expect(anchors.filter((m) => m.site === 0).length).toBe(2);
    expect(anchors.filter((m) => m.site === 1).length).toBe(2);

    // When bomb is planted on Site A, mid rotator receives immediate call to Site A.
    sim.state.rules.botsAi = false;
    const carrier = attackers.find((s) => hasDef(s, "c4"))!;
    stand(sim, carrier, STRIKE_SPOTS.siteA.x, STRIKE_SPOTS.siteA.y);
    plant(sim, carrier);
    expect(bombOf(sim).state).toBe("planted");
    const rotSoldier = defenders[defMinds.findIndex((m) => m.role === ROLE.Rotator)]!;
    takeNews(sim, st, rotSoldier, rotSoldier.bot!.strike!);
    expect(rotSoldier.bot!.strike!.next).toBe(0);
  });
});

describe("Strike freeze-time team switch & score row preservation", () => {
  test("switching sides during Strike freeze respawns cleanly without charging a death, preserves K/D/A, clears inherited bot score, and keeps the 1-bomb invariant", () => {
    const h = held({
      mode: STRIKE_MODE,
      map: "dust-yard",
      bots: "2v2",
      maxPlayers: 4,
      modeOptions: { freezeTime: 6, roundTime: 60, overTime: 1, buyTime: 6 },
    });
    const sim = h.dedicated.match.sim;
    const ada = h.join("Ada");
    ada.ready(0);
    h.pass(0.1);
    expect(strikeOf(sim.state)!.phase).toBe(STRIKE_PHASE.Freeze);

    // Seed Ada's existing match score row before switching.
    const oldId = ada.you;
    const oldBody = sim.soldier(oldId)!;
    oldBody.kills = 7;
    oldBody.deaths = 2;
    oldBody.assists = 3;

    const deathEvents: unknown[] = [];
    sim.events.on("death", (e) => void deathEvents.push(e));

    // Switch from team 0 (Attackers) to team 1 (Defenders) during Freeze.
    ada.driver.change(1);
    h.pass(1 / 64);

    const newBody = sim.soldier(ada.you)!;
    expect(deathEvents).toEqual([]);
    expect([newBody.team, newBody.alive, newBody.isBot, newBody.name]).toEqual([1, true, false, "Ada"]);
    expect([newBody.kills, newBody.deaths, newBody.assists]).toEqual([7, 2, 3]);
    // Old body left to bot stays alive and does not duplicate Ada's score row.
    expect([oldBody.alive, oldBody.isBot, oldBody.kills, oldBody.deaths, oldBody.assists]).toEqual([true, true, 0, 0, 0]);
    expect(strikeProblems(sim.state)).toEqual([]);

    // Switch back from Defenders to Attackers during Freeze (even if the replaced bot carried the bomb).
    ada.driver.change(0);
    h.pass(1 / 64);
    const backBody = sim.soldier(ada.you)!;
    expect(deathEvents).toEqual([]);
    expect([backBody.team, backBody.alive, backBody.kills, backBody.deaths, backBody.assists]).toEqual([0, true, 7, 2, 3]);
    expect(strikeProblems(sim.state)).toEqual([]);
  });
});

describe("Strike buy menu & HUD polish", () => {
  test("buy menu exposes kill reward bonuses, owned/affordability states, and team economy summary without leaking private teammate cash", () => {
    dom = installFakeDom();
    const sim = strikeSim({ ...QUICK, freezeTime: 6 });
    const [[me, mate], [foe]] = sides(sim, 2, true);
    me!.money = 4000;
    mate!.money = 4200;
    foe!.money = 5000;
    const st = strike(sim);
    buy(sim, st, mate!, "ak47");
    buy(sim, st, mate!, "kevlar-helmet");
    runTicks(sim, 1);

    // Kill rewards match CS2 economy rules.
    expect([killRewardFor("ak47"), killRewardFor("mac10"), killRewardFor("nova"), killRewardFor("awp"), killRewardFor("kevlar"), killRewardFor("smoke")]).toEqual([300, 600, 900, 100, null, null]);
    expect([rewardText(600), rewardText(600, true), rewardText(null)]).toEqual(["+$600/kill", "+$600", ""]);

    // Buy list model includes team economy (team bank & mate loadouts, private mate cash hidden).
    const model = buyList(sim, st, me!);
    expect(model.team).toBeDefined();
    expect(model.team!.bank).toBe(st.funds[0]!);
    expect(model.team!.nextLoss).toBe(1900);
    const mateRow = model.team!.mates.find((m) => m.id === mate!.id)!;
    expect([mateRow.weapon, mateRow.armour, mateRow.helmet, mateRow.money]).toEqual(["AK-47", 100, true, null]);
    const myRow = model.team!.mates.find((m) => m.mine)!;
    expect([myRow.money, myRow.weapon]).toEqual([me!.money, "Glock-18"]);

    // Row states distinguish ok, owned, dear, and bought.
    const pistols = model.groups[0]!;
    expect(rowState(pistols.find((r) => r.id === "glock-18")!)).toBe("owned");
    expect(rowState(pistols.find((r) => r.id === "p250")!)).toBe("ok");
    const rifles = model.groups[2]!;
    expect(rowState(rifles.find((r) => r.id === "awp")!)).toBe("dear");

    // DOM rendering prints kill reward, owned badge, and team economy summary.
    const mount = document.createElement("div");
    const view = new BuyMenuView(mount, { point: () => {}, press: () => {}, tab: () => {}, refund: () => {} });
    view.render(model, 0, 0, "keys", "");
    expect(mount.querySelector(".buymenu-owned")?.textContent).toBe("owned");
    expect(mount.querySelector(".buymenu-reward")?.textContent).toBe("+$300");
    expect(mount.querySelector(".buymenu-reward-line")?.textContent).toBe("Kill reward +$300/kill");
    expect(mount.textContent).toContain("Team bank");
    expect(mount.textContent).toContain("Glock-18");
    expect(mount.textContent).toContain("AK-47");
    expect(teamEconomyHtml(teamEconomy(sim, st, me!))).toContain("K+H");
    view.dispose();
  });

  test("Strike HUD renders round history / win-reason strip with halftime divider and phase dress cues", () => {
    const sim = strikeSim({ ...QUICK, scoreLimit: 3, rounds: 4 });
    const [[a], [b]] = sides(sim);
    expect(strikeHud(sim.state, a!.id)!.dress).toBe("freeze");
    expect([roundMark("eliminated"), roundMark("time"), roundMark("exploded"), roundMark("defused")]).toEqual(["×", "◷", "✹", "✓"]);

    // Play 2 rounds (completing half 1 of 4 rounds -> halfBreak at round 2).
    goLive(sim);
    winRound(sim, 0);
    const overBar = strikeHud(sim.state, a!.id)!;
    expect(overBar.dress).toBe("round-over");
    expect(overBar.history?.length).toBe(1);
    expect(overBar.history![0]!.mark).toBe("×");

    until(sim, STRIKE_PHASE.Freeze);
    goLive(sim);
    winRound(sim, 1);
    const h2Bar = strikeHud(sim.state, b!.id)!;
    expect(h2Bar.history?.length).toBe(2);
    expect(h2Bar.history![1]!.halfBreak).toBe(true);
    const html = barHtml(h2Bar);
    expect(html).toContain('class="mode-history"');
    expect(html).toContain('class="mode-history-half"');
    expect(historyHtml(h2Bar.history!)).toContain('data-reason="eliminated"');
  });
});

describe("Strike 5v5 multi-round Dust Strike soak", () => {
  test(
    "multi-round 5v5 bot match preserves every invariant (money >= 0, one bomb, finite state, zero stuck bots, both sides win)",
    () => {
      const sim = new Sim(MAP, {
        seed: 2026,
        mode: STRIKE_MODE,
        modeOptions: { freezeTime: 2, overTime: 2, scoreLimit: 7 },
        rules: { botDifficulty: "normal" },
      });
      for (let i = 0; i < 5; i++) {
        sim.addSoldier({ name: `raider${i}`, team: 0, isBot: true });
        sim.addSoldier({ name: `task${i}`, team: 1, isBot: true });
      }
      let attWins = 0;
      let defWins = 0;
      let plants = 0;
      const problems: string[] = [];
      const stuck: string[] = [];
      const since = new Map<number, { x: number; y: number; tick: number; shots: number; mx: number; my: number }>();

      sim.events.on("bomb", (e) => {
        if (e.what === "planted") plants++;
      });
      sim.events.on("strike", (e) => {
        if (e.what !== "won") return;
        if (e.side === STRIKE_SIDE.Attackers) attWins++;
        else defWins++;
      });

      const none = new Map();
      const maxTicks = Math.round(420 / TICK_DT);
      for (let t = 1; t <= maxTicks; t++) {
        sim.step(none);
        const bad = strikeProblems(sim.state);
        if (bad.length > 0 && problems.length < 5) problems.push(`tick ${t}: ${bad.join("; ")}`);
        if (t % 32 === 0) {
          const st = strikeOf(sim.state)!;
          const live = st.phase === STRIKE_PHASE.Live;
          for (const s of sim.state.soldiers) {
            expect(s.money).toBeGreaterThanOrEqual(0);
            expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.hp)).toBe(true);
            const m = s.bot?.strike;
            const prev = since.get(s.id);
            const moved = !prev || Math.hypot(s.x - prev.x, s.y - prev.y) > 1 || s.shotCount !== prev.shots || prev.mx !== m?.x || prev.my !== m?.y;
            if (!live || !s.alive || !m || s.busy || moved) {
              since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount, mx: m?.x ?? -1, my: m?.y ?? -1 });
            } else if ((t - prev.tick) * TICK_DT > 8 && Math.hypot(s.x - m.x, s.y - m.y) > 2) {
              stuck.push(`${s.name} (${m.role}) at ${s.x.toFixed(1)},${s.y.toFixed(1)}`);
              since.set(s.id, { x: s.x, y: s.y, tick: t, shots: s.shotCount, mx: m.x, my: m.y });
            }
          }
          if (st.phase === STRIKE_PHASE.End) break;
        }
      }

      const totalRounds = attWins + defWins;
      expect(totalRounds).toBeGreaterThanOrEqual(7);
      expect(attWins).toBeGreaterThanOrEqual(1);
      expect(defWins).toBeGreaterThanOrEqual(1);
      expect(plants).toBeGreaterThanOrEqual(2);
      expect(problems).toEqual([]);
      expect(stuck).toEqual([]);
    },
    60_000,
  );
});
