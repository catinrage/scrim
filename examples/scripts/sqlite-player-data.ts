/** Run on a dedicated/desktop-hosted server: --script=examples/scripts/sqlite-player-data.ts.
 * This small game rewards visits with coins. Display names are demo keys, not authenticated identities.
 */
import { command, database, store } from "scrim";

database.execute("CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY, visits INTEGER NOT NULL DEFAULT 0, coins INTEGER NOT NULL DEFAULT 0)");
command("!profile", (player) => {
  if (!player) return "Join the match first.";
  const result = database.transaction([
    { sql: "INSERT INTO profiles(name, visits, coins) VALUES ($name, 1, 10) ON CONFLICT(name) DO UPDATE SET visits=visits+1, coins=coins+10", params: { name: player.name } },
    { sql: "SELECT visits, coins FROM profiles WHERE name = ?", params: [player.name] },
  ]);
  const profile = result[1]!.rows[0]!;
  store.set("lastProfile", { name: player.name, visits: profile.visits!, coins: profile.coins! });
  return `${player.name}: ${profile.visits} visits, ${profile.coins} coins (kept across server restarts).`;
}, "Load your persistent profile and earn ten coins.");
