/**
 * What the HUD says of the bomb (docs/plan M6.4; ui/bomb-model.ts, client/strike/bomb-marks.ts, ui/strike-hud.ts): the
 * line for each state — carried, dropped, planted with its seconds, being defused, defused —, the hint — the bomb in
 * hand: hold Fire to plant it, or why not here; else by what E would do —, the markers a side is shown (the planted bomb
 * everyone's, a dropped one its own side's; still: no ring pulses round them), and the line's DOM.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { iconOf } from "../src/client/looks";
import { bombMarks } from "../src/client/strike/bomb-marks";
import { putIn } from "../src/sim/loadout";
import { BOMB_STATE } from "../src/sim/strike/bomb-types";
import { interactable } from "../src/sim/world/interact";
import { bombHint, bombLine, BOMB_URGENT } from "../src/ui/bomb-model";
import { strikeHud } from "../src/client/looks/mode-hud-strike";
import { StrikeHud } from "../src/ui/strike-hud";
import { installFakeDom, type FakeDom } from "./fake-dom";
import { runTicks } from "./sim-fixtures";
import { bombOf, DEFUSE, FUSE, holdFire, holdUse, KIT, liveRound, PLANT, plantedRound, stand, takeInHand } from "./strike-bomb-fixtures";
import { kill, SPOT, winRound } from "./strike-fixtures";

describe("the HUD's line for the bomb", () => {
  test("carried: by you, or by a team mate by name; nothing to the other side", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    expect(bombLine(sim, carrier, sim.state.time)).toEqual({ text: "You carry the bomb", tone: "carry" });
    // An enemy who sees the carrier sees it on his back: the HUD tells him nothing of it.
    expect(bombLine(sim, def[0]!, sim.state.time)).toBeNull();
    expect(bombLine(sim, mate!, sim.state.time)).toEqual({ text: `${carrier.name} carries the bomb`, tone: "carry" });
    expect(bombLine(sim, undefined, sim.state.time)?.tone).toBe("carry");
  });

  test("dropped: how far from the viewer; planted: no exact countdown for players (spectators keep seconds + urgent); being defused; defused", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    stand(sim, mate!, SPOT.site.x - 10, SPOT.site.y);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    expect(bombLine(sim, mate!, sim.state.time)).toEqual({ text: "Bomb dropped · 10 m", tone: "drop" });
    const planted = plantedRound(2);
    const { sim: s, bomb, def: d } = planted;
    // Players see the site without any numeric countdown (CS rules); spectators still see the exact seconds.
    expect(bombLine(s, planted.mate!, s.state.time)).toEqual({ text: "Bomb planted · A", tone: "planted" });
    expect(bombLine(s, undefined, s.state.time)).toEqual({ text: `Bomb planted · A · ${(bomb.until - s.state.time).toFixed(1)} s`, tone: "planted" });
    stand(s, d[0]!, bomb.x + 0.8, bomb.y);
    holdUse(s, d[0]!, 0.2);
    expect(bombLine(s, planted.mate!, s.state.time)).toEqual({ text: "Bomb planted · A · being defused", tone: "planted" });
    runTicks(s, Math.round((FUSE - BOMB_URGENT - 3) * 64));
    holdUse(s, d[0]!, 0.05);
    bomb.until = s.state.time + BOMB_URGENT - 1;
    // Spectators get urgent tone under BOMB_URGENT; players keep non-leaking planted tone and judge by beep tempo.
    expect(bombLine(s, planted.mate!, s.state.time)?.tone).toBe("planted");
    expect(bombLine(s, undefined, s.state.time)?.tone).toBe("urgent");
    // Unspotted bomb (absent from a defender's replica) still announces "Bomb planted" without leaking the site.
    const unspotted = { state: s.state, world: { all: () => [] } } as unknown as typeof s;
    expect(bombLine(unspotted, d[0]!, s.state.time)).toEqual({ text: "Bomb planted", tone: "planted" });
    bomb.state = BOMB_STATE.Defused;
    expect(bombLine(s, planted.mate!, s.state.time)).toEqual({ text: "Bomb defused", tone: "safe" });
  });
});

describe("the bomb's icon", () => {
  test("what the blast killed shows the bomb in the kill feed: the icon is its definition's id", () => {
    expect(iconOf("c4")).toBe("c4");
    expect(iconOf("defuse-kit")).toBe("defuse-kit");
  });
});

describe("the match's bar", () => {
  test("planted: the round's line says so without leaking the countdown clock to players (spectators keep the clock); the end in the bomb's words", () => {
    const { sim, bomb, def, carrier } = plantedRound(2);
    const bar = strikeHud(sim.state, carrier.id)!;
    expect(bar.goal).toBe("Round 1 · Bomb planted");
    expect(bar.clock).toBeNull();
    expect(strikeHud(sim.state, def[0]!.id)!.clock).toBeNull();
    const specBar = strikeHud(sim.state, -1)!;
    expect(specBar.clock!.seconds).toBeCloseTo(bomb.until - sim.state.time, 6);
    expect(specBar.clock!.urgent).toBe(true);
    const d = def[0]!;
    stand(sim, d, bomb.x + 0.8, bomb.y);
    holdUse(sim, d, DEFUSE + 0.2);
    expect(strikeHud(sim.state, carrier.id)!.goal).toBe("Round 1 · Task Force take it · the bomb was defused");
  });
});

describe("the hint", () => {
  test("the bomb in hand: hold Fire to plant it in a site, with the time — outside one, or out of a live round, why not; nothing while it is on his back, or planting", () => {
    const { sim, carrier } = liveRound(2);
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    expect(bombHint(sim, carrier, interactable(sim, carrier))).toBe("");
    takeInHand(sim, carrier);
    expect(bombHint(sim, carrier, interactable(sim, carrier))).toBe(`Hold [LMB] Plant the bomb · ${PLANT} s`);
    holdFire(sim, carrier, 0.2);
    expect(bombHint(sim, carrier, interactable(sim, carrier))).toBe("");
    runTicks(sim, 1);
    stand(sim, carrier, SPOT.mid.x, SPOT.mid.y);
    expect(bombHint(sim, carrier, interactable(sim, carrier))).toBe("Plant the bomb in a site");
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    winRound(sim, 0);
    expect(bombHint(sim, carrier, interactable(sim, carrier))).toBe("The round is not on");
  });

  test("a dropped bomb: an attacker may pick it up with E; a defender is told nothing", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    const bomb = bombOf(sim);
    stand(sim, mate!, bomb.x + 1, bomb.y);
    expect(bombHint(sim, mate!, interactable(sim, mate!))).toBe("[E] Pick up the bomb");
    stand(sim, def[1]!, bomb.x - 1, bomb.y);
    expect(bombHint(sim, def[1]!, interactable(sim, def[1]!))).toBe("");
  });

  test("a defender at a planted one: hold E to defuse, with the kit's shorter time said; nothing while its hands are busy", () => {
    const { sim, bomb, def } = plantedRound(2);
    const d = def[0]!;
    stand(sim, d, bomb.x + 0.8, bomb.y);
    expect(bombHint(sim, d, interactable(sim, d))).toBe(`Hold [E] Defuse the bomb · ${DEFUSE} s`);
    putIn(sim.state, d, "defuse-kit");
    expect(bombHint(sim, d, interactable(sim, d))).toBe(`Hold [E] Defuse the bomb · ${KIT} s · kit`);
    holdUse(sim, d, 0.2);
    expect(bombHint(sim, d, interactable(sim, d))).toBe("");
  });
});

describe("the bomb's markers", () => {
  test("planted: everyone's, with the site and the seconds; dropped: its side's, for the side that knows; carried: none — and none pulses", () => {
    const { sim, carrier, mate, def } = liveRound(2);
    expect(bombMarks(sim, carrier, sim.state.time)).toEqual([]);
    const at = { x: 10, y: 10 };
    stand(sim, carrier, SPOT.site.x, SPOT.site.y);
    kill(sim, carrier, def[0]!);
    runTicks(sim, 1);
    const [dropped] = bombMarks(sim, at, sim.state.time);
    expect(dropped).toMatchObject({ kind: "bomb-dropped", label: "Bomb dropped", x: SPOT.site.x, y: SPOT.site.y, rides: false, mine: false, fade: 1, pulse: false });
    expect(dropped!.dist).toBeCloseTo(Math.hypot(SPOT.site.x - at.x, SPOT.site.y - at.y), 9);
    const planted = plantedRound(2);
    const [mark] = bombMarks(planted.sim, at, planted.sim.state.time);
    expect(mark).toMatchObject({ kind: "bomb", label: "Bomb A", x: planted.bomb.x, y: planted.bomb.y, pulse: false });
    const [specMark] = bombMarks(planted.sim, at, planted.sim.state.time, true);
    expect(specMark).toMatchObject({ kind: "bomb", label: `Bomb A · ${Math.ceil(planted.bomb.until - planted.sim.state.time)}` });
    expect(mark!.id).toBeLessThan(0);
    expect(mate).toBeDefined();
  });
});

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

describe("the HUD's markup", () => {
  test("the line shows only while the bomb has something to say, toned by what it is", () => {
    dom = installFakeDom();
    const root = document.createElement("div");
    const hud = new StrikeHud(root);
    const line = (): HTMLElement => root.querySelector('[data-ui="strike-bomb"]') as HTMLElement;
    hud.render({ money: 800, free: false, place: "Site A", buy: false, left: 0, bomb: null });
    expect(line().hidden).toBe(true);
    hud.render({ money: 800, free: false, place: "Site A", buy: false, left: 0, bomb: { text: "Bomb planted · A · 31.2 s", tone: "planted" } });
    expect([line().hidden, line().textContent, line().dataset.tone]).toEqual([false, "Bomb planted · A · 31.2 s", "planted"]);
    hud.render({ money: 800, free: false, place: "Site A", buy: false, left: 0, bomb: { text: "Bomb planted · A · 9.9 s", tone: "urgent" } });
    expect(line().dataset.tone).toBe("urgent");
    hud.render({ money: 800, free: false, place: "", buy: false, left: 0 });
    expect(line().hidden).toBe(true);
    hud.dispose();
  });
});
