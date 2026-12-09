/**
 * Scrim Standard Tactical HUD — HTML (`ui/index.html`).
 *
 * 100% pure Scrim Surface document (zero privileged APIs, strict-CSP safe).
 * Community game authors can copy or fork this folder directly into `addons/<id>/ui/`.
 */
export const STD_HUD_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Scrim Standard HUD</title>
  <link rel="stylesheet" href="hud.css">
</head>
<body>
  <div id="std-hud" class="std-hud" hidden>
    <!-- Top-Left: Tactical Radar -->
    <section id="sec-radar" class="radar-box" data-hud-section="radar" hidden>
      <canvas id="radar-canvas" width="212" height="212"></canvas>
      <div class="radar-north">N</div>
      <div id="radar-zoom" class="radar-zoom"></div>
      <div id="radar-glare" class="radar-glare"></div>
    </section>

    <!-- Top-Center: Match Bar + Sandbox Status Chips -->
    <header id="sec-matchbar" class="match-wrap" data-hud-section="matchbar">
      <div id="match-bar" class="match-bar" hidden>
        <div id="match-meta" class="match-meta">
          <span id="match-title" class="match-title"></span>
          <span id="match-goal" class="match-goal"></span>
        </div>
        <div id="match-scores" class="match-scores"></div>
        <div id="match-clock" class="match-clock" hidden></div>
      </div>
      <div id="objective-chips" class="obj-chips"></div>
      <div id="status-chips" class="rule-chips"></div>
    </header>

    <!-- Top-Right: Killfeed -->
    <section id="sec-killfeed" class="killfeed" data-hud-section="killfeed"></section>

    <!-- Center: Channel Bar, Action Hint, Respawn Dial, Match Banner -->
    <section id="sec-channel" class="channel-box" data-hud-section="channel" hidden>
      <div class="channel-ring-wrap">
        <svg viewBox="0 0 64 64" class="channel-svg">
          <circle class="dial-track" cx="32" cy="32" r="27"></circle>
          <circle id="channel-ring" class="dial-fill" cx="32" cy="32" r="27" stroke-dasharray="169.65" stroke-dashoffset="169.65"></circle>
        </svg>
      </div>
      <div id="channel-label" class="channel-label"></div>
    </section>

    <div id="sec-hint" class="action-hint" data-hud-section="hint" hidden></div>

    <section id="sec-respawn" class="respawn-box" data-hud-section="respawn" hidden>
      <div class="respawn-eyebrow">Down</div>
      <div id="respawn-killer" class="respawn-killer"></div>
      <div class="respawn-dial">
        <svg viewBox="0 0 100 100">
          <circle class="dial-track" cx="50" cy="50" r="45"></circle>
          <circle id="respawn-ring" class="dial-fill" cx="50" cy="50" r="45" stroke-dasharray="282.74" stroke-dashoffset="282.74"></circle>
        </svg>
        <span id="respawn-count" class="respawn-count">0.0</span>
      </div>
      <div id="respawn-skip" class="respawn-skip"><kbd>Space</kbd> respawn now</div>
    </section>

    <section id="sec-banner" class="banner-box" data-hud-section="banner" hidden>
      <div id="banner-eyebrow" class="banner-eyebrow"></div>
      <div id="banner-title" class="banner-title"></div>
      <div id="banner-detail" class="banner-detail"></div>
      <div id="banner-next" class="banner-next" hidden></div>
    </section>

    <!-- Center Modal: Scoreboard (Tab) -->
    <section id="sec-scoreboard" class="scoreboard-box" data-hud-section="scoreboard" hidden>
      <div class="sb-header">
        <span id="sb-title" class="sb-title"></span>
        <span id="sb-map" class="sb-map"></span>
      </div>
      <div id="sb-body" class="sb-body"></div>
    </section>

    <!-- Center Modal: Reusable Scrim Surface Buy Menu (std:shop) -->
    <section id="sec-shop" class="shop-box" data-hud-section="shop" hidden>
      <div class="shop-head">
        <span class="shop-title">ARMORY</span>
        <span id="shop-money" class="shop-money">$0</span>
        <button id="shop-close" class="shop-close" type="button" data-interactive>ESC</button>
      </div>
      <div id="shop-body" class="shop-body"></div>
    </section>

    <!-- Bottom-Left: Vitals, Status Effects, Vehicle Hull -->
    <section id="sec-vitals" class="vitals-box" data-hud-section="vitals">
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
          <svg class="vital-icon" viewBox="0 0 24 24"><path d="M9.2 2.5h5.6v6.7h6.7v5.6h-6.7v6.7H9.2v-6.7H2.5V9.2h6.7z"/></svg>
          <span id="hp-val" class="vital-val">100</span>
        </span>
        <span id="armour-wrap" class="vital vital--armour">
          <svg class="vital-icon" viewBox="0 0 24 24"><path d="M12 1.5L22.5 12L12 22.5L1.5 12ZM12 4.6L4.6 12L12 19.4L19.4 12Z"/><path d="M12 8L16 12L12 16L8 12Z"/></svg>
          <span id="armour-val" class="vital-val">0</span>
        </span>
        <span id="stance-wrap" class="stance">
          <svg class="stance-icon" viewBox="0 0 20 28">
            <g class="stance-up"><circle cx="10" cy="4" r="2.6"/><path d="M7.3 7.6h5.4l0.6 8.2h-6.6z"/><path d="M7.4 15.6h2.4l-0.3 10.9h-2.4zM10.2 15.6h2.4l0.6 10.9h-2.4z"/></g>
            <g class="stance-down"><circle cx="11.4" cy="11" r="2.6"/><path d="M7.1 14.6l5.4-0.6l1.3 6.3l-6.3 0.6z"/><path d="M7.6 20.4l6.6-0.5l2.3 0.9l-0.3 5.7h-2.3l0.1-4l-6.3 0.3z"/><path d="M7.1 20.6h2.4l-0.7 5.9h-2.3z"/></g>
          </svg>
          <kbd id="stance-key">C</kbd>
        </span>
      </div>
      <div class="bar bar--hp"><i id="hp-bar"></i></div>
      <div class="bar bar--armour"><i id="armour-bar"></i></div>
    </section>

    <!-- Bottom-Right: Ammo, Weapon, Reload/Heat/Spin, Worn Gear, Inventory Slots -->
    <section id="sec-arms" class="arms-box" data-hud-section="arms">
      <div id="worn-row" class="worn-row"></div>
      <div id="ammo-row" class="ammo-row">
        <span id="ammo-mag" class="ammo-mag">—</span>
        <span id="ammo-rule" class="ammo-rule"></span>
        <span id="ammo-reserve" class="ammo-reserve"></span>
      </div>
      <div class="weapon-row">
        <span id="weapon-name" class="weapon-name">—</span>
        <span id="weapon-mode" class="weapon-mode" hidden></span>
      </div>
      <div id="reload-bar" class="bar bar--reload" hidden><i id="reload-fill"></i></div>
      <div id="heat-bar" class="bar bar--heat" hidden><i id="heat-fill"></i></div>
      <div id="slots-row" class="slots-row"></div>
    </section>

    <!-- Bottom-Center: Key Reminder Strip -->
    <footer id="sec-keys" class="keys-bar" data-hud-section="keys"></footer>
  </div>
  <script src="hud.js"></script>
</body>
</html>
`;
