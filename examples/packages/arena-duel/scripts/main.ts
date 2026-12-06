// Arena Duel — SERVER-ONLY QuickJS-ng script (strictly excluded from client .scrimpack downloads).
import { on, store } from "scrim";

const streaks = new Map<number, number>();
store.set("mode", "arena-duel");
store.set("topStreak", 0);
store.set("totalKills", 0);

on("death", (ev) => {
  streaks.set(ev.victimId, 0);
  if (ev.killerId >= 0 && ev.killerId !== ev.victimId) {
    const next = (streaks.get(ev.killerId) ?? 0) + 1;
    streaks.set(ev.killerId, next);
    const total = Number(store.get("totalKills") ?? 0) + 1;
    store.set("totalKills", total);
    const best = Number(store.get("topStreak") ?? 0);
    if (next > best) store.set("topStreak", next);
  }
});
