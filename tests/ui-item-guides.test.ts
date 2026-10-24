/**
 * The Give list's guides (src/ui/item-guides.ts): every one is a real item's that the list offers, says what it does
 * in a sentence and how it is used, a line a step, and every key it prints is an action's (ui/key-labels.ts follows
 * the bindings) — and the plain guns, which need none, have none.
 */
import { describe, expect, test } from "bun:test";
import { DEFAULT_BINDINGS, tokenLabel, tokensOf } from "../src/core/bindings";
import { giveFamilies } from "../src/ui/give-picker";
import { guideOf, ITEM_GUIDES } from "../src/ui/item-guides";

const offered = new Set(giveFamilies().flatMap((f) => f.items.map((i) => i.id)));
/** Every label a key, a button or a wheel step of the defaults prints, and the mouse buttons' and wheel's own. */
const LABELS = new Set([...Object.values(DEFAULT_BINDINGS).flatMap((text) => tokensOf(text).map(tokenLabel)), "LMB", "RMB", "Wheel"]);

describe("the Give list's guides", () => {
  test("every guide is an item's the list offers", () => {
    for (const id of Object.keys(ITEM_GUIDES)) expect(offered.has(id), id).toBe(true);
  });

  test("each says what it does and how it is used, every key it names a real one", () => {
    for (const [id, guide] of Object.entries(ITEM_GUIDES)) {
      expect(guide.does.length, id).toBeGreaterThan(10);
      expect(guide.does.length, id).toBeLessThanOrEqual(120);
      expect(guide.use.length, id).toBeGreaterThan(0);
      for (const line of guide.use) {
        expect(line.length, `${id}: ${line}`).toBeLessThanOrEqual(64);
        for (const [, key] of line.matchAll(/\[([^\]]+)\]/g)) expect(LABELS.has(key!), `${id}: [${key}]`).toBe(true);
      }
    }
  });

  test("the items players ask about have one; a plain gun has none", () => {
    for (const id of ["cuffs", "portal-gun", "void-pearl", "whisper-stone", "drone", "taser", "satchel"]) expect(guideOf(id), id).not.toBeNull();
    for (const id of ["ak47", "glock-18", "awp", "knife", "he"]) expect(guideOf(id), id).toBeNull();
    expect(guideOf("toString")).toBeNull();
  });
});
