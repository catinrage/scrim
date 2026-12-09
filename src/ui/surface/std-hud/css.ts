/**
 * Scrim Standard Tactical HUD — Styles (`ui/hud.css`).
 *
 * Matches Scrim's tactical visual identity: warm sand-safe bottom shade, amber gold accents,
 * bone typography, tabular numerals, dark obsidian plates with crisp hairline borders.
 */
export const STD_HUD_CSS = `:root {
  --amber: #f3b63a;
  --amber-soft: rgba(243, 182, 58, 0.45);
  --amber-glow: rgba(243, 182, 58, 0.38);
  --bone: #eee4d2;
  --bone-soft: rgba(238, 228, 210, 0.72);
  --bone-dim: rgba(238, 228, 210, 0.44);
  --danger: #ff6b6b;
  --danger-glow: rgba(255, 86, 86, 0.45);
  --mend: #6ee09c;
  --plate: rgba(14, 11, 8, 0.78);
  --plate-strong: rgba(12, 9, 6, 0.90);
  --rule: rgba(238, 228, 210, 0.16);
  --legible: 0 1px 3px rgba(8, 5, 2, 0.92), 0 0 10px rgba(8, 5, 2, 0.55);
  --gutter: clamp(16px, 2.2vw, 32px);
  --font-ui: "Segoe UI", system-ui, -apple-system, sans-serif;
  --font-mono: ui-monospace, "Cascadia Mono", "Consolas", monospace;
}

* { box-sizing: border-box; }
[hidden] { display: none !important; }

.std-hud {
  position: fixed;
  inset: 0;
  color: var(--bone);
  font-family: var(--font-ui);
  pointer-events: none;
  overflow: hidden;
}

/* Warm vignette under bottom corners so numbers stay legible over bright desert sand. */
.std-hud::before {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(24rem 11rem at 0% 100%, rgba(14, 8, 3, 0.54), rgba(14, 8, 3, 0) 80%),
    radial-gradient(26rem 13rem at 100% 100%, rgba(14, 8, 3, 0.58), rgba(14, 8, 3, 0) 80%);
  pointer-events: none;
}

.std-hud.is-dead .vitals-box { opacity: 0.35; }
.std-hud.is-dead .arms-box,
.std-hud.is-dead .action-hint { opacity: 0; }
.std-hud.is-spectating .vitals-box,
.std-hud.is-spectating .arms-box,
.std-hud.is-spectating .action-hint,
.std-hud.is-spectating .keys-bar { visibility: hidden; }

kbd {
  display: inline-block;
  min-width: 1.3em;
  padding: 1px 5px;
  border: 1px solid rgba(238, 228, 210, 0.32);
  border-radius: 3px;
  background: rgba(16, 12, 8, 0.78);
  color: var(--bone);
  font-family: var(--font-mono);
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
  text-transform: uppercase;
  box-shadow: 0 1px 0 rgba(0, 0, 0, 0.6);
}

/* ---- Radar (top-left) ---- */
.radar-box {
  position: absolute;
  top: var(--gutter);
  left: var(--gutter);
  width: 176px;
  height: 176px;
  border: 1px solid rgba(243, 182, 58, 0.35);
  border-radius: 3px;
  background: rgba(10, 10, 9, 0.84);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.52);
  overflow: hidden;
}
#radar-canvas {
  width: 100%;
  height: 100%;
  display: block;
}
.radar-north {
  position: absolute;
  top: 4px;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  color: var(--amber);
  text-shadow: var(--legible);
}
.radar-zoom {
  position: absolute;
  right: 6px;
  bottom: 4px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.08em;
  color: var(--bone-dim);
  text-transform: uppercase;
}
.radar-glare {
  position: absolute;
  inset: 0;
  background: #fff;
  opacity: 0;
  pointer-events: none;
}

/* ---- Match Bar (top-center) ---- */
.match-wrap {
  position: absolute;
  top: var(--gutter);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.match-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 7px 14px;
  border: 1px solid var(--rule);
  border-top: 2px solid var(--amber);
  border-radius: 2px;
  background: var(--plate);
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.45);
}
.match-meta {
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.match-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--amber);
}
.match-goal {
  font-size: 10px;
  letter-spacing: 0.06em;
  color: var(--bone-dim);
}
.match-scores {
  display: flex;
  align-items: center;
  gap: 8px;
}
.score-pill {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.05);
  border-left: 3px solid var(--team, var(--bone));
}
.score-pill.is-mine {
  background: rgba(243, 182, 58, 0.12);
}
.score-pill.is-lead .score-num {
  color: var(--amber);
}
.score-name {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--bone-soft);
}
.score-num {
  font-family: var(--font-mono);
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--bone);
}
.match-clock {
  padding-left: 10px;
  border-left: 1px solid var(--rule);
  font-family: var(--font-mono);
  font-size: 17px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--bone);
}
.match-clock.is-urgent { color: var(--danger); }
.rule-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 5px;
}
.rule-chip {
  padding: 2px 7px;
  border: 1px solid var(--rule);
  border-radius: 2px;
  background: rgba(14, 10, 6, 0.72);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--bone-soft);
}

/* ---- Killfeed (top-right) ---- */
.killfeed {
  position: absolute;
  top: var(--gutter);
  right: var(--gutter);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  max-width: 340px;
}
.feed-row {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 9px;
  border-radius: 2px;
  background: rgba(12, 9, 6, 0.76);
  border-right: 2px solid rgba(238, 228, 210, 0.2);
  font-size: 12px;
  text-shadow: var(--legible);
}
.feed-row.is-local {
  border-right-color: var(--amber);
  background: rgba(24, 18, 10, 0.88);
}
.feed-who { font-weight: 600; }
.feed-src {
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--bone-dim);
}
.feed-said { color: var(--amber); font-size: 12px; }

/* ---- Center: Channel, Hint, Respawn, Banner ---- */
.channel-box {
  position: absolute;
  left: 50%;
  bottom: 24%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.channel-ring-wrap { width: 54px; height: 54px; }
.channel-svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.dial-track { fill: rgba(12, 9, 6, 0.65); stroke: rgba(238, 228, 210, 0.16); stroke-width: 5; }
.dial-fill { fill: none; stroke: var(--amber); stroke-width: 5; stroke-linecap: round; }
.channel-label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--bone);
  text-shadow: var(--legible);
}

.action-hint {
  position: absolute;
  left: 50%;
  bottom: 14%;
  transform: translateX(-50%);
  padding: 5px 12px;
  border-radius: 2px;
  background: rgba(14, 10, 6, 0.72);
  border: 1px solid var(--rule);
  font-size: 13px;
  letter-spacing: 0.02em;
  color: var(--bone);
  text-shadow: var(--legible);
  white-space: nowrap;
}

.respawn-box {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 28px;
  border: 1px solid var(--rule);
  border-top: 2px solid var(--danger);
  border-radius: 3px;
  background: var(--plate-strong);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.65);
}
.respawn-eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: var(--danger);
}
.respawn-killer {
  font-size: 13px;
  color: var(--bone-soft);
}
.respawn-dial {
  position: relative;
  width: 72px;
  height: 72px;
}
.respawn-dial svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.respawn-count {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--font-mono);
  font-size: 18px;
  font-weight: 700;
}
.respawn-skip {
  font-size: 12px;
  color: var(--bone-dim);
  opacity: 0.4;
}
.respawn-skip.is-ready { opacity: 1; color: var(--amber); }

.banner-box {
  position: absolute;
  left: 50%;
  top: 22%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 34px;
  border: 1px solid rgba(243, 182, 58, 0.45);
  border-top: 3px solid var(--banner-color, var(--amber));
  border-radius: 3px;
  background: var(--plate-strong);
  box-shadow: 0 18px 46px rgba(0, 0, 0, 0.72);
  text-align: center;
}
.banner-eyebrow {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--amber);
}
.banner-title {
  font-size: 28px;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--bone);
}
.banner-detail {
  font-size: 13px;
  color: var(--bone-soft);
}
.banner-next {
  margin-top: 6px;
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--amber);
}

/* ---- Scoreboard (Tab) ---- */
.scoreboard-box {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(640px, 88vw);
  max-height: 74vh;
  overflow: hidden;
  border: 1px solid rgba(243, 182, 58, 0.35);
  border-top: 2px solid var(--amber);
  border-radius: 3px;
  background: rgba(11, 9, 6, 0.92);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.75);
}
.sb-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 12px 18px;
  border-bottom: 1px solid var(--rule);
}
.sb-title {
  font-size: 14px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--amber);
}
.sb-map {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--bone-dim);
  text-transform: uppercase;
}
.sb-body { padding: 10px 16px 14px; display: flex; flex-direction: column; gap: 12px; }
.sb-group-head {
  display: flex;
  justify-content: space-between;
  padding: 4px 8px;
  border-left: 3px solid var(--team, var(--amber));
  background: rgba(255, 255, 255, 0.04);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.sb-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.sb-table th {
  padding: 4px 8px;
  text-align: left;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--bone-dim);
  border-bottom: 1px solid var(--rule);
}
.sb-table th.num, .sb-table td.num {
  text-align: right;
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  width: 52px;
}
.sb-table td {
  padding: 5px 8px;
  border-bottom: 1px solid rgba(238, 228, 210, 0.06);
}
.sb-table tr.is-me { background: rgba(243, 182, 58, 0.12); font-weight: 700; }
.sb-table tr.is-dead { opacity: 0.45; }

/* ---- Vitals (bottom-left) ---- */
.vitals-box {
  position: absolute;
  left: var(--gutter);
  bottom: calc(var(--gutter) + 22px);
  width: min(260px, 38vw);
  text-shadow: var(--legible);
  transition: opacity 0.2s ease;
}
.hull-box {
  margin-bottom: 10px;
  padding: 7px 10px;
  border: 1px solid var(--rule);
  border-left: 3px solid var(--amber);
  background: var(--plate);
  border-radius: 2px;
}
.hull-head { display: flex; justify-content: space-between; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 5px; }
.hull-name { font-weight: 700; color: var(--bone); }
.hull-seat { color: var(--bone-dim); }
.hull-bar-row { display: flex; align-items: center; gap: 8px; }
.hull-label { font-family: var(--font-mono); font-size: 10px; color: var(--bone-dim); }
.hull-pct { font-family: var(--font-mono); font-size: 11px; font-weight: 700; width: 36px; text-align: right; }

.status-row {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 8px;
}
.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 2px;
  background: rgba(14, 10, 6, 0.82);
  border: 1px solid var(--st-color, var(--amber));
  font-size: 11px;
  font-weight: 600;
  color: var(--st-color, var(--bone));
}
.vitals-row {
  display: flex;
  align-items: baseline;
  gap: 22px;
}
.vital {
  display: inline-flex;
  align-items: baseline;
  gap: 7px;
}
.vital-icon {
  width: 17px;
  height: 17px;
  align-self: center;
  fill: var(--amber);
  filter: drop-shadow(0 0 6px var(--amber-glow));
}
.vital-val {
  font-family: var(--font-mono);
  font-size: 36px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.vital--armour .vital-icon { width: 15px; height: 15px; fill: var(--bone); filter: none; }
.vital--armour .vital-val { font-size: 24px; color: var(--bone-soft); }
.vital--armour.is-empty { opacity: 0.35; }
.vital--hp.is-low .vital-icon { fill: var(--danger); }
.vital--hp.is-low .vital-val { color: var(--danger); text-shadow: 0 0 14px var(--danger-glow), var(--legible); }
.vital--hp.is-mending .vital-icon { fill: var(--mend); }

.stance {
  display: inline-flex;
  align-items: flex-end;
  gap: 5px;
  opacity: 0.62;
}
.stance.is-down { opacity: 1; }
.stance-icon { width: 16px; height: 22px; fill: var(--bone-soft); }
.stance .stance-down { display: none; }
.stance.is-down .stance-up { display: none; }
.stance.is-down .stance-down { display: block; fill: var(--amber); }

.bar {
  position: relative;
  height: 4px;
  margin-top: 6px;
  background: rgba(238, 228, 210, 0.16);
  border-radius: 1px;
  overflow: hidden;
  flex: 1;
}
.bar > i {
  display: block;
  height: 100%;
  width: 0%;
  background: var(--amber);
  transition: width 80ms linear;
}
.bar--hp.is-low > i { background: var(--danger); }
.bar--hp.is-mending > i { background: var(--mend); }
.bar--armour { height: 3px; margin-top: 4px; }
.bar--armour > i { background: var(--bone-soft); }
.bar--hull { margin-top: 0; height: 5px; }
.bar--hull.is-burning > i { background: var(--danger); }
.bar--reload > i { background: var(--amber); }
.bar--heat > i { background: #ff9447; }
.bar--heat.is-hot > i { background: var(--danger); }

/* ---- Arms (bottom-right) ---- */
.arms-box {
  position: absolute;
  right: var(--gutter);
  bottom: calc(var(--gutter) + 22px);
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  text-shadow: var(--legible);
  transition: opacity 0.2s ease;
}
.worn-row {
  display: flex;
  gap: 6px;
  margin-bottom: 6px;
}
.worn-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 2px;
  border: 1px solid var(--rule);
  background: rgba(14, 10, 6, 0.72);
  font-size: 11px;
  color: var(--bone-dim);
}
.worn-chip.is-on {
  border-color: var(--amber);
  color: var(--amber);
  background: rgba(243, 182, 58, 0.12);
}
.ammo-row {
  display: flex;
  align-items: baseline;
  gap: 10px;
}
.ammo-mag {
  font-family: var(--font-mono);
  font-size: 38px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.ammo-row[data-state="low"] .ammo-mag { color: var(--amber); }
.ammo-row[data-state="empty"] .ammo-mag,
.ammo-row[data-state="dry"] .ammo-mag { color: var(--danger); }
.ammo-rule {
  width: 1px;
  height: 22px;
  background: rgba(238, 228, 210, 0.28);
  align-self: center;
}
.ammo-row.is-none .ammo-rule { display: none; }
.ammo-reserve {
  font-family: var(--font-mono);
  font-size: 18px;
  color: var(--bone-dim);
  font-variant-numeric: tabular-nums;
}
.weapon-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 3px;
}
.weapon-name {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--bone-soft);
}
.weapon-mode {
  padding: 1px 6px;
  border: 1px solid var(--amber-soft);
  border-radius: 2px;
  font-family: var(--font-mono);
  font-size: 10px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--amber);
}
.arms-box .bar { width: 196px; }
.slots-row {
  display: flex;
  gap: 5px;
  margin-top: 10px;
}
.slot-tile {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border: 1px solid rgba(238, 228, 210, 0.14);
  border-radius: 2px;
  background: rgba(12, 9, 6, 0.66);
  font-size: 11px;
  color: var(--bone-dim);
  opacity: 0.45;
}
.slot-tile.is-owned { opacity: 0.85; color: var(--bone-soft); }
.slot-tile.is-selected {
  opacity: 1;
  border-color: var(--amber);
  background: rgba(243, 182, 58, 0.16);
  color: var(--bone);
}
.slot-name { max-width: 112px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }

/* ---- Key Reminder (bottom-center) ---- */
.keys-bar {
  position: absolute;
  left: 50%;
  bottom: 10px;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--bone-dim);
  text-shadow: var(--legible);
  transition: opacity 0.6s ease;
  white-space: nowrap;
}
.keys-bar.is-faded { opacity: 0; }
.key-hint { display: inline-flex; align-items: center; gap: 4px; }

/* ---- Generic Scriptable Objective Chips (under match bar) ---- */
.obj-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
}
.obj-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 2px;
  background: rgba(12, 9, 6, 0.78);
  border: 1px solid rgba(238, 228, 210, 0.14);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--bone-soft);
  text-shadow: var(--legible);
}
.obj-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--obj-col, var(--amber));
  box-shadow: 0 0 6px var(--obj-col, var(--amber));
}
.obj-state {
  color: var(--bone-dim);
  font-weight: 600;
}
`;
