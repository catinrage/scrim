/**
 * The words bot matches send most, the most frequent first (net/wire/dictionary.ts: the head of the wire's
 * dictionary — the first 127 are one byte as a key, the first 32 one byte as a value). Made by
 * `bun tools/wire-words.ts`, which plays a match in every mode and counts what travels; run it again when the
 * messages change much. A word missing here still travels: by its place further down the dictionary if a table
 * names it, inline if none does.
 */
export const WORDS: readonly string[] = [
  "sand", "stone", "", "wall", "earth", "body", "step", "impact", "centre", "idle", "shot", "graze",
  "wood", "hit", "entity", "drop", "floor", "death", "sighting", "start", "magOut", "magIn", "bolt", "scope",
  "cloth", "heard", "done", "cancel", "alarm", "reload", "restrain", "sound", "x", "y", "aim", "stride",
  "vy", "vx", "spawnGuard", "tick", "at", "time", "soldiers", "aimDist", "z", "angle", "soldierId", "foot",
  "sightings", "entities", "vz", "crouch", "sinceShot", "surface", "speed", "weapon", "loud", "respawnTimer", "spin", "mag",
  "tracer", "fireCooldown", "spread", "mode", "punch", "burst", "x0", "y0", "end", "x1", "y1", "z1",
  "def", "on", "heat", "uid", "ammo", "count", "locked", "regen", "reserve", "hold", "punchVel", "age",
  "status", "payload", "seq", "type", "nx", "ny", "nz", "ricochet", "by", "buttons", "recoil", "source",
  "team", "headshot", "damageType", "hp", "distance", "seen", "damage", "attackerId", "of", "alive", "targetId", "hpLeft",
  "armourDamage", "targetKind", "drawTimer", "triggerArmed", "reloadTimer", "busy", "items", "notice", "hand", "deaths", "kills", "walking",
  "id", "exposure", "left", "stance", "life", "state", "alarmUntil", "assists", "fell", "kind", "reloadStage", "owner",
  "roster", "noticedBy", "event", "lastHit", "seenAt", "sights", "lastHand", "picks", "alert", "flashlight", "raised", "lit",
  "radius", "actionTimer", "actor", "aimZ", "armour", "bot", "burstLeft", "charge", "grenadeHold", "hidden", "history", "isBot",
  "lastCommand", "ledger", "lift", "missed", "name", "perch", "pinged", "plan", "planFrom", "putAway", "seat", "seatIndex",
  "shotCount", "skin", "spawnIndex", "spawnPrimary", "summon", "veil", "entityId", "killerId", "victimId", "victimKind", "rack", "dropId",
  "score", "teams", "drawTime", "from", "slot", "to", "switch", "stage", "shooterId", "whizz", "level", "assisterId",
  "flashAssist", "spawn", "seenX", "seenY", "ago", "remains", "gone", "what", "target", "phase", "note", "value",
  "heist", "kill", "amount", "reason", "why", "travelled", "was", "noise", "stealth", "projectile",
];
