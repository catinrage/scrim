/**
 * Nightfall's HUD (client/looks/mode-hud-nightfall.ts; client/systems/nightfall/calls.ts; ui/nightfall-hud.ts), from
 * a real night: the bar's counts and the time until dawn, the goal by side, the calls of the wake and of a turning,
 * the banner at dawn and at the night's fall with who turned whom; the sky strip's, the call's and the rise's markup.
 */
import { describe, expect, test } from "bun:test";
import { nightfallHud } from "../src/client/looks/mode-hud-nightfall";
import { MODE_HUDS } from "../src/client/looks/mode-huds";
import { callOf, wokeText } from "../src/client/systems/nightfall/calls";
import type { SimEventMap } from "../src/sim/events";
import { NIGHTFALL_MODE, NIGHTFALL_PHASE, NIGHTFALL_RESULT, NIGHTFALL_SIDE, TURN_HOW } from "../src/sim/nightfall/types";
import { callHtml, hourText, riseHtml, skyHtml } from "../src/ui/nightfall-hud";
import { night, nightSim, place, runTo, STREET } from "./nightfall-fixtures";

/** A night on the Depot: the player (a survivor) and three survivor bots, the Hollow waking at 2 s. */
function aNight() {
  const sim = nightSim({ survivors: 0, options: { wakeAfter: 2, timeLimit: 120 } });
  const me = place(sim, STREET.x, STREET.y, { name: "Me", isBot: false });
  const others = ["Ada", "Bram", "Cora"].map((name, i) => place(sim, STREET.x + 2 + i, STREET.y, { name }));
  return { sim, me, others };
}

const news = (what: string, f: Partial<SimEventMap["nightfall"]> = {}): SimEventMap["nightfall"] => ({ what, soldierId: -1, by: -1, value: 0, note: "", ...f });

describe("the bar", () => {
  test("the result announces the same winning side to survivors, Hollow and spectators", () => {
    const { sim, me, others } = aNight();
    others[0]!.team = NIGHTFALL_SIDE.Hollow;
    const st = night(sim);
    st.phase = NIGHTFALL_PHASE.Over;
    for (const [result, sound] of [[NIGHTFALL_RESULT.Dawn, "survivors-win"], [NIGHTFALL_RESULT.Fallen, "everyone-infected"]] as const) {
      st.result = result;
      const banners = [me.id, others[0]!.id, -1].map((id) => nightfallHud(sim.state, id)!.banner!);
      expect(banners.map((b) => b.sound)).toEqual([sound, sound, sound]);
      expect(banners.map((b) => b.outcome)).toEqual(result === NIGHTFALL_RESULT.Dawn ? ["win", "loss", "draw"] : ["loss", "win", "draw"]);
    }
  });

  test("the survivors and the Hollow counted, the time until dawn, urgent at its end; the goal by side", () => {
    const { sim, me } = aNight();
    runTo(sim, 1);
    let m = nightfallHud(sim.state, me.id)!;
    expect(m.title).toBe("Nightfall");
    expect(m.goal).toBe("Survive until dawn · one of you will turn");
    expect(m.scores.map((s) => [s.label, s.value, s.mine])).toEqual([
      ["Survivors", 4, true],
      ["Hollow", 0, false],
    ]);
    expect(m.clock!.seconds).toBeCloseTo(119, 0);
    expect(m.clock!.urgent).toBe(false);
    runTo(sim, 3);
    m = nightfallHud(sim.state, me.id)!;
    expect(m.scores.map((s) => s.value)).toEqual([3, 1]);
    const turned = night(sim).turns[0]!.id;
    expect(nightfallHud(sim.state, turned)!.goal).toBe("Take them all before dawn");
    runTo(sim, 95);
    expect(nightfallHud(sim.state, me.id)!.clock!.urgent).toBe(true);
    expect(MODE_HUDS[NIGHTFALL_MODE]!.bots).toEqual([7, 0]);
  });

  test("at dawn: the banner, its eyebrow how it went, who saw the dawn and who turned whom, the next night's count", () => {
    const { sim, me } = aNight();
    runTo(sim, 121);
    const m = nightfallHud(sim.state, me.id)!;
    const st = night(sim);
    expect(st.result).toBe("dawn");
    expect(m.clock).toBeNull();
    const b = m.banner!;
    expect([b.title, b.eyebrow, b.look]).toEqual(["Dawn", "The survivors hold", "kit"]);
    expect(b.outcome).toBe(me.team === NIGHTFALL_SIDE.Survivors ? "win" : "loss");
    expect(b.detail).toBe(`${st.dawnSurvivors.length} saw the dawn · ${st.turns.length} turned`);
    const facts = b.facts ?? [];
    expect(facts[0]!.label).toBe("Saw the dawn");
    expect(facts.slice(1).map((f) => f.label)).toEqual(st.turns.map(() => "Woke Hollow"));
    expect(b.next).toBeGreaterThan(0);
  });
});

describe("the calls", () => {
  test("the wake names who turned; their own turning is the wake's to say, but the local player's", () => {
    const { sim, me, others } = aNight();
    const [ada, bram] = [others[0]!, others[1]!];
    expect(wokeText(sim.state, [ada.id], 1, me.id)).toBe("Ada has turned");
    expect(wokeText(sim.state, [ada.id, bram.id], 2, me.id)).toBe("Ada and Bram have turned");
    expect(wokeText(sim.state, [me.id], 1, me.id)).toBe("You have turned");
    expect(wokeText(sim.state, [], 3, me.id)).toBe("3 of you have turned");
    expect(callOf(sim.state, news("wake", { value: 1 }), me.id, [ada.id])).toMatchObject({ eyebrow: "Ada has turned", title: "The Hollow wake", tone: "wake" });
    expect(callOf(sim.state, news("turned", { soldierId: ada.id, note: TURN_HOW.Wake }), me.id)).toBeNull();
    expect(callOf(sim.state, news("turned", { soldierId: me.id, note: TURN_HOW.Wake }), me.id)).toMatchObject({ title: "You have turned", eyebrow: "The night has you" });
    expect(callOf(sim.state, news("turned", { soldierId: bram.id, note: TURN_HOW.Risen, by: ada.id }), me.id)).toMatchObject({ title: "Bram has turned", eyebrow: "Felled by Ada", tone: "turn" });
    expect(callOf(sim.state, news("turned", { soldierId: bram.id, note: TURN_HOW.Joined }), me.id)).toMatchObject({ eyebrow: "Came in from the dark" });
    expect(callOf(sim.state, news("night", { value: 2 }), me.id)).toMatchObject({ eyebrow: "Night 2", title: "Survive until dawn" });
    expect(callOf(sim.state, news("nothing"), me.id)).toBeNull();
  });
});

describe("the markup", () => {
  test("the hour as a watch shows it; the sky strip, the call and the rise, their print escaped", () => {
    expect([hourText(19.5), hourText(0), hourText(23.99), hourText(5.5), hourText(24.25)]).toEqual(["19:30", "00:00", "23:59", "05:30", "00:15"]);
    const sky = skyHtml({ share: 0.5, hour: "00:30", wake: 0.14, awake: true });
    expect(sky).toContain('class="nf-sky-wake is-past" style="left:14.00%"');
    expect(sky).toContain('class="nf-sky-moon" style="left:50.00%"');
    expect(sky).toContain(">00:30<");
    expect(skyHtml({ share: 2, hour: "x", wake: -1, awake: false })).toContain("left:100.00%");
    expect(callHtml({ eyebrow: "<b>", title: "A & B", tone: "turn", color: "#fff" })).toBe('<p class="nf-call-eyebrow">&lt;b&gt;</p><p class="nf-call-title" style="--nf-tone:#fff">A &amp; B</p>');
    expect(riseHtml({ text: "You rise Hollow in", seconds: 2.2 })).toBe('You rise Hollow in <span class="nf-rise-count">3</span>');
    expect(riseHtml({ text: "x", seconds: -1 })).toContain(">0<");
  });
});
