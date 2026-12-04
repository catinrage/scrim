/**
 * The Give list's card (src/ui/give-tip.ts): an item with a guide shows what it does and how it is used, its keys as
 * the bindings print them; a plain one its name and family alone; the card stands level with the item, inside the
 * panel; it follows the pointer, and goes as the pointer leaves or the panel closes.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { GIVE_TIP_REST_MS, GiveTip, giveTipHtml, tipTop } from "../src/ui/give-tip";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

describe("the Give list's card", () => {
  test("a guided item: what it does, and each step with its keys as the bindings print them", () => {
    const html = giveTipHtml("cuffs", "Handcuffs", "Equipment", new Map([["E", "F"]]));
    expect(html).toContain("Handcuffs");
    expect(html).toContain("Equipment");
    expect(html).toContain("give-tip-does");
    expect(html).toContain(`<kbd data-key="E">F</kbd>`);
    expect(html).toContain("<kbd>LMB</kbd>");
  });

  test("a plain item: its name and family alone", () => {
    const html = giveTipHtml("ak47", "AK-47", "Rifles");
    expect(html).toContain("AK-47");
    expect(html).not.toContain("give-tip-does");
    expect(html).not.toContain("give-tip-use");
  });

  test("level with the item, inside the panel's margins", () => {
    expect(tipTop(300, 120, 720)).toBe(300);
    expect(tipTop(680, 120, 720)).toBe(720 - 120 - 12);
    expect(tipTop(-40, 120, 720)).toBe(12);
  });

  test("it shows after a rest on an item, and goes as the pointer leaves", async () => {
    dom = installFakeDom();
    const panel = document.createElement("aside");
    panel.innerHTML = `<div class="give-family" data-family="Equipment"><button class="give-item" data-item="cuffs" data-name="Handcuffs"></button></div>`;
    document.body.append(panel);
    const tip = new GiveTip(panel);
    const card = (panel as unknown as FakeElement).querySelector(".give-tip")!;
    const item = (panel as unknown as FakeElement).querySelector(".give-item")!;
    expect(card.hidden).toBe(true);
    (panel as unknown as FakeElement).fire(fakeEvent("pointerover", { target: item }));
    expect(card.hidden).toBe(true);
    await Bun.sleep(GIVE_TIP_REST_MS + 30);
    expect(card.hidden).toBe(false);
    expect(card.textContent).toContain("Handcuffs");
    expect(card.textContent).toContain("for good");
    (panel as unknown as FakeElement).fire(fakeEvent("pointerleave"));
    expect(card.hidden).toBe(true);
    tip.hide();
  });

  test("dispose() cancels pending hover/grace timers, removes listeners, and removes the card", async () => {
    dom = installFakeDom();
    const panel = document.createElement("aside");
    panel.innerHTML = `<div class="give-family" data-family="Equipment"><button class="give-item" data-item="cuffs" data-name="Handcuffs"></button></div>`;
    document.body.append(panel);
    const tip = new GiveTip(panel);
    const fakePanel = panel as unknown as FakeElement;
    const card = fakePanel.querySelector(".give-tip")!;
    const item = fakePanel.querySelector(".give-item")!;
    const listenersBefore = fakePanel.listeners.length;
    expect(listenersBefore).toBeGreaterThan(0);

    // Start the rest timer, then dispose before it fires.
    fakePanel.fire(fakeEvent("pointerover", { target: item }));
    (tip as unknown as { dispose(): void }).dispose();
    expect(fakePanel.listeners.length).toBe(0);
    expect(card.isConnected).toBe(false);
    await Bun.sleep(GIVE_TIP_REST_MS + 40);
    // Timer must not fire and re-show the detached card.
    expect(card.hidden).toBe(true);
    expect(card.innerHTML).toBe("");
  });
});
