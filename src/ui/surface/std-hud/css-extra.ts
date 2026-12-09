/**
 * Scrim Standard Tactical HUD — Objective Chips & Buy Menu Styles (split from css.ts to stay modular).
 */
export const STD_HUD_EXTRA_CSS = `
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

/* ---- Economy Cash Badge & Surface Buy Menu (std_shop) ---- */
.money-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.money-val {
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: 700;
  color: #6ee090;
  text-shadow: var(--legible);
}
.money-hint {
  font-size: 11px;
  color: var(--bone-dim);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.shop-box {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(640px, 88vw);
  max-height: 74vh;
  display: flex;
  flex-direction: column;
  background: rgba(13, 11, 9, 0.94);
  border: 1px solid var(--rule);
  border-top: 2px solid var(--amber);
  border-radius: 3px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
  pointer-events: auto;
  overflow: hidden;
}
.shop-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--rule);
  background: rgba(243, 182, 58, 0.06);
}
.shop-title {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: 0.14em;
  color: var(--amber);
}
.shop-money {
  margin-left: auto;
  font-family: var(--font-mono);
  font-size: 16px;
  font-weight: 700;
  color: #6ee090;
}
.shop-close {
  padding: 4px 10px;
  background: rgba(238, 228, 210, 0.08);
  border: 1px solid var(--rule);
  border-radius: 2px;
  color: var(--bone-soft);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.shop-close:hover { background: rgba(238, 228, 210, 0.16); }
.shop-body {
  padding: 12px 16px 16px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.shop-cat-title {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--bone-dim);
  margin-bottom: 6px;
}
.shop-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 6px;
}
.shop-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(238, 228, 210, 0.12);
  border-radius: 2px;
  color: var(--bone);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  text-align: left;
}
.shop-item:hover:not(:disabled) {
  border-color: var(--amber);
  background: rgba(243, 182, 58, 0.14);
}
.shop-item:disabled {
  opacity: 0.42;
  cursor: not-allowed;
}
.shop-price {
  font-family: var(--font-mono);
  font-size: 11px;
  color: #6ee090;
}
.shop-item.is-owned .shop-price { color: var(--amber); }

/* Overlay-only mode: Scrim's real Standard HUD renders vitals/arms/radar/mode-bar at full quality;
 * Surface only renders scripted objective chips, $money badge, and the interactive Buy Menu modal. */
.std-hud.is-overlay-only::before,
.is-overlay-only #sec-radar,
.is-overlay-only #sec-killfeed,
.is-overlay-only #sec-arms,
.is-overlay-only #sec-channel,
.is-overlay-only #sec-hint,
.is-overlay-only #sec-respawn,
.is-overlay-only #sec-banner,
.is-overlay-only #sec-scoreboard,
.is-overlay-only #sec-keys,
.is-overlay-only #match-bar,
.is-overlay-only #status-chips,
.is-overlay-only .hull-box,
.is-overlay-only .status-row,
.is-overlay-only .vitals-row,
.is-overlay-only .bar--hp,
.is-overlay-only .bar--armour {
  display: none !important;
}
.is-overlay-only .match-wrap {
  top: 104px;
}
.is-overlay-only .vitals-box {
  bottom: calc(var(--gutter) + 78px);
}
`;
