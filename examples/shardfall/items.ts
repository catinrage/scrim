/**
 * The shop: buying and selling (while a round is prepared, in the player's own sanctum), and what the items do in a
 * fight — what is not a tuning (kit.ts `retune`): lifesteal, damage against the healthy and to the head, Tesla's arc,
 * regeneration out of combat, a shield each round.
 */
import { command, type Player } from "scrim";
import { SELL_BACK, SHOP_SLOTS, shopItemById } from "./catalogue";
import { hasEffect, itemSum, retune, shield } from "./kit";
import { demo, foesNear, fx, kitOf, memOf, now, phase, saveKit, saveMem, sfx } from "./state";

const shopping = (): boolean => demo || phase() === "select" || phase() === "prepare";

export function buy(p: Player, id: string): string | void {
  const item = shopItemById(id), k = kitOf(p);
  if (!item) return "No such item.";
  if (!shopping()) return "The shop is open while a round is prepared.";
  if (!k.hero) return "Pick a hero first.";
  if (k.items.includes(id)) return `You have ${item.name}.`;
  if (k.items.length >= SHOP_SLOTS) return `You hold ${SHOP_SLOTS} items: sell one first.`;
  if (k.gold < item.price) return `${item.name} costs ${item.price} ◆.`;
  k.gold -= item.price;
  k.items.push(id);
  saveKit(p, k);
  if (item.effect.shield) shield(p, item.effect.shield);
  retune(p);
  if (p.alive) p.hp = p.hpMax;
  sfx("pickup", p.position, 0.6);
  fx("aura", p.position, item.color === "weapon" ? "#ff9a3c" : item.color === "vitality" ? "#63d471" : "#b57bff", { scale: 0.8 });
}

export function sell(p: Player, id: string): string | void {
  const item = shopItemById(id), k = kitOf(p);
  if (!item || !k.items.includes(id)) return "You do not have that.";
  if (!shopping()) return "The shop is open while a round is prepared.";
  k.items = k.items.filter((i) => i !== id);
  k.gold += Math.floor(item.price * SELL_BACK);
  if (item.effect.shield) k.shield = Math.max(0, k.shield - item.effect.shield);
  saveKit(p, k);
  retune(p);
  if (p.alive) p.hp = Math.min(p.hp, p.hpMax);
}

export function registerShop(): void {
  command("!buy", (who, [id]) => (who ? buy(who, String(id ?? "")) : "For players."), "Buy a Shardfall item by its id.");
  command("!sell", (who, [id]) => (who ? sell(who, String(id ?? "")) : "For players."), "Sell a Shardfall item back for half.");
}

/** A blow `p`'s gun deals, × its items: against the healthy (Hollow Point), to the head (Headhunter). In a hook: reads only. */
export function gunDealt(p: Player, target: Player, headshot: boolean): number {
  const k = kitOf(p);
  let x = 1;
  if (target.hp > target.hpMax / 2) x += itemSum(k, "highHealth");
  if (headshot) x += itemSum(k, "headshot");
  return x;
}

/** After `p`'s gun landed `damage` on `target`: lifesteal, Tesla's arc. */
export function gunHit(p: Player, target: Player, damage: number): void {
  const k = kitOf(p), steal = itemSum(k, "lifesteal");
  if (steal > 0 && p.alive && damage > 0) p.heal(damage * steal);
  const tesla = itemSum(k, "tesla");
  if (tesla > 0) {
    const m = memOf(p), key = `t${target.id}`, n = (m.hits[key] ?? 0) + 1;
    m.hits[key] = n;
    saveMem(p, m);
    const next = n % 4 === 0 ? foesNear(p, target.x, target.y, 6).find((q) => !q.is(target)) : undefined;
    if (next) {
      next.damage(tesla, p.id, "shock");
      fx("beam", target.position, "#9fd8ff", { to: next.position });
      fx("sparks", next.position, "#9fd8ff");
    }
  }
}

/** Out of combat for 4 s: Second Wind's regeneration. Run every quarter second. */
export function regenerate(p: Player): void {
  const regen = itemSum(kitOf(p), "regen");
  if (regen > 0 && p.alive && p.hp < p.hpMax && now() - memOf(p).combat >= 4) p.heal(regen / 4);
}
/** A new round: the shields its items and its innate give. */
export function roundShield(p: Player): void {
  const k = kitOf(p);
  k.shield = itemSum(k, "shield");
  saveKit(p, k);
}
export const unbroken = (p: Player): boolean => hasEffect(kitOf(p), "unbroken");
