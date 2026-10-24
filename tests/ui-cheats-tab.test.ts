/**
 * The sandbox panel's way in (ui/cheats-tab.ts): its key on the reminder only where the panel opens, and in the demo a
 * handle on the right edge that shows while nothing is up over the match and opens the panel when clicked.
 */
import { afterEach, expect, test } from "bun:test";
import { PanelHandle } from "../src/ui/cheats-tab";
import type { HudView } from "../src/ui/hud-view";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

/** A HUD that records what its reminder is told about the panel's key. */
const fakeHud = (): { hud: HudView; said: boolean[] } => {
  const said: boolean[] = [];
  return { hud: { set sandboxKey(on: boolean) { said.push(on); } } as unknown as HudView, said };
};

test("the demo's handle shows only where the panel opens, with nothing up, and a click opens it", () => {
  dom = installFakeDom();
  const parent = dom.document.createElement("div") as unknown as HTMLElement;
  const { hud, said } = fakeHud();
  let opened = 0;
  const handle = new PanelHandle(parent, hud, () => opened++, true);
  const tab = handle.root as unknown as FakeElement;
  expect(tab.textContent).toContain("Cheats");
  expect(handle.update(true, "none")).toBe(true);
  expect(tab.hidden).toBe(false);
  tab.dispatchEvent({ type: "click", bubbles: true });
  expect(opened).toBe(1);
  // A menu up over the match: the handle steps away, and a click (were one to land) opens nothing.
  handle.update(true, "pause");
  expect(tab.hidden).toBe(true);
  tab.dispatchEvent({ type: "click", bubbles: true });
  expect(opened).toBe(1);
  // A mode without the tools (Strike's match): no handle, and no key on the reminder.
  expect(handle.update(false, "none")).toBe(false);
  expect(tab.hidden).toBe(true);
  expect(said).toEqual([false]);
  handle.update(true, "none");
  expect(said).toEqual([false, true]);
});

test("every build but the demo has no handle: the key on the reminder alone", () => {
  dom = installFakeDom();
  const { hud, said } = fakeHud();
  const handle = new PanelHandle(dom.document.createElement("div") as unknown as HTMLElement, hud, () => {}, false);
  expect(handle.root).toBeNull();
  expect(handle.update(false, "none")).toBe(false);
  expect(said).toEqual([false]);
});
