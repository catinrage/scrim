/**
 * @title VIP Escort
 * @blurb Team 0 protects a heavily armoured VIP to extraction or timeout while Team 1 hunts them down.
 * @mode tdm
 * @map dust-yard
 *
 * Tactical VIP Escort: each round one Defender on Team 0 becomes the VIP with heavy kevlar and a sidearm. Defenders
 * win a round by escorting the VIP to the marked Extraction Zone, eliminating all Assassins, or keeping the VIP alive
 * until the round clock expires. Assassins win a round the instant the VIP falls.
 *
 * Rules: `vip.rounds` (rounds to win), `vip.time` (round clock seconds), `vip.hp` (VIP HP), `vip.armour` (VIP armour).
 */
import { after, announce, audio, centerPrint, command, defineRule, dice, effects, every, hook, match, math, on, player, players, rules, say, sayTeam, screen, show, store, timer, world, type Player } from "scrim";

const DEFENDERS = 0;
const ASSASSINS = 1;
const EXTRACT_ZONE_ID = "vip-extract";
const EXTRACT_ZONE_KEY = `script:${EXTRACT_ZONE_ID}`;

const VIP_KIT = ["usp-s", "smoke", "knife"] as const;
const GUARD_KIT = ["m4a1s", "usp-s", "flash", "knife"] as const;
const ASSASSIN_KIT = ["ak47", "p250", "he", "knife"] as const;

const roundsRule = defineRule("vip.rounds", { value: 5, min: 1, max: 15, help: "Rounds needed to win VIP Escort." });
const timeRule = defineRule("vip.time", { value: 90, min: 20, max: 300, help: "Seconds per round in VIP Escort." });
const vipHpRule = defineRule("vip.hp", { value: 160, min: 100, max: 400, help: "Max HP of the VIP." });
const vipArmourRule = defineRule("vip.armour", { value: 200, min: 50, max: 300, help: "Heavy armour of the VIP." });

rules.set("friendlyFire", false);
show("vip", "public");

const vipIdNow = (): number => (store.get("vipId") as number | undefined) ?? -1;
const phaseNow = (): string => (store.get("phase") as string | undefined) ?? "live";

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? "0" : ""}${r}`;
}

/** Pick a deterministic walkable extraction point far from Team 0's spawns. */
function placeExtractionZone(): { readonly x: number; readonly y: number } {
  const info = world.map();
  const defSpawns = info.spawns[DEFENDERS] ?? [];
  const oppSpawns = info.spawns[ASSASSINS] ?? [];
  let cx = info.width * 0.5;
  let cy = info.height * 0.5;
  if (defSpawns.length > 0) {
    cx = defSpawns.reduce((a, p) => a + p.x, 0) / defSpawns.length;
    cy = defSpawns.reduce((a, p) => a + p.y, 0) / defSpawns.length;
  }
  let best = oppSpawns[0] ?? { x: info.width * 0.5, y: info.height * 0.5 };
  let bestDist = -1;
  for (const s of oppSpawns) {
    const d = math.hypot(s.x - cx, s.y - cy);
    if (d > bestDist && world.isWalkable(s.x, s.y)) {
      bestDist = d;
      best = s;
    }
  }
  store.set("extractX", best.x);
  store.set("extractY", best.y);
  world.zone(EXTRACT_ZONE_ID, { x: best.x, y: best.y, r: 3.5 });
  return best;
}

function kitFor(p: Player): readonly string[] {
  if (p.id === vipIdNow()) return VIP_KIT;
  return p.team === DEFENDERS ? GUARD_KIT : ASSASSIN_KIT;
}

function equipPlayer(p: Player): void {
  const isVip = p.id === vipIdNow();
  p.data.set("vip", isVip);
  if (isVip) {
    p.tune({ hpMax: vipHpRule.value, speed: 0.96 });
  } else {
    p.tune({ hpMax: null, speed: null });
  }
  if (!p.alive) return;
  p.strip();
  for (const item of kitFor(p)) p.give(item);
  p.hp = p.hpMax;
  p.armour = isVip ? vipArmourRule.value : p.team === DEFENDERS ? 75 : 50;
}

function updateHud(): void {
  const round = (store.get("round") as number | undefined) ?? 1;
  const s0 = (store.get("score0") as number | undefined) ?? 0;
  const s1 = (store.get("score1") as number | undefined) ?? 0;
  const left = (store.get("timeLeft") as number | undefined) ?? timeRule.value;
  const vip = player(vipIdNow());
  const vipLine = vip ? `VIP: ${vip.name} (${vip.alive ? `${vip.hp} HP · ${vip.armour} AP` : "DOWN"})` : "VIP: None";
  for (const p of players.all()) {
    const order = p.id === vipIdNow()
      ? "YOU ARE THE VIP — Reach Extraction or survive!"
      : p.team === DEFENDERS
        ? "DEFEND THE VIP until extraction or timeout"
        : "ASSASSINATE THE VIP to win the round";
    screen.panel(p, "vip-escort", {
      title: `VIP ESCORT · R${round} · ${formatClock(left)}`,
      anchor: "top",
      text: [order, `${vipLine} · Score ${s0} - ${s1} (First to ${roundsRule.value})`],
    });
  }
}

function startRound(roundNum: number): void {
  if (store.get("winner") !== undefined) return;
  if (roundNum > 1) match.cleanArena();
  const extract = placeExtractionZone();

  const defenders = players.ofTeam(DEFENDERS);
  const lastVip = (store.get("lastVipId") as number | undefined) ?? -1;
  const pool = defenders.length > 1 ? defenders.filter((p) => p.id !== lastVip) : defenders;
  const vip = dice.pick(pool);

  store.set("round", roundNum);
  store.set("phase", "live");
  store.set("timeLeft", timeRule.value);
  store.set("vipId", vip ? vip.id : -1);
  if (vip) store.set("lastVipId", vip.id);

  for (const p of players.all()) {
    if (!p.alive) p.respawn();
    equipPlayer(p);
  }

  if (vip) {
    announce(`Round ${roundNum}: ${vip.name} is the VIP!`);
    vip.centerPrint("YOU ARE THE VIP! Reach the gold Extraction Zone.");
    sayTeam(DEFENDERS, `Escort VIP ${vip.name} to Extraction (${Math.round(extract.x)}, ${Math.round(extract.y)}) or hold out for ${timeRule.value}s.`);
    sayTeam(ASSASSINS, `Hunt down VIP ${vip.name} before extraction or timeout!`);
    effects.emit("aura", { x: vip.x, y: vip.y, scale: 1.5, color: "#f5c542" });
  }
  updateHud();
}

function endRound(winnerTeam: number, reason: string): void {
  if (phaseNow() !== "live" || store.get("winner") !== undefined) return;
  store.set("phase", "intermission");
  const key = winnerTeam === DEFENDERS ? "score0" : "score1";
  const nextScore = ((store.get(key) as number | undefined) ?? 0) + 1;
  store.set(key, nextScore);
  match.setScore(DEFENDERS, (store.get("score0") as number | undefined) ?? 0);
  match.setScore(ASSASSINS, (store.get("score1") as number | undefined) ?? 0);

  const label = winnerTeam === DEFENDERS ? "Defenders" : "Assassins";
  say(`${reason} ${label} win Round ${(store.get("round") as number | undefined) ?? 1}!`);
  centerPrint(`${label.toUpperCase()} WIN THE ROUND`);
  updateHud();

  if (nextScore >= roundsRule.value) {
    store.set("winner", winnerTeam);
    store.set("phase", "over");
    say(`${label} win VIP Escort (${(store.get("score0") as number | undefined) ?? 0} - ${(store.get("score1") as number | undefined) ?? 0})!`);
    match.end(winnerTeam);
    return;
  }
  after(4, "vip_next_round");
}

function initMatch(): void {
  store.set("winner", undefined);
  store.set("score0", 0);
  store.set("score1", 0);
  store.set("lastVipId", -1);
  match.setScore(DEFENDERS, 0);
  match.setScore(ASSASSINS, 0);
  startRound(1);
}

timer("vip_next_round", () => {
  if (store.get("winner") !== undefined) return;
  const next = ((store.get("round") as number | undefined) ?? 1) + 1;
  startRound(next);
});

timer("vip_tick", () => {
  if (store.get("winner") !== undefined || phaseNow() !== "live") return;
  const ex = store.get("extractX") as number | undefined;
  const ey = store.get("extractY") as number | undefined;
  if (ex !== undefined && ey !== undefined) {
    effects.emit("sigil", { x: ex, y: ey, scale: 3.5, color: "#f5c542" });
  }
  const left = ((store.get("timeLeft") as number | undefined) ?? timeRule.value) - 1;
  store.set("timeLeft", Math.max(0, left));
  if (left === 30 || left === 10) announce(`${left}s left for the Assassins to eliminate the VIP!`);
  if (left <= 0) {
    endRound(DEFENDERS, "Round clock expired — the VIP survived!");
    return;
  }
  updateHud();
});

every(1, "vip_tick");
initMatch();

hook("beforeSpawnFinalize", (s) => {
  const p = player(s.soldierId);
  if (p) return { kit: [...kitFor(p)] };
  return { kit: s.team === DEFENDERS ? [...GUARD_KIT] : [...ASSASSIN_KIT] };
});
hook("beforePickup", (p) => (p.soldierId === vipIdNow() ? null : undefined));
hook("beforeDrop", (d) => (d.soldierId === vipIdNow() ? null : undefined));
hook("beforeRespawnDelay", () => (phaseNow() === "live" ? { delay: -1 } : { delay: 1 }));
hook("beforeMatchEnd", () => (store.get("winner") === undefined ? null : undefined));

hook("afterZoneEnter", (z) => {
  if (phaseNow() !== "live" || z.zone !== EXTRACT_ZONE_KEY) return;
  if (z.soldierId !== vipIdNow()) return;
  const vip = player(z.soldierId);
  if (!vip || !vip.alive) return;
  audio.play("bell", { x: vip.x, y: vip.y });
  effects.emit("burst", { x: vip.x, y: vip.y, scale: 2.2, color: "#f5c542" });
  endRound(DEFENDERS, `VIP ${vip.name} reached the Extraction Zone!`);
});

on("spawn", (e) => {
  const p = player(e.soldierId);
  if (p) equipPlayer(p);
  updateHud();
});

on("death", (e) => {
  if (phaseNow() !== "live" || e.summon !== undefined || e.switched || store.get("winner") !== undefined) return;
  if (e.victimId === vipIdNow()) {
    const vip = player(e.victimId);
    const killer = player(e.killerId);
    const note = killer && vip && !killer.is(vip) ? `${killer.name} assassinated VIP ${vip.name}!` : "The VIP was eliminated!";
    audio.play("boom", { x: e.x, y: e.y });
    endRound(ASSASSINS, note);
    return;
  }
  if (players.ofTeam(ASSASSINS).length > 0 && players.alive(ASSASSINS).length === 0) {
    endRound(DEFENDERS, "All Assassins have been eliminated!");
    return;
  }
  updateHud();
});

on("leave", (e) => {
  if (phaseNow() !== "live" || store.get("winner") !== undefined) return;
  if (e.soldierId === vipIdNow()) {
    const livingDefs = players.alive(DEFENDERS);
    const replacement = dice.pick(livingDefs);
    if (replacement) {
      store.set("vipId", replacement.id);
      equipPlayer(replacement);
      announce(`Previous VIP left — ${replacement.name} is now the VIP!`);
      replacement.centerPrint("YOU ARE NOW THE VIP!");
    } else {
      endRound(ASSASSINS, "The VIP left with no defenders remaining!");
    }
  }
  updateHud();
});

on("reset", () => {
  initMatch();
});

command(
  "!vip",
  (who) => {
    if (!who) return undefined;
    const vip = player(vipIdNow());
    return vip ? `Current VIP: ${vip.name} (${vip.alive ? `${vip.hp} HP, ${vip.armour} AP` : "down"}).` : "No VIP assigned.";
  },
  "Show who the current VIP is.",
);
