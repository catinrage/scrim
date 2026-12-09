/**
 * Scrim Standard Tactical HUD — HTML (`ui/index.html`).
 *
 * Uses Scrim's exact native HUD classes & structure inside a 100% sandboxed Scrim Surface
 * document (`window.ScrimUI` only, zero privileged DOM access).
 */
export const STD_HUD_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Scrim Standard HUD</title>
  <link rel="stylesheet" href="hud.css">
</head>
<body>
  <div id="std-hud" class="hud" hidden>
    <!-- Top-Left: Circular Compass Bezel Tactical Radar -->
    <div id="sec-radar" class="radar" data-hud-section="radar" hidden aria-hidden="true">
      <canvas id="radar-canvas" class="radar-canvas"></canvas>
      <span class="radar-sweep"></span>
      <span class="radar-north">N</span>
      <span id="radar-zoom" class="radar-zoom"></span>
    </div>

    <!-- Top-Center: Native Mode Bar + Objective Chips + Status Band (zero overlap) -->
    <div class="hud-top-center">
      <header id="sec-matchbar" class="mode-bar" data-hud-section="matchbar" hidden>
        <p class="mode-caption">
          <span id="match-title"></span>
          <span id="match-goal" class="mode-goal"></span>
        </p>
        <div id="match-scores" class="mode-scores"></div>
        <div id="objective-chips" class="obj-chips"></div>
      </header>
      <p id="status-chips" class="hud-status" hidden></p>
    </div>

    <!-- Top-Right: Killfeed -->
    <ul id="sec-killfeed" class="killfeed" data-hud-section="killfeed"></ul>

    <!-- Center: Channel Dial, Action Hint, Respawn Dial, Match Banner -->
    <div id="sec-channel" class="channel" data-hud-section="channel" data-phase="" hidden>
      <div class="channel-dial">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle class="channel-track" cx="32" cy="32" r="27"></circle>
          <circle id="channel-ring" class="channel-fill" cx="32" cy="32" r="27" stroke-dasharray="169.65" stroke-dashoffset="169.65"></circle>
        </svg>
      </div>
      <p id="channel-label" class="channel-label"></p>
    </div>

    <p id="sec-hint" class="hud-hint" data-hud-section="hint"></p>

    <section id="sec-respawn" class="respawn" data-hud-section="respawn" hidden>
      <p class="eyebrow respawn-eyebrow">Down</p>
      <p id="respawn-killer" class="respawn-by"></p>
      <div class="respawn-dial">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle class="dial-track" cx="50" cy="50" r="46"></circle>
          <circle id="respawn-ring" class="dial-fill" cx="50" cy="50" r="46" stroke-dasharray="289.03" stroke-dashoffset="289.03"></circle>
        </svg>
        <span id="respawn-count" class="respawn-count">0.0</span>
      </div>
      <p id="respawn-skip" class="respawn-skip"><kbd class="kbd-wide">Space</kbd> respawn now</p>
    </section>

    <section id="sec-banner" class="mode-banner" data-hud-section="banner" hidden>
      <div class="mode-banner-body">
        <p id="banner-eyebrow" class="eyebrow mode-eyebrow"></p>
        <h2 id="banner-title" class="mode-title"></h2>
        <p id="banner-detail" class="mode-detail"></p>
        <p id="banner-next" class="mode-next" hidden></p>
      </div>
    </section>

    <!-- Center Modal: Scoreboard (Tab) -->
    <section id="sec-scoreboard" class="scoreboard-box" data-hud-section="scoreboard" hidden>
      <div class="sb-header">
        <span id="sb-title" class="sb-title"></span>
        <span id="sb-map" class="sb-map"></span>
      </div>
      <div id="sb-body" class="sb-body"></div>
    </section>

    <!-- Center Modal: Reusable Scrim Surface Buy Menu (std_shop) -->
    <section id="sec-shop" class="shop-box" data-hud-section="shop" hidden>
      <div class="shop-head">
        <span class="shop-title">ARMORY</span>
        <span id="shop-money" class="shop-money">$0</span>
        <button id="shop-close" class="shop-close" type="button" data-interactive>ESC</button>
      </div>
      <div id="shop-body" class="shop-body"></div>
    </section>

    <!-- Bottom-Left: Economy Badge, Vehicle Hull, Statuses, Vitals -->
    <section id="sec-vitals" class="hud-vitals" data-hud-section="vitals">
      <div id="hull-box" class="hull-box" hidden>
        <div class="hull-head">
          <span id="hull-name" class="hull-name"></span>
          <span id="hull-seat" class="hull-seat"></span>
        </div>
        <div class="hull-bar-row">
          <span class="hull-label">HULL</span>
          <div class="bar bar--hull"><i id="hull-fill"></i></div>
          <span id="hull-pct" class="hull-pct">100%</span>
        </div>
      </div>
      <div id="status-row" class="status-row"></div>
      <div id="money-row" class="money-row" hidden>
        <span id="money-val" class="money-val">$0</span>
        <span id="money-hint" class="money-hint"><kbd>B</kbd> buy</span>
      </div>
      <div class="vitals-row">
        <span id="hp-wrap" class="vital vital--hp">
          <svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 2.5h5.6v6.7h6.7v5.6h-6.7v6.7H9.2v-6.7H2.5V9.2h6.7z"/></svg>
          <span id="hp-val" class="vital-value">100</span>
        </span>
        <span id="armour-wrap" class="vital vital--armour">
          <svg class="vital-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.5L22.5 12L12 22.5L1.5 12ZM12 4.6L4.6 12L12 19.4L19.4 12Z"/><path d="M12 8L16 12L12 16L8 12Z"/></svg>
          <span id="armour-val" class="vital-value">0</span>
        </span>
        <span id="stance-wrap" class="stance" title="Stance">
          <svg class="stance-icon" viewBox="0 0 20 28" aria-hidden="true">
            <g class="stance-up"><circle cx="10" cy="4" r="2.6"/><path d="M7.3 7.6h5.4l0.6 8.2h-6.6z"/><path d="M7.4 15.6h2.4l-0.3 10.9h-2.4zM10.2 15.6h2.4l0.6 10.9h-2.4z"/></g>
            <g class="stance-down"><circle cx="11.4" cy="11" r="2.6"/><path d="M7.1 14.6l5.4-0.6l1.3 6.3l-6.3 0.6z"/><path d="M7.6 20.4l6.6-0.5l2.3 0.9l-0.3 5.7h-2.3l0.1-4l-6.3 0.3z"/><path d="M7.1 20.6h2.4l-0.7 5.9h-2.3z"/></g>
          </svg>
          <kbd id="stance-key">C</kbd>
        </span>
      </div>
      <span class="bar bar--hp"><i id="hp-bar"></i></span>
      <span class="bar bar--armour"><i id="armour-bar"></i></span>
    </section>

    <!-- Bottom-Right: Worn Kit, Ammo, Weapon Silhouette, Reload/Heat, Sliding Tile Bar -->
    <section id="sec-arms" class="hud-arms" data-hud-section="arms">
      <div id="worn-row" class="hud-worn"></div>
      <div id="ammo-row" class="ammo">
        <span id="ammo-mag" class="ammo-mag">—</span>
        <span class="ammo-rule" aria-hidden="true"></span>
        <span id="ammo-reserve" class="ammo-reserve"></span>
      </div>
      <div class="weapon-line">
        <span id="weapon-glyph" class="weapon-glyph"></span>
        <span id="weapon-name" class="weapon-name">—</span>
        <span id="weapon-mode" class="weapon-mode"></span>
      </div>
      <span id="reload-bar" class="bar bar--reload"><i id="reload-fill"></i></span>
      <span id="heat-bar" class="bar bar--heat"><i id="heat-fill"></i></span>
      <div id="slots-row" class="hud-slots"></div>
    </section>

    <!-- Bottom-Center: Key Reminder Strip -->
    <p id="sec-keys" class="hud-keys" data-hud-section="keys"></p>
  </div>
  <script src="hud.js"></script>
</body>
</html>
`;
