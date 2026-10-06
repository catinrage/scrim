/**
 * The HUD's belts once a kind is dropped (sim/drop-hand.ts): a kind no longer carried leaves its belt's row of chips,
 * the others stay; a belt with nothing left goes.
 */
import { afterEach, expect, test } from "bun:test";
import { hudModel } from "../src/ui/format";
import { HudView } from "../src/ui/hud-view";
import { putIn } from "../src/sim/loadout";
import { installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";
import { addAt, rangeSim } from "./sim-fixtures";

let dom: FakeDom | null = null;
afterEach(() => {
  dom?.restore();
  dom = null;
});

test("a dropped kind's chip leaves its belt; the rest of the belt stays", () => {
  dom = installFakeDom();
  const sim = rangeSim();
  const s = addAt(sim, 10.5, 4.5);
  putIn(sim.state, s, "ap-mine");
  putIn(sim.state, s, "drone");
  const hud = new HudView(dom.document.createElement("div") as unknown as HTMLElement);
  const root = hud.root as unknown as FakeElement;
  const chips = (): string[] => ["ap-mine", "drone"].filter((k) => root.querySelector(`.chip--${k}`) !== null);
  const frame = { hint: "", respawn: null, killer: null };
  hud.render(hudModel(s, sim.rules), frame);
  expect(chips()).toEqual(["ap-mine", "drone"]);
  s.items = s.items.filter((it) => it.def !== "drone");
  hud.render(hudModel(s, sim.rules), frame);
  expect(chips()).toEqual(["ap-mine"]);
  s.items = s.items.filter((it) => it.def !== "ap-mine");
  hud.render(hudModel(s, sim.rules), frame);
  expect(chips()).toEqual([]);
});
