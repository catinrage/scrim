/**
 * Scrim: Heist — Asymmetric Night Stealth Heist built 100% on the public SDK ("scrim" + "scrim/std").
 *
 * Thieves infiltrate the dark Depot with lockpicks, flashlights, and noise makers, crack Vault Loot
 * cases (`world.spawnEntity` + `interactTime`), carry glowing loot bags (`setCarrier`, auto-drop on
 * death) to the Extraction Pad, and escape before the Police timer runs out. Guards patrol posts
 * with tasers, cuffs, keys, and flashlights, triggering the Alarm on contact or vault breach.
 */
import { announce, audio, bot, dice, every, graphics, hook, match, math, on, player, players, rules, seconds, store, tables, world } from "scrim";
import { scoreEnemyKill } from "scrim/std";

const THIEVES_TEAM = 0;
const GUARDS_TEAM = 1;
const LOOT_GOAL = Math.max(1, Math.round(match.option("lootGoal") ?? 2));
const POLICE_TIME_S = Math.max(20, Math.round(match.option("policeTime") ?? 90));
const INTERMISSION_S = Math.max(2, match.option("intermission") ?? 10);

interface HeistState {
  phase: "play" | "over";
  match: number;
  secured: number;
  alarm: boolean;
  alarmAt: number;
  endedAt: number;
}

rules.set("infiniteAmmo", false);
rules.set("spawnProtection", 0);
match.setHud("default");
match.setDropOnDeath(false);
match.setHurry(false);

// Nighttime dark-depot atmosphere
graphics.setAtmosphere({
  fogColor: "#0c1324",
  fogDensity: 0.2,
  ambientTint: "#1b2742",
  sunTint: "#3c4f78",
});

function heistKitFor(team: number): string[] {
  if (team === THIEVES_TEAM) {
    return ["lockpick", "noise-maker", "duty-flashlight", "glock-18"];
  }
  return ["keys", "cuffs", "duty-flashlight", "taser", "usp-s"];
}

function equipHeistKit(who: ReturnType<typeof player>): void {
  if (!who || !who.alive || who.isSummon) return;
  who.strip();
  for (const id of heistKitFor(who.team)) who.give(id);
}

hook("spawn", (p) => {
  const who = player(p.soldierId);
  const team = who ? who.team : p.team;
  return { kit: heistKitFor(team), protection: 0 };
});

// Zero mid-heist respawns
hook("respawnDelay", () => ({ delay: -1 }));

function loadState(): HeistState {
  const raw = store.get("heist:state") as Record<string, unknown> | undefined;
  if (!raw) return { phase: "play", match: 1, secured: 0, alarm: false, alarmAt: -1, endedAt: -1 };
  return raw as unknown as HeistState;
}

function saveState(st: HeistState): void {
  store.set("heist:state", { ...st });
  tables.set("heist", "status", { ...st, goal: LOOT_GOAL, policeTime: POLICE_TIME_S });
}

function triggerAlarm(reason: string): void {
  const st = loadState();
  if (st.phase !== "play" || st.alarm) return;
  st.alarm = true;
  st.alarmAt = seconds();
  saveState(st);
  const map = world.map();
  audio.play("bell", { x: map.width * 0.5, y: map.height * 0.5, volume: 0.9 });
  graphics.flash("#ff2b2b", 0.28, 0.35);
  announce(`ALARM! ${reason} — Police arrive in ${POLICE_TIME_S}s!`);
  match.setState({
    hurry: true,
    goal: `ALARM · ${st.secured}/${LOOT_GOAL} Loot · Police ${POLICE_TIME_S}s`,
  });
}

function spawnHeistObjectives(): void {
  for (const old of world.entities("custom")) {
    if (old.tag.startsWith("heist-")) old.remove();
  }
  const map = world.map();
  const lootSpots = map.placements.filter((p) => p.kind === "safe" || p.kind === "loot");
  const extractSpots = map.placements.filter((p) => p.kind === "extraction");

  // Spawn up to 3 Vault Loot cases
  const chosenLoot: { x: number; y: number }[] = [];
  for (const p of lootSpots) {
    if (chosenLoot.length >= 3) break;
    if (world.isWalkable(p.x, p.y)) chosenLoot.push({ x: p.x, y: p.y });
  }
  for (let tries = 0; tries < 40 && chosenLoot.length < 3; tries++) {
    const x = dice.range(map.width * 0.25, map.width * 0.85);
    const y = dice.range(map.height * 0.2, map.height * 0.8);
    if (world.isWalkable(x, y)) chosenLoot.push({ x, y });
  }
  chosenLoot.forEach((pt, idx) => {
    world.spawnEntity({
      x: pt.x,
      y: pt.y,
      shape: "crate",
      tag: `heist-loot-${idx}`,
      label: `Vault ${idx + 1}`,
      color: "#f5c242",
      state: "locked",
      radius: 0.55,
      height: 0.9,
      interactable: true,
      prompt: "Crack Vault & Take Loot",
      interactRadius: 2.3,
      interactTime: 2.0,
      lightRadius: 5.5,
      lightIntensity: 0.75,
      everywhere: true,
    });
  });

  // Spawn Extraction Zone
  const ext = extractSpots[0] ?? map.spawns[THIEVES_TEAM]?.[0] ?? { x: 4, y: 4 };
  world.spawnEntity({
    x: ext.x,
    y: ext.y,
    shape: "pad",
    tag: "heist-extract",
    label: "Extraction",
    color: "#3ec97a",
    state: "ready",
    radius: 3.0,
    interactable: false,
    lightRadius: 7.0,
    lightIntensity: 0.65,
    everywhere: true,
  });

  // Position guards at map guard-posts if present
  const posts = map.placements.filter((p) => p.kind === "guard-post");
  const guards = players.all({ team: GUARDS_TEAM, alive: true });
  guards.forEach((g, i) => {
    const post = posts[i];
    if (post && world.isWalkable(post.x, post.y)) g.teleport(post.x, post.y);
  });
}

function beginHeist(matchNum: number): void {
  const now = seconds();
  const st: HeistState = { phase: "play", match: matchNum, secured: 0, alarm: false, alarmAt: -1, endedAt: -1 };
  saveState(st);
  match.setState({
    phase: "play",
    match: matchNum,
    round: 0,
    startedAt: now,
    endedAt: -1,
    scoreLimit: LOOT_GOAL,
    timeLimit: 0,
    intermission: INTERMISSION_S,
    winner: -1,
    endedBy: "",
    frozen: false,
    botsThink: true,
    hurry: false,
    title: "Heist",
    goal: `Extract ${LOOT_GOAL} Loot Bags`,
    banner: "",
    ffa: false,
  });
  for (const p of players.all({ alive: true })) equipHeistKit(p);
  spawnHeistObjectives();
}

if (!store.has("heist:state")) beginHeist(1);
on("reset", () => beginHeist(1));

// Only Thieves may crack locked vaults; Guards may lock down dropped loot
hook("interact", (p) => {
  const ent = world.entity(p.entityId);
  const who = player(p.soldierId);
  if (!ent || !who || ent.kind !== "custom") return;
  if (!ent.tag.startsWith("heist-loot-")) return;
  if (ent.carrier >= 0) return null;
  if (who.team === GUARDS_TEAM && ent.state !== "dropped") return null;
});

on("entityInteract", (e) => {
  if (!e.tag.startsWith("heist-loot-")) return;
  const st = loadState();
  if (st.phase !== "play") return;
  const bag = world.entity(e.entityId);
  const who = player(e.soldierId);
  if (!bag || !who || !who.alive || bag.carrier >= 0) return;

  if (who.team === THIEVES_TEAM) {
    // Only carry one loot bag at a time
    const alreadyCarrying = world.entities("custom").some((c) => c.tag.startsWith("heist-loot-") && c.carrier === who.id);
    if (alreadyCarrying) {
      who.tell("Already carrying a loot bag — extract it first!");
      return;
    }
    bag.attachTo(who.id);
    bag.setState("carried");
    bag.setInteract({ interactable: false });
    audio.play("pickup", { x: who.x, y: who.y, volume: 0.75 });
    announce(`${who.name} grabbed a Vault Loot Bag!`);
    triggerAlarm("Vault breached");
  } else if (who.team === GUARDS_TEAM && bag.state === "dropped") {
    bag.setState("locked");
    bag.setInteract({ interactable: true, prompt: "Crack Vault & Take Loot", time: 2.0 });
    announce(`${who.name} secured dropped loot!`);
  }
});

// Combat hits raise the alarm
on("hit", (e) => {
  const st = loadState();
  if (st.phase !== "play") return;
  if (e.damage >= 5) triggerAlarm("Intruder spotted");
});

on("death", (e) => {
  const st = loadState();
  if (st.phase !== "play") return;
  scoreEnemyKill(e, { teamScore: false });
  // Mark any loot dropped by the dead carrier as pickable
  for (const bag of world.entities("custom")) {
    if (!bag.tag.startsWith("heist-loot-") || bag.carrier >= 0) continue;
    if (bag.state === "carried") {
      bag.setState("dropped");
      bag.setInteract({ interactable: true, prompt: "Grab / Secure Loot", time: 1.0 });
    }
  }
});

function finishHeist(winner: number, reason: string, banner: string): void {
  const st = loadState();
  if (st.phase === "over") return;
  st.phase = "over";
  st.endedAt = seconds();
  saveState(st);
  match.setState({ banner, hurry: false });
  match.end(winner, reason);
}

// 1 Hz extraction checks, police countdown, elimination checks, and bot AI
every(1, () => {
  const st = loadState();
  const now = seconds();
  if (st.phase === "over") {
    if (st.endedAt >= 0 && now - st.endedAt >= INTERMISSION_S) {
      const nextNum = st.match + 1;
      match.clearScores();
      match.resetRound(true);
      beginHeist(nextNum);
      match.emitMode("start", -1, nextNum);
    }
    return;
  }

  const ext = world.entitiesByTag("heist-extract")[0];
  const bags = world.entities("custom").filter((e) => e.tag.startsWith("heist-loot-"));

  // Check loot extraction
  if (ext) {
    for (const bag of bags) {
      if (bag.carrier < 0) continue;
      const carrier = player(bag.carrier);
      if (!carrier || !carrier.alive) {
        bag.detach();
        bag.setState("dropped");
        bag.setInteract({ interactable: true, prompt: "Grab / Secure Loot", time: 1.0 });
        continue;
      }
      if (math.hypot(carrier.x - ext.x, carrier.y - ext.y) <= 3.2) {
        bag.remove();
        st.secured += 1;
        saveState(st);
        match.setScore(THIEVES_TEAM, st.secured);
        carrier.money = carrier.money + 2500;
        audio.play("bell", { x: ext.x, y: ext.y, volume: 0.9 });
        announce(`${carrier.name} extracted Loot (${st.secured}/${LOOT_GOAL})!`);
        if (st.secured >= LOOT_GOAL) {
          finishHeist(THIEVES_TEAM, "extracted", "THIEVES ESCAPED WITH THE LOOT!");
          return;
        }
      }
    }
  }

  // Check elimination
  const allThieves = players.all({ team: THIEVES_TEAM }).filter((p) => !p.isSummon);
  const allGuards = players.all({ team: GUARDS_TEAM }).filter((p) => !p.isSummon);
  const aliveThieves = allThieves.filter((p) => p.alive);
  const aliveGuards = allGuards.filter((p) => p.alive);
  if (aliveThieves.length === 0 && allThieves.length > 0) {
    finishHeist(GUARDS_TEAM, "caught", "GUARDS STOPPED THE HEIST!");
    return;
  }
  if (aliveGuards.length === 0 && allGuards.length > 0 && st.secured >= 1) {
    finishHeist(THIEVES_TEAM, "cleared", "THIEVES CLEARED THE DEPOT!");
    return;
  }

  // Police response countdown once alarm sounds
  if (st.alarm) {
    const left = Math.max(0, Math.ceil(POLICE_TIME_S - (now - st.alarmAt)));
    match.setState({ goal: `ALARM · ${st.secured}/${LOOT_GOAL} Loot · Police ${left}s` });
    if (left <= 0) {
      finishHeist(GUARDS_TEAM, "police", "POLICE ARRIVED — HEIST FAILED!");
      return;
    }
  }

  // Tactical bot AI
  const looseBags = bags.filter((b) => b.carrier < 0);
  const carriedBags = bags.filter((b) => b.carrier >= 0);
  for (const t of aliveThieves) {
    if (!t.isBot) continue;
    const myBag = bags.find((b) => b.carrier === t.id);
    if (myBag && ext) bot.moveTo(t.id, ext.x, ext.y, { sprint: true });
    else if (looseBags.length > 0) {
      const target = looseBags[t.id % looseBags.length]!;
      bot.moveTo(t.id, target.x, target.y, { sprint: st.alarm });
    }
  }
  for (const g of aliveGuards) {
    if (!g.isBot) continue;
    if (carriedBags.length > 0) {
      const c = carriedBags[g.id % carriedBags.length]!;
      bot.moveTo(g.id, c.x, c.y, { sprint: true });
    } else if (looseBags.length > 0) {
      const watch = looseBags[g.id % looseBags.length]!;
      bot.hold(g.id, watch.x, watch.y);
    }
  }
});
