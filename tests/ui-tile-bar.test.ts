/**
 * The tile bar (ui/tile-bar.ts, ui/tile-bar-view.ts): a tile per thing carried under the strip's keys — a gun counts
 * its magazine, a belt's kind its stack, a blade nothing — the one in hand lit; a switch of hands keeps the tiles (so
 * the CSS can slide the name open and shut), what is carried changing makes them again.
 */
import { afterEach, expect, test } from "bun:test";
import { hudModel } from "../src/ui/format";
import { HudView } from "../src/ui/hud-view";
import { putIn } from "../src/sim/loadout";
import { inCategory } from "../src/sim/items/inventory";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { addAt, rangeSim, SLOT } from "./sim-fixtures";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

test("the bar's tiles: a gun's magazine, a stack's count, nothing for a blade; the one in hand selected", () => {
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  putIn(sim.state, s, "ap-mine");
  const m = hudModel(s, sim.rules);
  // Every tile is under a key of the strip, in the strip's order.
  const keys = m.strip.map((k) => k.index);
  expect(m.bar.every((t) => keys.includes(t.slot))).toBe(true);
  expect(m.bar.map((t) => keys.indexOf(t.slot))).toEqual([...m.bar.map((t) => keys.indexOf(t.slot))].sort((a, b) => a - b));
  const gun = m.bar.find((t) => t.slot === SLOT.sidearm)!;
  expect(gun.count).toBe(inCategory(s, SLOT.sidearm)[0]!.mag);
  const blade = m.bar.find((t) => t.slot === SLOT.knife);
  if (blade) expect(blade.count).toBeNull();
  const mine = m.bar.find((t) => t.kind === "ap-mine")!;
  expect(mine.count).toBeGreaterThan(0);
  expect(mine.name.length).toBeGreaterThan(2);
  expect(m.bar.filter((t) => t.selected).map((t) => t.uid)).toEqual(m.bar.some((t) => t.uid === s.hand) ? [s.hand] : []);
});

test("a switch of hands keeps the tiles and moves the light; a new thing carried makes them again", () => {
  dom = installFakeDom();
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  const hud = new HudView(dom.document.createElement("div") as unknown as HTMLElement);
  const root = hud.root as unknown as FakeElement;
  const frame = { hint: "", respawn: null, killer: null };
  const m = hudModel(s, sim.rules);
  hud.render(m, frame);
  const tiles = (): FakeElement[] => root.querySelectorAll(".tile") as unknown as FakeElement[];
  const before = tiles();
  expect(before.length).toBeGreaterThanOrEqual(m.bar.length);
  const [a, b] = m.bar;
  const lit = (): string[] => tiles().filter((t) => t.classList.contains("is-selected")).map((t) => t.dataset.uid!);
  hud.render({ ...m, bar: m.bar.map((t) => ({ ...t, selected: t.uid === a!.uid })) }, frame);
  expect(lit()).toEqual([String(a!.uid)]);
  hud.render({ ...m, bar: m.bar.map((t) => ({ ...t, selected: t.uid === b!.uid })) }, frame);
  expect(lit()).toEqual([String(b!.uid)]);
  expect(tiles()).toEqual(before);
  putIn(sim.state, s, "ap-mine");
  hud.render(hudModel(s, sim.rules), frame);
  expect(root.querySelector(".tile--ap-mine")).not.toBeNull();
});

test("a stack used up has no tile, but for a detonator; the groups stand in rows, an empty row not drawn", () => {
  dom = installFakeDom();
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  putIn(sim.state, s, "satchel");
  putIn(sim.state, s, "flare");
  for (const it of s.items) if (it.def === "satchel" || it.def === "flare") it.count = 0;
  const m = hudModel(s, sim.rules);
  expect(m.bar.some((t) => t.kind === "flare")).toBe(false);
  expect(m.bar.find((t) => t.kind === "satchel")?.count).toBe(0);
  const hud = new HudView(dom.document.createElement("div") as unknown as HTMLElement);
  hud.render(m, { hint: "", respawn: null, killer: null });
  const root = hud.root as unknown as FakeElement;
  const rows = root.querySelectorAll(".bar-row") as unknown as FakeElement[];
  // Each row holds groups of its own keys only, top to bottom: 1–3, 4, 5–6, the rest.
  const ROW = (slot: number): number => [0, 0, 0, 1, 2, 2][slot] ?? 3;
  const per = rows.map((r) => (r.querySelectorAll(".bar-group") as unknown as FakeElement[]).map((g) => ROW(Number(g.dataset.slot))));
  expect(per.every((r) => r.length > 0 && r.every((x) => x === r[0]))).toBe(true);
  expect(per.map((r) => r[0])).toEqual([...per.map((r) => r[0])].sort());
  expect(new Set(per.map((r) => r[0])).size).toBe(per.length);
});
