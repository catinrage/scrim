/** Game server HTTP example. Start examples/http-demo-backend.ts and grant this script its origin first.
 * Player ids/names here are demo identifiers, not authenticated accounts.
 */
import { command, defineRule, fetch, onFetch, player, type Json } from "scrim";
const backend = defineRule("http_demo.backend", { value: "http://127.0.0.1:8080", help: "HTTP demo backend origin (also grant it in script-http.json)." });
onFetch("profile", (response, data) => {
  const who = player(Number(data));
  if (!who) return;
  if (!response.ok) { who.tell(response.error ?? `Backend returned HTTP ${response.status}`); return; }
  const profile = response.json<{ coins: number }>();
  who.data.set("backendCoins", profile.coins);
  who.tell(`Backend profile: ${profile.coins} coins.`);
});
onFetch("submitted", (response, data: Json) => {
  player(Number(data))?.tell(response.ok ? "Result sent to the backend." : response.error ?? `Backend returned HTTP ${response.status}`);
});
command("!profile", (who) => {
  if (who) fetch(`${backend.value}/profile?name=${encodeURIComponent(who.name)}`, "profile", {}, who.id);
});
command("!submit", (who) => {
  if (who) fetch(`${backend.value}/match`, "submitted", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ player: who.name, kills: who.kills, deaths: who.deaths }),
  }, who.id);
});
