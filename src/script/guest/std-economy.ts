/**
 * Scrim Standard Library — Reusable Economy & Surface Buy Menu Kit (`runEconomy`).
 *
 * Built strictly on the public `"scrim"` SDK (`tables`, `ui`, `input`, `items`, `match`, `players`, `on`).
 * Powers Strike, Nightfall supply shops, and any community custom game with a buy menu or currency loop.
 */
import { announce, say } from "./chat";
import { on } from "./events";
import { input } from "./input";
import { items } from "./rules";
import { match } from "./match";
import { player, players, type Player } from "./players";
import { store } from "./store";
import { tables, ui } from "./ui";

/** A purchasable entry shown in the Surface Buy Menu (`std:shop`). */
export interface ShopOffer {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly price: number;
  /** Item id to grant via `player.give(item)`. */
  readonly item?: string;
  /** Set kevlar armour to at least this value. */
  readonly armour?: number;
  /** Heal up to this amount of HP. */
  readonly heal?: number;
  /** Refill all carried weapons' magazines and reserves. */
  readonly refill?: boolean;
  /** Restrict purchase to a specific team index (-1 or omitted: any team). */
  readonly team?: number;
}

/** Configuration for `runEconomy`. */
export interface EconomyConfig {
  readonly startMoney?: number;
  readonly maxMoney?: number;
  readonly killReward?: number;
  readonly roundWinReward?: number;
  readonly roundLossBase?: number;
  readonly roundLossStep?: number;
  readonly maxLossStreak?: number;
  /** Keybind for toggling the Surface Buy Menu (default `"KeyB"`). Set `""` to disable keybind. */
  readonly toggleKey?: string;
  /** Static or dynamic shop catalog (defaults to `defaultShopCatalog()`). */
  readonly catalog?: readonly ShopOffer[];
  /** Optional guard controlling when a player may buy (e.g. during freeze/prep phase). */
  readonly canBuy?: (who: Player) => boolean;
  /** Optional callback fired after a successful purchase. */
  readonly onBuy?: (who: Player, offer: ShopOffer) => void;
}

/** Handle returned by `runEconomy` to drive round payouts and shop visibility. */
export interface EconomyHandle {
  openShop(who: Player): void;
  closeShop(who: Player): void;
  toggleShop(who: Player): void;
  sync(who: Player): void;
  syncAll(): void;
  resetAll(): void;
  awardRound(winnerTeam: number): void;
  pay(who: Player, amount: number): number;
  setCatalog(offers: readonly ShopOffer[]): void;
  stop(): void;
}

function inferShopSlot(def: Record<string, unknown>): { category: string; price: number } | null {
  const explicitPrice = typeof def.price === "number" && def.price > 0 ? Math.round(def.price) : 0;
  const cat = typeof def.category === "string" ? def.category : "";
  const tags = Array.isArray(def.tags) ? (def.tags as string[]) : [];
  const has = (t: string): boolean => tags.includes(t);
  if (explicitPrice > 0) {
    const label = cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : "Weapons";
    return { category: label, price: explicitPrice };
  }
  if (cat === "secondary" && has("pistol")) {
    return { category: "Pistols", price: has("revolver") ? 750 : has("automatic") ? 600 : 500 };
  }
  if (cat === "primary") {
    if (has("smg")) return { category: "SMGs", price: has("pdw") ? 1900 : 1250 };
    if (has("shotgun")) return { category: "Shotguns", price: has("automatic") ? 1900 : 1300 };
    if (has("rifle")) return { category: "Rifles", price: 2900 };
    if (has("sniper")) return { category: "Snipers", price: has("bolt") ? 4750 : 3800 };
    if (has("lmg")) return { category: "Heavy", price: 4200 };
  }
  if (cat === "grenade") return { category: "Grenades", price: 300 };
  if (cat === "consumable" && has("medical")) return { category: "Gear", price: 350 };
  return null;
}

/** Build a registry-driven shop catalog from `items.list()` plus Kevlar Vest, Ammo Refill, and Med Stim. */
export function defaultShopCatalog(): ShopOffer[] {
  const offers: ShopOffer[] = [
    { id: "kevlar-100", name: "Kevlar Vest", category: "Gear", price: 650, armour: 100 },
    { id: "ammo-refill", name: "Full Ammo Refill", category: "Gear", price: 300, refill: true },
    { id: "field-heal", name: "Med Stim (+50 HP)", category: "Gear", price: 400, heal: 50 },
  ];
  for (const id of items.list()) {
    const def = items.def(id);
    if (!def) continue;
    const slot = inferShopSlot(def);
    if (!slot) continue;
    const name = typeof def.name === "string" && def.name !== "" ? def.name : id;
    offers.push({ id: `item:${id}`, name, category: slot.category, price: slot.price, item: id });
  }
  const order = ["Gear", "Pistols", "SMGs", "Shotguns", "Rifles", "Snipers", "Heavy", "Grenades"];
  offers.sort((a, b) => {
    const ia = order.indexOf(a.category);
    const ib = order.indexOf(b.category);
    if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    return a.price !== b.price ? a.price - b.price : a.name.localeCompare(b.name);
  });
  return offers;
}

/**
 * Run a complete multiplayer economy & interactive Scrim Surface Buy Menu (`tables: "std:shop"`, `ui: "std:buy"`).
 */
export function runEconomy(config: EconomyConfig = {}): EconomyHandle {
  const startMoney = Math.max(0, Math.round(config.startMoney ?? 800));
  const maxMoney = Math.max(startMoney, Math.round(config.maxMoney ?? 16000));
  const killReward = Math.max(0, Math.round(config.killReward ?? 300));
  const roundWinReward = Math.max(0, Math.round(config.roundWinReward ?? 3250));
  const roundLossBase = Math.max(0, Math.round(config.roundLossBase ?? 1400));
  const roundLossStep = Math.max(0, Math.round(config.roundLossStep ?? 500));
  const maxLossStreak = Math.max(0, Math.round(config.maxLossStreak ?? 4));
  let catalog: readonly ShopOffer[] = config.catalog ? [...config.catalog] : defaultShopCatalog();
  const openSet = new Set<number>();

  const clampMoney = (v: number): number => Math.max(0, Math.min(maxMoney, Math.round(v)));

  const canBuyNow = (who: Player): boolean => {
    if (!who.exists || !who.alive) return false;
    return config.canBuy ? config.canBuy(who) : true;
  };

  const sync = (who: Player): void => {
    if (!who.exists || who.isBot || who.isSummon) return;
    const open = openSet.has(who.id);
    const myTeam = who.team;
    const list = catalog
      .filter((o) => o.team === undefined || o.team < 0 || o.team === myTeam)
      .map((o) => ({
        id: o.id,
        name: o.name,
        category: o.category,
        price: o.price,
        owned: o.item ? who.has(o.item) : false,
      }));
    tables.setFor(who, "std_shop", "state", {
      open,
      money: who.money,
      canBuy: canBuyNow(who),
      offers: list,
    });
  };

  const syncAll = (): void => {
    for (const p of players.all({ bots: false })) sync(p);
  };

  const pay = (who: Player, amount: number): number => {
    if (!who.exists) return 0;
    const next = clampMoney(who.money + amount);
    who.money = next;
    sync(who);
    return next;
  };

  const resetAll = (): void => {
    openSet.clear();
    store.set("std:econLoss", {});
    for (const p of players.all()) {
      if (p.isSummon) continue;
      p.money = startMoney;
      sync(p);
    }
  };

  const openShop = (who: Player): void => {
    if (!who.exists || who.isBot) return;
    openSet.add(who.id);
    sync(who);
  };

  const closeShop = (who: Player): void => {
    openSet.delete(who.id);
    sync(who);
  };

  const toggleShop = (who: Player): void => {
    if (openSet.has(who.id)) closeShop(who);
    else openShop(who);
  };

  const awardRound = (winnerTeam: number): void => {
    const raw = (store.get("std:econLoss") as Record<string, number> | undefined) ?? {};
    const streaks: Record<string, number> = { ...raw };
    for (const t of match.teams()) {
      const key = String(t.index);
      const won = t.index === winnerTeam;
      const lossCount = won ? 0 : Math.min(maxLossStreak, (streaks[key] ?? 0) + 1);
      streaks[key] = lossCount;
      const bonus = won ? roundWinReward : roundLossBase + Math.max(0, lossCount - 1) * roundLossStep;
      for (const p of players.ofTeam(t.index)) {
        if (!p.isSummon) pay(p, bonus);
      }
    }
    store.set("std:econLoss", streaks);
  };

  // Initialize starting money once
  if (!store.has("std:econInit")) {
    store.set("std:econInit", true);
    resetAll();
  }

  const toggleKey = config.toggleKey ?? "KeyB";
  if (toggleKey !== "") {
    input.registerAction("shop", { label: "Buy Menu", defaultKey: toggleKey, cooldown: 0.15, listed: false }, (who) => {
      toggleShop(who);
    });
  }

  const offSpawn = on("spawn", (e) => {
    const p = player(e.soldierId);
    if (!p || p.isSummon) return;
    if (p.money <= 0 && !p.data.get("std:funded")) {
      p.money = startMoney;
      p.data.set("std:funded", true);
    }
    sync(p);
  });

  const offDeath = on("death", (e) => {
    const victim = player(e.victimId);
    if (victim) closeShop(victim);
    if (e.victimKind !== "soldier" || e.switched || e.summon) return;
    if (e.killerId < 0 || e.killerId === e.victimId) return;
    const killer = player(e.killerId);
    if (!killer || !victim || !match.enemies(killer.team, victim.team)) return;
    if (killReward > 0) pay(killer, killReward);
  });

  const offReset = on("reset", () => resetAll());

  const offClose = ui.on("std:shopClose", (who) => closeShop(who));

  const offBuy = ui.on("std:buy", (who, payload) => {
    if (!who.exists || !canBuyNow(who)) {
      who.tell("Cannot buy right now.");
      sync(who);
      return;
    }
    const id = typeof payload === "string" ? payload : payload && typeof payload === "object" ? String((payload as Record<string, unknown>).id ?? "") : "";
    const offer = catalog.find((o) => o.id === id);
    if (!offer) return;
    const myTeam = who.team;
    if (offer.team !== undefined && offer.team >= 0 && offer.team !== myTeam) {
      who.tell("That item is not available for your team.");
      return;
    }
    if (who.money < offer.price) {
      who.tell(`Need $${offer.price} (you have $${who.money}).`);
      sync(who);
      return;
    }
    let ok = false;
    if (offer.item) ok = who.give(offer.item);
    else if (offer.armour !== undefined && offer.armour > 0) {
      if (who.armour < offer.armour) {
        who.armour = offer.armour;
        ok = true;
      }
    } else if (offer.heal !== undefined && offer.heal > 0) {
      ok = who.heal(offer.heal) > 0;
    } else if (offer.refill) {
      who.refill();
      ok = true;
    }
    if (!ok) {
      who.tell(`Could not purchase ${offer.name}.`);
      sync(who);
      return;
    }
    who.money = clampMoney(who.money - offer.price);
    config.onBuy?.(who, offer);
    sync(who);
  });

  void announce;
  void say;

  return {
    openShop,
    closeShop,
    toggleShop,
    sync,
    syncAll,
    resetAll,
    awardRound,
    pay,
    setCatalog(offers) {
      catalog = [...offers];
      syncAll();
    },
    stop() {
      offSpawn();
      offDeath();
      offReset();
      offClose();
      offBuy();
      openSet.clear();
      tables.clear("std_shop");
    },
  };
}
