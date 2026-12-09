# Scrim Surface UI & Standard HUD

**Scrim Surface** lets any game render a 100% custom HTML/CSS/JS HUD inside a strictly sandboxed `<iframe sandbox="allow-scripts">` — with zero access to the host DOM or external network, automatic input hit-testing, and a frozen `window.ScrimUI` runtime bridged over a `MessagePort`.

Even Scrim's **Default Tactical HUD** (`std/hud`) is built 100% on Scrim Surface using the exact same `window.ScrimUI` API.

## Choosing Your HUD Mode

Configure HUD behavior either in `scrim.json` or dynamically from your server script with `match.setHud(mode, opts?)`:

| Mode | Behavior |
| --- | --- |
| `"default"` | Uses Scrim's 100% Surface Standard Tactical HUD (vitals, ammo, weapon slots, fog-safe radar, matchbar, killfeed, scoreboard, channel bar, respawn overlay). |
| `"replace"` | Mounts your package's `ui/index.html` and hides the default HUD so you own 100% of the screen. |
| `"overlay"` | Keeps the standard HUD and layers your custom `ui/index.html` cleanly on top. |
| `"none"` | Hides all gameplay HUD panels (ideal for cinematic intros or minimalist modes). |

### Hiding Individual Standard HUD Sections or the Crosshair

```ts
import { match } from "scrim";

// Keep the standard HUD, hide the matchbar & radar, and hide the native crosshair:
match.setHud("default", {
  hide: ["matchbar", "radar"],
  crosshair: false,
});
```

Available hideable section names in `std/hud`: `"matchbar"`, `"vitals"`, `"arms"`, `"radar"`, `"killfeed"`, `"scoreboard"`, `"keys"`, `"hint"`, `"channel"`, `"respawn"`, `"banner"`.

::: info Host Chrome Is Always Protected
Pause (`Esc`), Settings, Console, Chat, Rejoin, and the emergency `Shift+F8` Surface toggle remain native Host Chrome so a buggy or malicious custom UI can never trap a player.
:::

## Server → Client: SyncTables & Events

Use `tables` for replicated key-value state (automatically synced to late joiners and scoped by visibility) and `ui` for one-shot events:

```ts
// scripts/game.ts (Server)
import { tables, ui } from "scrim";

// Public table (every player receives updates):
tables.set("arena", "wave", 3);
tables.set("arena", "bossHp", { cur: 840, max: 1000 });

// Owner-private table (ONLY sent to this player):
tables.setFor(p, "hero", "mana", 75);
tables.setFor(p, "hero", "cooldowns", { dash: 1.4, ult: 0 });

// Team-scoped table (ONLY sent to teammates):
tables.setTeam(0, "intel", "targetSite", "A");

// One-shot UI event:
ui.send(p, "toast", { text: "DOUBLE KILL!", color: "#f4b247" });
ui.broadcast("waveBanner", { wave: 3 });

// Receive authenticated button clicks / choices from client UI:
ui.on("buyPerk", (who, payload) => {
  if (!payload || typeof payload !== "object") return;
  const perk = (payload as { id?: unknown }).id;
  if (perk === "speed" && who.money >= 500) {
    who.money -= 500;
    who.tune({ speed: 1.25 });
    ui.send(who, "perkBought", { id: "speed" });
  }
});
```

## Client UI (`ui/index.html` + `ui/hud.js`)

Declare `"ui": { "entry": "ui/index.html", "hud": "replace" }` in `scrim.json`. Every file inside `ui/` is automatically bundled into `.scrimpack` and served safely inside the sandbox.

```html
<!-- ui/index.html -->
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <link rel="stylesheet" href="hud.css" />
  </head>
  <body>
    <div id="hud">
      <div class="vitals">
        <span id="hp">100</span> HP · <span id="mana">0</span> MP
      </div>
      <!-- Any element with data-interactive automatically unlocks the cursor on hover! -->
      <button id="btn-perk" data-interactive>Buy Speed ($500)</button>
    </div>
    <script src="hud.js"></script>
  </body>
</html>
```

```js
// ui/hud.js
const hpEl = document.getElementById("hp");
const manaEl = document.getElementById("mana");
const perkBtn = document.getElementById("btn-perk");

// 1. Subscribe to replicated SyncTables:
window.ScrimUI.tables.subscribe("hero", (_table, data) => {
  manaEl.textContent = String(data.mana ?? 0);
});

// 2. React to per-frame fog-safe HUD snapshots:
window.ScrimUI.onFrame((hud, self, match, roster) => {
  if (!hud) return;
  hpEl.textContent = String(Math.ceil(hud.hp));
});

// 3. Receive server push events:
window.ScrimUI.on("perkBought", (data) => {
  perkBtn.textContent = `Owned: ${data.id}`;
});

// 4. Send authenticated events back to the server script:
perkBtn.addEventListener("click", () => {
  window.ScrimUI.send("buyPerk", { id: "speed" });
});
```

## World-Space Markers (`worldToScreen`)

Pin floating 2D labels, health bars, or objective diamonds directly onto 3D world positions:

```js
window.ScrimUI.onFrame(() => {
  const pos = window.ScrimUI.worldToScreen(24.5, 16.0, 1.8);
  markerEl.hidden = !pos.visible;
  if (pos.visible) {
    markerEl.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  }
});
```

## Pointer & Keyboard Capture

- **Click-through by default**: Non-interactive HUD overlays never block shooting or aiming.
- **Selective clickable widgets**: Add `data-interactive` to any HTML element (or call `ScrimUI.setHitRegions(rects)`). Scrim automatically tracks its bounding box and releases pointer lock when hovering over it.
- **Full modal menus**: Call `ScrimUI.setInteractive(true)` when opening a shop or class picker, and `ScrimUI.setInteractive(false)` when closing. Pressing `Escape` always closes capture safely.

See the full [`window.ScrimUI` API Reference](/reference/surface-api) for `hud()`, `radarMap()`, `keys()`, `roster()`, and `assetUrl()`.
