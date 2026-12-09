# Control Modes & 2D/2.5D Camera Control <span class="scrim-badge">SDK v1.17</span>

Scrim lets custom games break out of standard tactical-shooter controls to build **top-down RTS, tower defense, twin-stick arcades, fixed-arena brawlers, or asymmetric commander games**.

## Player Control Modes (`player.setControlMode`)

Switch any player between three control modes at runtime:

| Mode | Behavior | Ideal Genres |
| --- | --- | --- |
| `"soldier"` *(default)* | Standard WASD movement, aim, weapon fire/alt, reload, crouch, and `E` interact | Shooters, survival, CTF, extraction |
| `"cursor"` | Reveals a free pointer cursor, suppresses weapon Fire/Alt, and emits `"cursorClick"` with world `(x, y)` coordinates + closest entity id (`<= 1.5 m`, or `-1`) on left/right click | RTS, tower defense, squad commander, tactical clickers |
| `"raw"` | Suppresses standard soldier locomotion and weapon actions while forwarding `cursorClick` and leaving full control to your script + registered `input.registerAction` keys | Custom vehicles, board games, card/auto-battlers, minigames |

```ts
import { bot, graphics, on, player, players, world } from "scrim";

// Switch a player into RTS commander mode:
function enterCommanderMode(p: ReturnType<typeof player>): void {
  if (!p) return;
  p.setControlMode("cursor");
  graphics.setCameraFor(p, {
    zoom: 0.62,       // Zoom out for a wide tactical view
    lookAhead: false, // Stop the camera from leaning toward the mouse cursor
    transition: 0.35,
  });
}

// React to left-click (button === 0) and right-click (button === 2) in world coordinates:
on("cursorClick", (e) => {
  const commander = player(e.soldierId);
  if (!commander) return;

  if (e.button === 0 && e.entityId >= 0) {
    commander.data.set("selected", e.entityId);
    commander.tell(`Selected entity #${e.entityId}`);
    return;
  }

  if (e.button === 2) {
    // Order all friendly bots to move to the clicked world coordinate!
    for (const unit of players.all({ team: commander.team, alive: true, bots: true })) {
      bot.moveTo(unit.id, e.x, e.y, { sprint: true });
    }
  }
});
```

## 2D/2.5D Camera Control (`graphics.setCamera`)

Use `graphics.setCamera(spec)` (match-wide) or `graphics.setCameraFor(player, spec)` (per-player override) to smoothly transition zoom, offsets, screen roll, fixed arena framing, or entity/soldier tracking:

```ts
import { graphics } from "scrim";

// Fixed top-down arena camera centered on (24, 18), zoomed out with no cursor look-ahead:
graphics.setCamera({
  lockX: 24,
  lockY: 18,
  zoom: 0.7,
  lookAhead: false,
  transition: 0.4,
});

// Follow a moving payload/boss entity for one player:
graphics.setCameraFor(p, {
  followEntity: payload.id,
  zoom: 0.85,
  lookAhead: false,
  transition: 0.3,
});

// Dramatic kill-cam zoom onto the killer:
graphics.setCameraFor(victim, {
  followSoldier: killer.id,
  zoom: 1.4,
  roll: 4,
  transition: 0.25,
});

// Restore default camera:
graphics.setCameraFor(victim, null);
```

### `CameraOverride` Fields

| Field | Range / Type | Description |
| --- | --- | --- |
| `zoom` | `0.45..2.2` | `> 1` zooms in, `< 1` zooms out |
| `offsetX` / `offsetY` | `-30..30` m | World-space camera offset |
| `roll` | `-15..15` deg | Screen-space camera roll |
| `lockX` / `lockY` | `number` (m) | Pin camera X and/or Y to fixed world coordinates |
| `followEntity` | `entityId` | Track a world entity instead of the local soldier (`-1` clears) |
| `followSoldier` | `soldierId` | Track another soldier instead of the local soldier (`-1` clears) |
| `lookAhead` | `boolean` | Set `false` to disable cursor look-ahead leaning |
| `transition` | `seconds` | Smooth interpolation duration (default `0.25` s) |

## Custom Key Actions (`input.registerAction`)

Register script-owned abilities or hotkeys that appear in the player's keybind UI and respect user remappings:

```ts
import { effects, input } from "scrim";

input.registerAction(
  "dash",
  {
    label: "Tactical Dash",
    defaultKey: "KeyQ",
    cooldown: 3.0,
    claim: true, // Take Q when unused by other controls
  },
  (who) => {
    if (!who.alive) return;
    const vx = Math.cos(who.aim) * 16;
    const vy = Math.sin(who.aim) * 16;
    who.applyImpulse(vx, vy);
    effects.emit("blink", { x: who.x, y: who.y, color: "#33ddff" });
  },
);
```
