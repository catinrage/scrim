/**
 * Shardfall on the client (examples/shardfall plays it; ui/shardfall/* draws it): the ability bar and the shard
 * tracker while a hero is played, the hero pick through the first round's select, and the shop on the buy key while a
 * round is prepared. Choices go to the script as its commands (`!hero`, `!buy`, `!sell`) — the client never writes the
 * sim; the script answers in the bags it shows (`sf`, `hero`, `kit`).
 *
 * Nothing in another mode: no `sf` shown, no panel.
 *
 * Registers `__scrim.ext.shardfall` (the shot harness): `state()` — the models drawn; `shop(open)` — the shop.
 */
import { rosterOf } from "../../../sim/interest/roster";
import { ShardfallHud } from "../../../ui/shardfall/hud";
import { barModel, selectModel, sfOf, shardModel, shopModel, type BarModel, type SelectModel, type ShardModel, type ShopModel } from "../../../ui/shardfall/model";
import { ShardfallSelect } from "../../../ui/shardfall/select";
import { ShardfallShop } from "../../../ui/shardfall/shop";
import { registerDebug } from "../../debug-ext";
import { matchLayer } from "../../match-layer";
import type { ClientContext, ClientSystem } from "../../system";

export function shardfallSystem(): ClientSystem {
  let hud: ShardfallHud | null = null;
  let pick: ShardfallSelect | null = null;
  let shop: ShardfallShop | null = null;
  let bar: BarModel | null = null;
  let shard: ShardModel | null = null;
  let select: SelectModel | null = null;
  let store: ShopModel | null = null;
  let shopOpen = false;
  let holds = false;
  let context: ClientContext | null = null;
  const say = (command: string): void => { context?.chat?.say(command, false); };
  /** The cursor and the controls go to a panel while one is up. */
  const hold = (on: boolean): void => {
    if (on === holds || !context) return;
    holds = on;
    context.setControlsEnabled(!on);
    document.body.classList.toggle("ui-cursor", on);
  };
  const mount = (ctx: ClientContext): boolean => {
    if (hud) return true;
    const root = matchLayer();
    if (!root || ctx.backdrop) return false;
    hud = new ShardfallHud(root);
    pick = new ShardfallSelect(root, (hero) => say(`!hero ${hero}`));
    shop = new ShardfallShop(root, (what, id) => say(`!${what} ${id}`));
    return true;
  };
  const unmount = (): void => {
    hold(false);
    hud?.dispose(); pick?.dispose(); shop?.dispose();
    hud = null; pick = null; shop = null; shopOpen = false;
  };
  return {
    name: "shardfall",
    attach(ctx) {
      context = ctx;
      if (!matchLayer() || ctx.backdrop) return;
      const offClaim = ctx.input.claimKeys?.((e) => holds && e.code !== "Escape" && e.code !== "KeyB") ?? (() => {});
      const key = (e: KeyboardEvent): void => {
        if (!shopOpen || e.repeat || e.target instanceof HTMLInputElement) return;
        if (e.code === "Escape" || e.code === "KeyB") { shopOpen = false; e.preventDefault(); }
      };
      window.addEventListener("keydown", key);
      const offDebug = registerDebug("shardfall", {
        state: () => ({ bar, shard, select, shop: store, shopOpen }),
        shop: (open = true) => (shopOpen = open),
      });
      return () => { offClaim(); offDebug(); window.removeEventListener("keydown", key); unmount(); context = null; };
    },
    update(ctx) {
      const v = ctx.sim.state, sf = sfOf(v);
      if (!sf) { bar = shard = select = store = null; if (hud) unmount(); return; }
      if (!mount(ctx)) return;
      const id = ctx.homeId ?? ctx.localId;
      const rows = rosterOf(v), me = rows.find((r) => r.id === id);
      const team = me?.team ?? 0;
      bar = barModel(v, id);
      shard = shardModel(v, team);
      select = selectModel(v, id, team, new Map(rows.filter((r) => r.team === team).map((r) => [r.id, r.name])));
      store = shopModel(v, id);
      const taken = ctx.paused || matchLayer()?.classList.contains("has-screen") === true;
      // The shop opens while a round is prepared, and in the pick once a hero is chosen (B flips between the two).
      if (!store?.open || taken || (select !== null && !select.mine)) shopOpen = false;
      else if (ctx.controlsLive !== false && ctx.input.pressed("buy")) shopOpen = !shopOpen;
      hold(!taken && (select !== null || shopOpen));
    },
    draw() {
      hud?.render(select ? null : bar, shard);
      pick?.render(shopOpen ? null : select);
      shop?.render(store, shopOpen);
    },
    clearRound() { shopOpen = false; },
  };
}
