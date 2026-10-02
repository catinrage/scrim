/**
 * The words bot matches send most, the most frequent first (net/wire/dictionary.ts: the head of the wire's
 * dictionary — the first 127 are one byte as a key, the first 32 one byte as a value). Made by
 * `bun tools/wire-words.ts`, which plays a match in every mode and counts what travels; run it again when the
 * messages change much. A word missing here still travels: by its place further down the dictionary if a table
 * names it, inline if none does.
 *
 * `SHAPES`: the fields an event of each type usually has, in their order (the same tool): an event with exactly
 * those travels as its values alone; any other with its keys.
 */
export const WORDS: readonly string[] = [
  "sand", "stone", "", "wall", "earth", "body", "step", "impact", "centre", "idle", "shot", "graze",
  "wood", "hit", "entity", "drop", "floor", "death", "sighting", "start", "magOut", "magIn", "bolt", "scope",
  "cloth", "heard", "done", "cancel", "alarm", "reload", "restrain", "sound", "aim", "vy", "vx", "x",
  "y", "soldiers", "aimDist", "z", "angle", "soldierId", "foot", "entities", "vz", "crouch", "surface", "stride",
  "speed", "sightings", "weapon", "loud", "spin", "mag", "tracer", "spread", "mode", "punch", "burst", "x0",
  "y0", "end", "x1", "y1", "z1", "def", "on", "heat", "uid", "ammo", "count", "locked",
  "regen", "reserve", "hold", "punchVel", "tick", "status", "payload", "seq", "type", "nx", "ny", "nz",
  "ricochet", "by", "buttons", "recoil", "source", "team", "headshot", "damageType", "hp", "distance", "seen", "damage",
  "attackerId", "of", "at", "alive", "targetId", "hpLeft", "armourDamage", "targetKind", "sinceShot", "triggerArmed", "busy", "items",
  "notice", "hand", "deaths", "kills", "walking", "id", "exposure", "left", "stance", "fireCooldown", "life", "state",
  "alarmUntil", "assists", "fell", "spawnGuard", "kind", "reloadStage", "owner", "roster", "noticedBy", "event", "lastHit", "seenAt",
  "sights", "lastHand", "respawnTimer", "drawTimer", "picks", "reloadTimer", "alert", "flashlight", "raised", "lit", "radius", "actionTimer",
  "actor", "aimZ", "armour", "bot", "burstLeft", "charge", "grenadeHold", "hidden", "history", "isBot", "lastCommand", "ledger",
  "lift", "missed", "name", "perch", "pinged", "plan", "planFrom", "putAway", "seat", "seatIndex", "shotCount", "skin",
  "spawnIndex", "spawnPrimary", "summon", "veil", "entityId", "killerId", "victimId", "victimKind", "rack", "dropId", "score", "teams",
  "drawTime", "from", "slot", "to", "switch", "stage", "shooterId", "whizz", "level", "assisterId", "flashAssist", "spawn",
  "seenX", "seenY", "ago", "remains", "gone", "what", "age", "target", "phase", "note", "value", "heist",
  "kill", "amount", "reason", "why", "time", "travelled", "was", "noise", "stealth", "projectile",
];

export const SHAPES: Readonly<Record<string, readonly string[]>> = {
  alert: ["soldierId", "level", "was", "x", "y", "why", "target"],
  bullet: ["soldierId", "weapon", "x0", "y0", "x1", "y1", "z", "tracer", "end", "z1"],
  busy: ["soldierId", "what", "item", "state", "time"],
  death: ["victimId", "victimKind", "killerId", "source", "x", "y", "angle", "headshot", "damageType", "assisterId", "flashAssist"],
  drop: ["soldierId", "dropId", "weapon", "x", "y", "vx", "vy"],
  entity: ["entityId", "kind", "x", "y", "z", "owner"],
  heard: ["of", "x", "y", "z", "event"],
  heist: ["what", "phase", "by", "target", "entityId", "x", "y", "value", "note"],
  hit: ["targetId", "targetKind", "attackerId", "source", "damage", "armourDamage", "hpLeft", "x", "y", "z", "angle", "headshot", "distance", "damageType", "zone", "punch"],
  impact: ["soldierId", "weapon", "x", "y", "z", "nx", "ny", "nz", "surface", "ricochet"],
  kill: ["victimId", "victimKind", "killerId", "source", "headshot", "damageType", "assisterId", "flashAssist"],
  reload: ["soldierId", "weapon", "stage"],
  remains: ["soldierId", "life", "x", "y", "angle", "ago", "gone"],
  scope: ["soldierId", "level"],
  shot: ["soldierId", "weapon", "x", "y", "z", "angle", "burst", "mag", "tracer", "spread"],
  sighting: ["team", "soldierId", "seen", "by", "x", "y"],
  sound: ["of", "x", "y", "z", "by", "foot", "surface", "speed"],
  spawn: ["soldierId", "team", "x", "y", "angle"],
  stance: ["soldierId", "crouch", "x", "y"],
  status: ["targetId", "status", "amount", "hold", "source", "by"],
  step: ["soldierId", "x", "y", "foot", "surface", "speed", "loud"],
  switch: ["soldierId", "slot", "from", "to", "drawTime"],
  whizz: ["soldierId", "shooterId", "x", "y", "distance"],
};
