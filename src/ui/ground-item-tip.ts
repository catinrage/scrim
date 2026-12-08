/** Inspect a visible item under the pointer without reaching for it or taking the controls. */
import type { ClientContext } from "../client/system";
import { inPlayBoxUv, isNonStandardAspect } from "../client/view-box";
import { ITEMS } from "../sim/content";
import { PICKUP, type PickupEntity } from "../sim/drops";
import type { Known, LyingItem } from "../sim/known";
import { el, show, Writer } from "./dom";

export interface GroundItemTip {
  readonly id: number;
  readonly name: string;
  readonly detail: string;
}

/** The item's own quantities, never its previous owner's hidden inventory. */
export function groundItemDetail(item: LyingItem): string {
  const def = ITEMS.get(item.def);
  if (def.ammo?.regen !== undefined && def.ammo.reload.kind === "none") return `${item.mag} / ${def.ammo.magazine} charges · Recharges automatically`;
  if (def.ammo) return `${item.mag} loaded · ${item.reserve} spare`;
  const battery = def.worn?.passive.battery;
  if (battery) return `Battery ${Math.ceil(item.mag)} / ${battery} s`;
  const category = def.category.charAt(0).toUpperCase() + def.category.slice(1);
  return item.count > 1 ? `${category} · ×${item.count}` : category;
}

type TipContext = Pick<ClientContext, "sim" | "camera" | "input" | "visibility" | "aspect">;

/** Pick in screen space, at the item's own height, so zoom and raised pickups follow what was drawn. */
export function groundItemAtPointer(ctx: TipContext, allowed = true): GroundItemTip | null {
  const { input, camera } = ctx;
  if (!allowed || !input.mouseInside || input.viewWidth <= 0 || input.viewHeight <= 0) return null;
  const aspect = ctx.aspect();
  const clipBox = camera.clipPlayBox && !camera.override && isNonStandardAspect(aspect);
  let best: Known<PickupEntity> | null = null;
  let near = Number.POSITIVE_INFINITY;
  for (const p of ctx.sim.world.all(PICKUP)) {
    if ((p.rack < 0 && p.z > 0.5) || !ctx.visibility.canSee(p.x, p.y, p.z + 0.1)) continue;
    const at = camera.worldToScreen(p.x, p.y, aspect, p.z);
    if (at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1) continue;
    if (clipBox && !inPlayBoxUv(at.x, at.y, aspect)) continue;
    const edge = camera.worldToScreen(p.x + 0.5, p.y, aspect, p.z);
    const radius = Math.max(10, Math.min(32, Math.abs(edge.x - at.x) * input.viewWidth));
    const dx = at.x * input.viewWidth - input.mouseX;
    const dy = at.y * input.viewHeight - input.mouseY;
    const distance = dx * dx + dy * dy;
    if (distance > radius * radius || distance >= near) continue;
    best = p;
    near = distance;
  }
  return best ? { id: best.id, name: ITEMS.get(best.item.def).name, detail: groundItemDetail(best.item) } : null;
}

/** Fit beside the pointer; flip upward when its lower edge would leave the viewport. */
export function groundTipPlace(x: number, y: number, width: number, height: number, viewWidth: number, viewHeight: number): { x: number; y: number } {
  return {
    x: Math.max(8, Math.min(x + 16, viewWidth - width - 8)),
    y: Math.max(8, Math.min(y + 18 + height <= viewHeight - 8 ? y + 18 : y - height - 12, viewHeight - height - 8)),
  };
}

export class GroundItemTooltip {
  readonly node = el("div", "kit k-tip ground-item-tip");
  private readonly name = el("strong", "ground-item-tip-name");
  private readonly detail = el("span", "ground-item-tip-detail");
  private readonly writer = new Writer();
  private target = -1;
  private rest = 0;
  private width = 0;
  private height = 0;
  private content = "";

  constructor(root: HTMLElement) {
    this.node.dataset.ui = "ground-item-tip";
    this.node.setAttribute("role", "tooltip");
    this.node.hidden = true;
    this.node.append(this.name, this.detail);
    root.append(this.node);
  }

  tick(dt: number): void { this.rest += dt; }

  render(ctx: TipContext, allowed: boolean): void {
    const item = groundItemAtPointer(ctx, allowed);
    if ((item?.id ?? -1) !== this.target) { this.target = item?.id ?? -1; this.rest = 0; }
    const visible = item !== null && this.rest >= 0.16;
    show(this.node, visible);
    if (!visible || !item) return;
    const content = `${item.name}\n${item.detail}`;
    if (content !== this.content) {
      this.content = content;
      this.writer.text(this.name, item.name);
      this.writer.text(this.detail, item.detail);
      const box = this.node.getBoundingClientRect();
      this.width = box.width;
      this.height = box.height;
    }
    const input = ctx.input;
    const at = groundTipPlace(input.mouseX, input.mouseY, this.width, this.height, input.viewWidth, input.viewHeight);
    this.node.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
  }
}
