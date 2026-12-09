# Example: Top-Down RTS / Squad Commander

This complete example turns Scrim from a shooter into a **point-and-click squad RTS** — demonstrating `player.setControlMode("cursor")`, `cursorClick`, zoomed-out camera control (`lookAhead: false`), custom beacon rally points (`world.spawnEntity`), `bot.moveTo` / `bot.hold`, and a custom Surface HUD.

## `scrim.json`

```json
{
  "id": "squad-commander",
  "title": "Squad Commander RTS",
  "blurb": "Click to command your AI squad, place rally beacons, and capture the central uplink.",
  "version": "1.0.0",
  "teams": ["raiders", "taskforce"],
  "relations": "versus",
  "map": "dust-yard",
  "bots": [4, 4],
  "scripts": ["scripts/game.ts"],
  "ui": {
    "hud": "default",
    "hideHud": ["arms", "vitals"],
    "crosshair": false
  }
}
```

## `scripts/game.ts`

```ts
import { announce, bot, graphics, hook, match, on, player, players, rules, world } from "scrim";
import { runScoreMatch, useSandboxLoadout } from "scrim/std";

rules.set("infiniteAmmo", true);
match.setHud("default", { hide: ["arms", "vitals"], crosshair: false });
useSandboxLoadout();

// Spawn a central capture pad & give human players RTS cursor controls:
runScoreMatch({
  title: "Squad Commander",
  scoreLimit: 15,
  timeLimit: 300,
  onStart: () => {
    const map = world.map();
    world.spawnEntity({
      x: map.width * 0.5,
      y: map.height * 0.5,
      shape: "pad",
      tag: "control-zone",
      label: "Central Zone",
      color: "#f4b247",
      radius: 3.0,
      lightRadius: 8,
      lightIntensity: 0.7,
      everywhere: true,
    });
  },
});

// Put every human player into zoomed-out cursor commander mode on spawn:
on("spawn", (e) => {
  const p = player(e.soldierId);
  if (!p || p.isBot) return;
  p.setControlMode("cursor");
  p.tune({ hpMax: 500, hide: 0 }); // Keep commander safe while commanding
  graphics.setCameraFor(p, {
    zoom: 0.58,
    lookAhead: false,
    transition: 0.35,
  });
  p.tell("RTS Mode: Right-click anywhere to move your squad. Left-click to hold & watch.");
});

// Handle world clicks from cursor mode:
on("cursorClick", (e) => {
  const commander = player(e.soldierId);
  if (!commander || commander.isBot) return;

  const squad = players.all({ team: commander.team, alive: true, bots: true });
  if (squad.length === 0) return;

  // Move or spawn a glowing rally beacon at the clicked point:
  const tag = `rally-${commander.team}`;
  let rally = world.entitiesByTag(tag)[0];
  if (!rally) {
    rally = world.spawnEntity({
      x: e.x,
      y: e.y,
      shape: "beacon",
      tag,
      color: e.button === 2 ? "#22e6ff" : "#f4b247",
      radius: 0.4,
      lightRadius: 4,
      lightIntensity: 0.6,
    }) ?? undefined;
  } else {
    rally.moveTo(e.x, e.y);
    rally.setColor(e.button === 2 ? "#22e6ff" : "#f4b247");
  }

  // Right-click (button 2) = Sprint Assault; Left-click (button 0) = Hold Position
  for (const unit of squad) {
    if (e.button === 2) {
      bot.moveTo(unit.id, e.x, e.y, { sprint: true });
    } else {
      bot.hold(unit.id, e.x, e.y);
    }
  }
});

// Keep bots aggressive around objectives:
hook("beforeStep", () => {
  // Optional: add zone capture scoring every second!
});
```
