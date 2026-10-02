/**
 * Fail visible (plan principle 7): when an optional program is skipped the player is told once, on screen — which
 * effects are off, and where the detail is (ui/skipped-notice.ts: one of the kit's toasts). The list the notice is built from is the
 * renderer's `skippedEffects` (render/renderer-programs.ts): the player's words for what each skipped program drew.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { COSMETIC_ENTITY_SHADERS, ENTITY_SHADERS } from "../src/render/glsl/entities";
import { ROOF_FS } from "../src/render/glsl/entity-props-roof";
import { BLOOM_DOWN_FS, BLOOM_UP_FS, SHOCK_FS } from "../src/render/glsl/post";
import { SCENE_CLEAR_FS, SCENE_FS } from "../src/render/glsl/scene";
import { RAIN_FS } from "../src/render/glsl/weather-precip";
import { SNOW_FS } from "../src/render/glsl/weather-snow";
import { HEAT_FS } from "../src/render/glsl/heat";
import { withoutWeather } from "../src/render/weather-free";
import { KitToasts, type Toast } from "../src/ui/kit/toast";
import { newlySkipped, NOTICE_SECONDS, SkippedNotice, skippedNotice, skippedToast } from "../src/ui/skipped-notice";
import { installFakeDom, type FakeElement } from "./fake-dom";
import { fakeRenderer, pumpToIdle } from "./fake-gl";
import { D3D11_RENDERER } from "./null-renderer";

const realConsoleError = console.error;
beforeEach(() => {
  console.error = () => {};
});
afterEach(() => {
  console.error = realConsoleError;
});

/** The effects a renderer says are off once every program is built, with these fragment sources failing to link. */
function skipped(failLink: string[], renderer?: string): string[] {
  const made = fakeRenderer({ eager: true }, { failLink, ...(renderer ? { renderer } : {}) });
  pumpToIdle(made.renderer);
  return made.renderer.skippedEffects();
}

describe("the effects that are off (Renderer.skippedEffects)", () => {
  test("nothing failed: none", () => {
    expect(skipped([])).toEqual([]);
  });

  test("an optional program that failed is named in the player's words, once per effect", () => {
    expect(skipped([BLOOM_DOWN_FS])).toEqual(["bloom"]);
    // Both of the bloom's programs: one effect.
    expect(skipped([BLOOM_DOWN_FS, BLOOM_UP_FS])).toEqual(["bloom"]);
    expect(skipped([SHOCK_FS, HEAT_FS, RAIN_FS])).toEqual(["shock waves and heat haze", "rain", "the thermal view"]);
  });

  test("of a program and its weather-free copy: the copy failing takes nothing away; the full one takes its weather", () => {
    // The full program draws instead of the failed copy: the same picture.
    expect(skipped([SCENE_CLEAR_FS])).toEqual([]);
    expect(skipped([withoutWeather(ROOF_FS)])).toEqual([]);
    // The copy draws instead of the failed full program: no weather on what it draws.
    expect(skipped([SCENE_FS])).toEqual(["weather on some surfaces"]);
    expect(skipped([SCENE_FS, ROOF_FS, SNOW_FS])).toEqual(["weather on some surfaces", "snowfall"]);
    // Both failed (an optional look): the look itself is off.
    expect(skipped([ROOF_FS, withoutWeather(ROOF_FS)])).toEqual(["roof domes and vents"]);
  });

  test("every optional program has a name a player can read (not its label), on both program sets", () => {
    for (const renderer of [undefined, D3D11_RENDERER]) {
      const made = fakeRenderer({ eager: true }, renderer ? { renderer } : {});
      for (const { label, required, effect } of made.renderer.programSpecs()) {
        if (required) continue;
        expect({ label, named: effect !== "" && effect !== label && !/[:#]|entity/.test(effect) }).toEqual({ label, named: true });
      }
    }
  });

  test("the cosmetic entity looks are looks that exist, each with its name", () => {
    for (const [id, effect] of COSMETIC_ENTITY_SHADERS) {
      expect({ id, known: id in ENTITY_SHADERS }).toEqual({ id, known: true });
      expect(effect.length).toBeGreaterThan(3);
    }
    // The player's soldier, what is thrown at it and what it burns in are never cosmetic.
    for (const id of ["soldier", "model", "grenade", "fire", "palm", "prop", "portal", "drone"]) expect(COSMETIC_ENTITY_SHADERS.has(id)).toBe(false);
  });
});

describe("the notice (ui/skipped-notice.ts)", () => {
  test("nothing off: no notice", () => {
    expect(skippedNotice([])).toBeNull();
  });

  test("it names the effects that are off and points to the console", () => {
    const n = skippedNotice(["bloom", "rain", "marks on walls"])!;
    expect(n.title).toBe("Some effects are off");
    expect(n.effects).toBe("Bloom · rain · marks on walls");
    expect(n.hint).toBe("Their shaders failed on this GPU. Details in the console");
    expect(n.key).toBe("F12");
    expect(skippedNotice(["the thermal view"])!.title).toBe("An effect is off");
    expect(skippedNotice(["the thermal view"])!.effects).toBe("The thermal view");
  });

  test("a long list is cut short, with how many more", () => {
    const n = skippedNotice(["bloom", "rain", "snowfall", "frost", "marks on walls", "marks on the ground", "melting snow"])!;
    expect(n.effects).toBe("Bloom · rain · snowfall · frost · marks on walls · and 2 more");
  });

  test("the player is told once: an effect already named is not named again", () => {
    const told = new Set<string>();
    expect(newlySkipped(told, ["bloom", "rain"])).toEqual(["bloom", "rain"]);
    // A program built later in the background fails: only what is new.
    expect(newlySkipped(told, ["bloom", "rain", "frost on the ground"])).toEqual(["frost on the ground"]);
    expect(skippedNotice(newlySkipped(told, ["bloom", "rain", "frost on the ground"]))).toBeNull();
  });

  test("it is one of the kit's toasts: a warning that stays about 8 seconds, its key named as a cap", () => {
    const toast = skippedToast(skippedNotice(["bloom", "rain"])!);
    expect(toast).toEqual({ title: "Some effects are off", text: "Bloom · rain", hint: "Their shaders failed on this GPU. Details in the console", key: "F12", seconds: 8, alarm: true });
    expect(NOTICE_SECONDS).toBe(8);
  });

  test("shown through the page's toasts: its words are text, never markup; told once", () => {
    const dom = installFakeDom();
    try {
      const toasts = new KitToasts(dom.document.body as unknown as HTMLElement);
      const notice = new SkippedNotice(toasts);
      notice.show(["<b>bloom</b>", "rain"]);
      const root = toasts.root as unknown as FakeElement;
      const card = root.querySelector(".k-toast")!;
      expect([root.className, card.classList.contains("is-alarm"), toasts.shown]).toEqual(["kit k-toasts", true, 1]);
      expect(card.querySelector(".k-toast-title")!.textContent).toBe("Some effects are off");
      // (Set as text: a name that looks like markup is printed as it is, and makes no element.)
      expect(card.querySelector(".k-toast-text")!.textContent).toBe("<b>bloom</b> · rain");
      expect(card.querySelector("b")).toBeNull();
      expect(card.querySelector(".k-toast-hint .k-key")!.textContent).toBe("F12");
      expect(notice.last?.title).toBe("Some effects are off");
      // The same effects again: nothing new, nothing shown; one more: only that one.
      notice.show(["<b>bloom</b>", "rain"]);
      expect(toasts.shown).toBe(1);
      notice.show(["rain", "frost on the ground"]);
      expect([toasts.shown, toasts.last?.text, toasts.last?.title]).toEqual([2, "Frost on the ground", "An effect is off"]);
      toasts.dispose();
    } finally {
      dom.restore();
    }
  });

  test("it asks nothing of the toasts but to be shown", () => {
    const shown: Toast[] = [];
    const notice = new SkippedNotice({ show: (t) => void shown.push(t) });
    notice.show([]);
    notice.show(["bloom"]);
    expect(shown.map((t) => [t.title, t.text, t.alarm])).toEqual([["An effect is off", "Bloom", true]]);
  });
});
