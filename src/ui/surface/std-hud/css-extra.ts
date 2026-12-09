/**
 * Scrim Standard Tactical HUD — Scripted Extras CSS (Objective Chips, Economy Cash Badge,
 * Armory Buy Menu Modal, Killfeed & Scoreboard styling) appended over Scrim's live HUD CSS.
 */
export const STD_HUD_EXTRA_CSS = `
[hidden] { display: none !important; }

/* ---- Top-Center Unified Stack (Mode Bar + Objectives + Status Chips) ---- */
.hud-top-center {
  position: absolute;
  top: var(--gutter);
  left: 50%;
  translate: -50% 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.4rem;
  pointer-events: none;
}
.hud-top-center > .mode-bar,
.hud-top-center > .hud-status {
  position: static;
  top: auto;
  left: auto;
  translate: none;
}
.mode-tile-side {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 0.24rem;
}
.mode-clock ~ .mode-tile .mode-tile-side {
  align-items: flex-end;
}

/* ---- Objective Chips (cleanly tucked under native .mode-scores) ---- */
.obj-chips {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  margin-top: 2px;
}
.obj-chips:empty { display: none; }
.obj-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 9px;
  border-radius: 2px;
  background: rgba(12, 9, 6, 0.78);
  border: 1px solid rgba(243, 230, 211, 0.14);
  font-size: 0.62rem;
  font-weight: 500;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--text-soft, rgba(243, 230, 211, 0.74));
  text-shadow: var(--legible);
}
.obj-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--obj-col, var(--amber, #ffb35c));
  box-shadow: 0 0 6px var(--obj-col, var(--amber, #ffb35c));
}
.obj-state {
  color: var(--muted, #a8927a);
}
.feed-src { font-size: 0.68rem; color: var(--muted, #a8927a); letter-spacing: 0.08em; text-transform: uppercase; }

/* ---- Scoreboard Modal (Tab) ---- */
.scoreboard-box {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: min(620px, 88vw);
  max-height: 72vh;
  background: rgba(14, 10, 6, 0.92);
  border: 1px solid var(--line, rgba(255, 196, 120, 0.22));
  border-top: 2px solid var(--amber, #ffb35c);
  border-radius: 3px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65);
  overflow: hidden;
}
.sb-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  padding: 0.75rem 1.1rem;
  border-bottom: 1px solid var(--line-soft, rgba(255, 214, 160, 0.12));
}
.sb-title { font-family: var(--font-display); font-size: 0.9rem; letter-spacing: 0.2em; text-transform: uppercase; color: var(--amber, #ffb35c); }
.sb-map { font-size: 0.72rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--muted, #a8927a); }
.sb-body { padding: 0.75rem 1.1rem 1rem; overflow-y: auto; display: flex; flex-direction: column; gap: 0.85rem; }
.sb-table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
.sb-table th { text-align: left; font-size: 0.66rem; letter-spacing: 0.14em; text-transform: uppercase; padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--line-soft); }
.sb-table th.num, .sb-table td.num { text-align: right; font-variant-numeric: tabular-nums; width: 3.2rem; }
.sb-table td { padding: 0.35rem 0.5rem; border-bottom: 1px solid rgba(255, 214, 160, 0.06); }
.sb-table tr.is-me { background: rgba(255, 179, 92, 0.14); font-weight: 500; }
.sb-table tr.is-dead { opacity: 0.45; }

/* ---- Vehicle Hull Box ---- */
.hull-box {
  margin-bottom: 0.5rem;
  padding: 0.4rem 0.6rem;
  background: rgba(16, 11, 6, 0.72);
  border: 1px solid var(--line-soft);
  border-radius: 3px;
}
.hull-head { display: flex; justify-content: space-between; font-size: 0.7rem; letter-spacing: 0.12em; text-transform: uppercase; margin-bottom: 0.25rem; }
.hull-bar-row { display: flex; align-items: center; gap: 0.5rem; font-size: 0.65rem; }
.hull-bar-row .bar { flex: 1; margin: 0; }
.status-row { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.35rem; }
.status-badge { padding: 0.12rem 0.45rem; border-radius: 2px; background: rgba(14, 9, 4, 0.78); border: 1px solid var(--st-color, var(--amber)); color: var(--st-color, var(--amber)); font-size: 0.64rem; letter-spacing: 0.1em; text-transform: uppercase; }

/* ---- Economy Cash Badge & Surface Buy Menu (std_shop) ---- */
.money-row {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  margin-bottom: 0.25rem;
}
.money-val {
  font-size: 1.05rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: #6ee090;
  text-shadow: var(--legible);
}
.money-hint {
  font-size: 0.68rem;
  color: var(--text-soft);
  text-transform: uppercase;
  letter-spacing: 0.1em;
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
  background: rgba(14, 10, 6, 0.94);
  border: 1px solid var(--line, rgba(255, 196, 120, 0.22));
  border-top: 2px solid var(--amber, #ffb35c);
  border-radius: 3px;
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.72);
  pointer-events: auto;
  overflow: hidden;
}
.shop-head {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem 1rem;
  border-bottom: 1px solid var(--line-soft);
  background: rgba(255, 179, 92, 0.06);
}
.shop-title {
  font-family: var(--font-display);
  font-size: 0.85rem;
  font-weight: 600;
  letter-spacing: 0.18em;
  color: var(--amber, #ffb35c);
}
.shop-money {
  margin-left: auto;
  font-size: 1.05rem;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  color: #6ee090;
}
.shop-close {
  padding: 0.25rem 0.6rem;
  background: rgba(243, 230, 211, 0.08);
  border: 1px solid var(--line);
  border-radius: 2px;
  color: var(--text-soft);
  font-size: 0.68rem;
  font-weight: 500;
  cursor: pointer;
}
.shop-close:hover { background: rgba(243, 230, 211, 0.16); }
.shop-body {
  padding: 0.75rem 1rem 1rem;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.shop-cat-title {
  font-size: 0.64rem;
  font-weight: 500;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--muted, #a8927a);
  margin-bottom: 0.35rem;
}
.shop-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 0.4rem;
}
.shop-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.5rem;
  padding: 0.5rem 0.65rem;
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid rgba(243, 230, 211, 0.12);
  border-radius: 2px;
  color: var(--text, #f3e6d3);
  font-size: 0.78rem;
  font-weight: 400;
  cursor: pointer;
  text-align: left;
}
.shop-item:hover:not(:disabled) {
  border-color: var(--amber, #ffb35c);
  background: rgba(255, 179, 92, 0.14);
}
.shop-item:disabled { opacity: 0.42; cursor: not-allowed; }
.shop-price { font-size: 0.72rem; font-variant-numeric: tabular-nums; color: #6ee090; }
.shop-item.is-owned .shop-price { color: var(--amber, #ffb35c); }
`;
