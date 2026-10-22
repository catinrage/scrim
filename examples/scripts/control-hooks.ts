/** Hook control demo: prevent holstering, reduce bot damage, count tile crossings and show a timed reminder. */
import { command, every, hook, player, say, store, timer } from "scrim";

hook("weaponSwitch", ({ toUid }) => {
  if (toUid === -1) return null; // Refuse before the hand, reload or scope changes.
});

hook("hitResolve", (hit) => {
  if (player(hit.attackerId)?.isBot) return { damage: hit.damage * 0.75 };
});

hook("tileChanged", () => {
  store.set("crossings", Number(store.get("crossings") ?? 0) + 1);
});

command("!crossings", () => `Players have crossed ${store.get("crossings") ?? 0} tile boundaries.`);

timer("reminder", () => say("Type !crossings to see the movement counter."));
every(60, "reminder");
