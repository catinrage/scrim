# Generic Scriptable 3D Entities <span class="scrim-badge">SDK v1.17</span>

With `world.spawnEntity(spec)`, scripts can spawn and control real 3D world objects — flags, objective terminals, loot crates, beacons, relics, control pads, or custom 3D SDF models — without any hardcoded native mode code.

## Spawning an Entity

```ts
import { world } from "scrim";

const flag = world.spawnEntity({
  x: 14.5,
  y: 22.0,
  shape: "flag",           // "flag" | "beacon" | "orb" | "crate" | "pillar" | "pad" | custom SDF model id
  tag: "ctf-flag-0",       // Script query tag (world.entitiesByTag)
  label: "Raiders Flag",   // Short display label
  color: "#e04c3c",        // Hex tint for cloth, glow, and point light
  state: "home",           // Public state string replicated to clients
  team: 0,
  radius: 0.45,
  height: 1.6,
  lightRadius: 5.5,        // Dynamic 3D point light radius in metres (0 = off)
  lightIntensity: 0.65,
  everywhere: true,        // Bypass fog-of-war interest culling for global objectives
});
```

## Built-In Shapes & Custom 3D SDF Models

| `shape` Value | Visual Renderer |
| --- | --- |
| `"flag"` | Full 3D pedestal stand, metallic pole, and real wind-driven billowing cloth shader (`home`, `carried`, and lying `dropped` poses) |
| `"beacon"` | Pulsing 3D objective ring + elevated emissive core |
| `"orb"` | Floating glowing energy sphere with ground halo |
| `"crate"` / `"pillar"` | Ground ring + volumetric objective glow |
| `"pad"` | Wide flat capture/teleport pad ring on the floor |
| Any model id from `data/models.json` | Renders your custom 3D SDF model through Scrim's hardware SDF renderer (`models.exists(id)`) |

## Interactive Objects (`E` Press or Channeled Hold)

Enable `interactable: true` so nearby living players automatically get an in-world `E` HUD prompt and fire the `"entityInteract"` event when triggered:

```ts
import { announce, on, player, world } from "scrim";

// Spawn a 3-second channeled hack terminal:
world.spawnEntity({
  x: 20,
  y: 18,
  shape: "beacon",
  tag: "uplink-terminal",
  label: "Data Uplink",
  color: "#22e6ff",
  interactable: true,
  prompt: "Hack Uplink",
  interactRadius: 2.2,
  interactTime: 3.0,     // 0 = instant E press; > 0 = channeled progress bar while holding E
  lightRadius: 6,
  lightIntensity: 0.8,
});

on("entityInteract", (e) => {
  if (e.tag !== "uplink-terminal") return;
  const hacker = player(e.soldierId);
  const terminal = world.entity(e.entityId);
  if (!hacker || !terminal) return;

  terminal.setState("hacked");
  terminal.setColor("#3ec97a");
  terminal.setInteract({ interactable: false });
  announce(`${hacker.name} hacked the Data Uplink!`);
});
```

## Carrier Attachment & Auto-Drop on Death

Attach any custom entity to a living player (`"back"`, `"hand"`, `"head"`, or `"overhead"`). The engine automatically moves the entity with the carrier every tick and detaches it onto the floor if the carrier dies or leaves:

```ts
// Attach to carrier's back:
if (ent.attachTo(carrier.id, "back")) {
  ent.setState("carried");
}

// Detach manually at a specific location (or current spot when omitted):
ent.detach(homeX, homeY);
ent.setState("home");
```

## Live Mutators & Querying

Every custom entity supports live updates that replicate immediately to clients:

```ts
// Query all custom entities with a tag:
const relays = world.entitiesByTag("uplink-terminal");

for (const ent of relays) {
  ent.moveTo(newX, newY);
  ent.setState("active");
  ent.setLabel("Active Relay");
  ent.setColor("#ffaa22");
  ent.setShape("orb");
  ent.setLight(8, 1.2);
  ent.setEverywhere(true);
  ent.setInteract({ interactable: true, prompt: "Collect", radius: 2.0, time: 0 });
}
```

::: info Capacity & Round Cleanup
Up to `128` simultaneous custom entities are supported per match. Custom entities are round-scoped (`match.resetRound()` and `match.cleanArena()` clear them cleanly so your `onStart` / `onRoundStart` callback can respawn fresh objectives).
:::
