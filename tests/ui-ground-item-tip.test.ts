/** Inspect only visible ground loot, including its own remaining ammunition and stacks. */
import { expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { GROUPS, projectEntity } from "../src/sim/field-groups";
import { GroundItemTooltip, groundItemAtPointer, groundItemDetail, groundTipPlace } from "../src/ui/ground-item-tip";
import { installFakeDom } from "./fake-dom";
import { ScriptedInput } from "./game-fixtures";
import { rangeSim } from "./sim-fixtures";
import { addPickup } from "./world-fixtures";

function scene() {
  const sim = rangeSim();
  const item = addPickup(sim, "ak47", 5.5, 4.5);
  Object.assign(item.item, { mag: 7, reserve: 19 });
  const camera = new Camera();
  camera.x = item.x; camera.y = item.y;
  const input = new ScriptedInput();
  input.mouseInside = true;
  const ctx = { sim, camera, input, visibility: { canSee: () => true }, aspect: () => 16 / 9 } as unknown as Parameters<typeof groundItemAtPointer>[0];
  return { sim, item, camera, input, ctx };
}

test("hover picks the nearest visible item in screen space and reports actual ammo", () => {
  const { sim, item, input, ctx } = scene();
  const other = addPickup(sim, "drone", 6.5, 4.5);
  expect(groundItemAtPointer(ctx)).toEqual({ id: item.id, name: "AK-47", detail: "7 loaded · 19 spare" });
  Object.assign(item.item, { mag: 0, reserve: 0 });
  expect(groundItemAtPointer(ctx)!.detail).toBe("0 loaded · 0 spare");
  ctx.visibility.canSee = (x) => x === other.x;
  expect(groundItemAtPointer(ctx)).toBeNull();
  ctx.visibility.canSee = () => true;
  input.mouseInside = false;
  expect(groundItemAtPointer(ctx)).toBeNull();
  input.mouseInside = true;
  expect(groundItemAtPointer(ctx, false)).toBeNull();
});

test("grenade stacks, battery equipment and armour use relevant quantities", () => {
  const { sim } = scene();
  const grenade = addPickup(sim, "he", 8.5, 4.5);
  grenade.item.count = 3;
  expect(groundItemDetail(grenade.item)).toBe("Grenade · ×3");
  const armour = addPickup(sim, "juggernaut", 9.5, 4.5);
  expect(groundItemDetail(armour.item)).toBe("Armour");
  const goggles = addPickup(sim, "night-vision", 10.5, 4.5);
  expect(groundItemDetail(goggles.item)).toBe("Battery 150 / 150 s");
});

test("the server projects a ground item's spare rounds and count for a real replica", () => {
  const { item } = scene();
  const shown = projectEntity(item, GROUPS.public | GROUPS.presence) as unknown as { item: { mag: number; reserve: number; count: number; regen?: number } };
  expect(shown.item).toMatchObject({ mag: 7, reserve: 19, count: 1 });
  expect(shown.item.regen).toBeUndefined();
});

test("tooltip stays inside the viewport, waits briefly and hides when its item disappears", () => {
  expect(groundTipPlace(1270, 710, 180, 44, 1280, 720)).toEqual({ x: 1092, y: 654 });
  const dom = installFakeDom();
  try {
    const { sim, item, ctx } = scene();
    const root = dom.document.getElementById("ui") as unknown as HTMLElement;
    const tip = new GroundItemTooltip(root);
    tip.render(ctx, true);
    expect(tip.node.hidden).toBe(true);
    tip.tick(0.17);
    tip.render(ctx, true);
    expect(tip.node.hidden).toBe(false);
    expect(tip.node.textContent).toContain("7 loaded · 19 spare");
    sim.world.remove(item, "test");
    tip.render(ctx, true);
    expect(tip.node.hidden).toBe(true);
  } finally { dom.restore(); }
});
