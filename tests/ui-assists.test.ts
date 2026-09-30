/**
 * Assists on the overlay (the playtest round; sim/assists.ts): the kill
 * feed names the assister CS2-style — "Killer + Assister [icon] Victim", a
 * small flash icon before a flash assister — and the scoreboard shows
 * K · A · D, rows by kills, then assists, then fewest deaths.
 */
import { describe, expect, test } from "bun:test";
import { applyDamage } from "../src/sim/damage/damage";
import { applyStatus, BLINDED } from "../src/sim/damage/status";
import type { Sim } from "../src/sim/sim";
import type { Soldier } from "../src/sim/state";
import { rowHtml } from "../src/ui/killfeed";
import { scoreRows } from "../src/ui/scoreboard";
import { UiEvents, type FeedEntry, type Listener } from "../src/ui/ui-events";
import { blow } from "./damage-fixtures";
import { addAt, rangeSim } from "./sim-fixtures";

const listener = (localId: number): Listener => ({ localId, soundPings: false, ear: () => ({ x: 0, y: 0 }), canSee: () => true, canSeeSoldier: () => true });
const hurt = (sim: Sim, s: Soldier, by: Soldier, damage: number) => applyDamage(sim, s.id, blow({ damage, attackerId: by.id }));

function scene() {
  const sim = rangeSim({ rules: { botsAi: false } });
  const me = addAt(sim, 5.5, 3.5, { name: "Player" });
  const hawk = addAt(sim, 6.5, 3.5, { name: "Hawk", isBot: true });
  const viper = addAt(sim, 20.5, 3.5, { team: 1, name: "Viper", isBot: true });
  const cobra = addAt(sim, 22.5, 3.5, { team: 1, name: "Cobra", isBot: true });
  const ui = new UiEvents(sim, listener(me.id));
  return { sim, me, hawk, viper, cobra, ui };
}

const COLORS = ["#ff7556", "#7eaaff"];
const colorOf = (t: number) => COLORS[t] ?? null;

describe("the kill feed names the assister", () => {
  test("a damage assist: Killer + Assister, in their colours, no flash icon", () => {
    const { sim, me, hawk, viper, ui } = scene();
    hurt(sim, viper, hawk, 60);
    hurt(sim, viper, me, 60);
    ui.update(0, 1);
    const row = ui.feed[0]!;
    expect(row).toMatchObject({ killer: "Player", assister: "Hawk", assisterTeam: 0, flashAssist: false, victim: "Viper" });
    const html = rowHtml(row, colorOf);
    expect(html.indexOf("Player")).toBeLessThan(html.indexOf('class="feed-plus"'));
    expect(html.indexOf('class="feed-plus"')).toBeLessThan(html.indexOf("Hawk"));
    expect(html.indexOf("Hawk")).toBeLessThan(html.indexOf("feed-weapon"));
    expect(html).toContain("--team:#ff7556");
    expect(html).not.toContain("glyph--flash");
  });

  test("a flash assist: a small flash icon before the assister's name", () => {
    const { sim, me, hawk, viper, ui } = scene();
    applyStatus(sim, viper, BLINDED, 0.9, { source: "flash", by: hawk.id, hold: 2 });
    hurt(sim, viper, me, 200);
    ui.update(0, 1);
    const row = ui.feed[0]!;
    expect(row).toMatchObject({ assister: "Hawk", flashAssist: true });
    const html = rowHtml(row, colorOf);
    expect(html.indexOf("glyph--flash")).toBeGreaterThan(html.indexOf("feed-plus"));
    expect(html.indexOf("glyph--flash")).toBeLessThan(html.indexOf("Hawk"));
  });

  test("no assister: the row is today's — killer, icon, victim", () => {
    const { sim, me, viper, ui } = scene();
    hurt(sim, viper, me, 200);
    ui.update(0, 1);
    const row: FeedEntry = ui.feed[0]!;
    expect([row.assister, row.flashAssist]).toEqual(["", false]);
    expect(rowHtml(row, colorOf)).not.toContain("feed-assist");
  });
});

describe("the scoreboard: K · A · D", () => {
  test("rows carry assists and sort by kills, then assists, then fewest deaths", () => {
    const { sim, me, hawk, viper, cobra } = scene();
    me.kills = 3;
    hawk.kills = 3;
    hawk.assists = 2;
    me.assists = 1;
    viper.assists = 4;
    cobra.deaths = 1;
    const [raiders, force] = scoreRows(sim.state, me.id);
    expect(raiders!.rows.map((r) => [r.name, r.kills, r.assists, r.deaths])).toEqual([
      ["Hawk", 3, 2, 0],
      ["Player", 3, 1, 0],
    ]);
    expect(force!.rows.map((r) => [r.name, r.assists])).toEqual([
      ["Viper", 4],
      ["Cobra", 0],
    ]);
  });
});
