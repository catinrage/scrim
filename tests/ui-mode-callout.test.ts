/**
 * A gun's mode change made obvious (the Arsenal polish, from the user's playtest): the new mode's name flashes up
 * under the crosshair with the gun's icon in it (ui/mode-callout.ts, on the sim's `toggle` event) — "BURST",
 * "AUTO", "SUPPRESSOR OFF", its ItemMode's label, as the HUD's chip then says; a can screwed off or on shows on the
 * channel dial as what it is ("Removing suppressor", the mode's look's `channel`); the selector clicks with more
 * presence, and the can turns on its thread. Generic: by the item's modes, no item named in the code.
 */
import { describe, expect, test } from "bun:test";
import { toggle as toggleRecipe } from "../src/audio/synth-mechanics";
import type { Cue } from "../src/audio/cues";
import { ITEM_LOOKS } from "../src/client/looks";
import { BUTTON } from "../src/sim/command";
import { ITEMS } from "../src/sim/content";
import { channelOf } from "../src/ui/channel-bar";
import { modeName } from "../src/ui/format";
import { modeCalloutOf } from "../src/ui/mode-callout";
import { addAt, arm, cmd, of, rangeSim, runTicks } from "./sim-fixtures";
import { shipped } from "./test-defs";

/** The local soldier on the range with `id` in hand. */
function range(id: string) {
  const sim = rangeSim({ rules: { infiniteAmmo: true } });
  const s = addAt(sim, 5.5, 4.5);
  const it = arm(sim, s, id);
  return { sim, s, it };
}

/** Alt pressed once, then `seconds` more with the hands still: every event. */
const altThen = (sim: ReturnType<typeof rangeSim>, id: number, seconds: number) =>
  runTicks(sim, 1 + Math.round(seconds * 64), (k) => new Map([[id, cmd({ buttons: k === 0 ? BUTTON.Alt : 0 })]]));

describe("the mode callout", () => {
  test("every item with modes names each of them (the chip, the callout)", () => {
    for (const def of ITEMS.all) {
      if (!def.modes || def.modes.length < 2 || def.id.startsWith("test-")) continue;
      def.modes.forEach((m, i) => expect({ id: def.id, mode: m.id, label: m.label !== undefined && modeName(def, i) === m.label }).toEqual({ id: def.id, mode: m.id, label: true }));
    }
    expect(["glock-18", "usp-s", "famas", "m4a1s"].map((id) => ITEMS.get(id).modes!.map((_, i) => modeName(ITEMS.get(id), i)))).toEqual([
      ["Semi", "Burst"],
      ["Suppressor on", "Suppressor off"],
      ["Auto", "Burst"],
      ["Suppressor on", "Suppressor off"],
    ]);
  });

  test("the FAMAS's selector on Alt: 'Burst', then 'Auto', with its icon — for the local soldier only", () => {
    const { sim, s } = range("famas");
    const first = of(altThen(sim, s.id, 0.3), "toggle");
    expect(first.map((e) => [e.what, e.mode])).toEqual([["mode", 1]]);
    expect(modeCalloutOf(first[0]!, s.id)).toEqual({ label: "Burst", icon: "famas" });
    expect(modeCalloutOf(of(altThen(sim, s.id, 0.3), "toggle")[0]!, s.id)).toEqual({ label: "Auto", icon: "famas" });
    // Someone else's change, or worn equipment switched, is not the player's callout.
    expect(modeCalloutOf(first[0]!, s.id + 1)).toBeNull();
    expect(modeCalloutOf({ ...first[0]!, what: "worn" }, s.id)).toBeNull();
  });

  test("the M4A1-S's can: the dial says 'Removing suppressor' while it turns, then the callout 'Suppressor off' and its bare icon", () => {
    const { sim, s, it } = range("m4a1s");
    // It comes bare (sim/items/modes.ts startMode): on, to be screwed off.
    it.mode = 0;
    altThen(sim, s.id, 0.5);
    const turning = channelOf(s);
    expect(turning).toMatchObject({ what: "toggle", item: "m4a1s", label: "Removing suppressor" });
    expect(turning!.progress).toBeGreaterThan(0.2);
    expect(turning!.progress).toBeLessThan(0.5);
    const done = of(runTicks(sim, Math.round(1.2 * 64)), "toggle");
    expect(it.mode).toBe(1);
    expect(modeCalloutOf(done[0]!, s.id)).toEqual({ label: "Suppressor off", icon: "m4a1s-bare" });
    // And back on: the dial says so, the callout too.
    altThen(sim, s.id, 0.3);
    expect(channelOf(s)?.label).toBe("Fitting suppressor");
    const on = of(runTicks(sim, Math.round(1.4 * 64)), "toggle");
    expect(modeCalloutOf(on[0]!, s.id)).toEqual({ label: "Suppressor on", icon: "m4a1s" });
  });

  test("each toggle that takes time says what it does on the dial (a mode's look names its channel)", () => {
    for (const look of shipped(ITEM_LOOKS.all)) {
      const def = ITEMS.find(look.id);
      const alt = def?.alt;
      if (!def?.modes || alt?.kind !== "toggle" || alt.time <= 0) continue;
      for (const m of def.modes) expect({ id: def.id, mode: m.id, named: !!look.modes?.find((x) => x.mode === m.id)?.channel }).toEqual({ id: def.id, mode: m.id, named: true });
    }
  });
});

describe("the mechanics' sounds", () => {
  /** What a recipe asks of the synth, as calls. */
  function calls(cue: Partial<Cue>): { kind: string; at: number; freq: number; gain: number }[] {
    const out: { kind: string; at: number; freq: number; gain: number }[] = [];
    const core = {
      burst: (_o: unknown, at: number, o: { freq: number; gain: number }) => out.push({ kind: "burst", at, freq: o.freq, gain: o.gain }),
      click: (_o: unknown, at: number, freq: number, gain: number) => out.push({ kind: "click", at, freq, gain }),
      tone: (_o: unknown, at: number, o: { f0: number; gain: number }) => out.push({ kind: "tone", at, freq: o.f0, gain: o.gain }),
      ring: (_o: unknown, at: number, freq: number, _p: unknown, _d: number, gain: number) => out.push({ kind: "ring", at, freq, gain }),
    };
    toggleRecipe(core as never, {} as AudioNode, 0, { name: "toggle", gain: 1, ...cue } as Cue);
    return out;
  }

  test("the selector: a firm click, a clack through the receiver and a short ring — louder than a detent's tick", () => {
    const c = calls({ variant: "click" });
    expect(c.map((x) => x.kind).sort()).toEqual(["click", "click", "ring", "tone"]);
    expect(Math.max(...c.map((x) => x.gain))).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...c.map((x) => x.at))).toBeLessThan(0.03);
  });

  test("the can on its thread: a turn of the wrist at a time over the channel, low friction with its ridges ticking, no scrape", () => {
    const c = calls({ variant: "turn", amount: 1.5 });
    // (The hand's regrip between turns is lower still: a soft low-passed thump.)
    const friction = c.filter((x) => x.kind === "burst" && x.freq >= 800 && x.freq < 1000);
    expect(friction.length).toBeGreaterThanOrEqual(4);
    // The turns span the channel's time, each with its ridges ticking by and the can's tube ringing.
    expect(Math.max(...friction.map((x) => x.at))).toBeGreaterThan(1.0);
    expect(c.filter((x) => x.kind === "click").length).toBe(friction.length * 6);
    expect(c.filter((x) => x.kind === "ring").length).toBe(friction.length);
    // No high, dry scrape (a blade's) anywhere.
    expect(c.filter((x) => x.kind === "burst").every((x) => x.freq < 2600)).toBe(true);
  });
});
