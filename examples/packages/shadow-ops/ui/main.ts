// Shadow Ops — Sandboxed Scrim Surface Client HUD (transpiled to ui/main.js when packed).
// Runs 100% inside the sandboxed Surface iframe via window.ScrimUI.

interface ShadowStatus {
  readonly alert?: "hidden" | "suspicious" | "compromised";
  readonly alertRemaining?: number;
  readonly noiseLevel?: number;
  readonly secured?: number;
  readonly goal?: number;
  readonly carrying?: boolean;
  readonly takedowns?: number;
  readonly guardsAlive?: number;
  readonly timeLeft?: number;
  readonly reason?: string;
}

interface TakedownRow {
  readonly id?: number;
  readonly killer?: string;
  readonly victim?: string;
  readonly weapon?: string;
  readonly silent?: boolean;
}

const stealthCard = document.getElementById("stealth-card");
const stealthStateEl = document.getElementById("stealth-state");
const stealthTimerEl = document.getElementById("stealth-timer");
const noiseFillEl = document.getElementById("noise-fill");
const noisePctEl = document.getElementById("noise-pct");
const stealthReasonEl = document.getElementById("stealth-reason");
const intelEl = document.getElementById("obj-intel");
const takedownsEl = document.getElementById("obj-takedowns");
const guardsEl = document.getElementById("obj-guards");
const clockEl = document.getElementById("obj-clock");
const feedEl = document.getElementById("takedown-feed");
const calloutEl = document.getElementById("shadow-callout");
const calloutTagEl = document.getElementById("callout-tag");
const calloutSubEl = document.getElementById("callout-sub");

let calloutTimer = 0;

function formatClock(sec: number): string {
  const clamped = Math.max(0, Math.floor(sec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function showCallout(title: string, subtitle: string): void {
  if (!calloutEl || !calloutTagEl || !calloutSubEl) return;
  calloutTagEl.textContent = title;
  calloutSubEl.textContent = subtitle;
  calloutEl.hidden = false;
  window.clearTimeout(calloutTimer);
  calloutTimer = window.setTimeout(() => {
    calloutEl.hidden = true;
  }, 2400);
}

function renderFeed(rows: readonly TakedownRow[]): void {
  if (!feedEl) return;
  feedEl.replaceChildren();
  for (const row of rows.slice(0, 5)) {
    const item = document.createElement("div");
    item.className = "feed-row";

    const text = document.createElement("span");
    text.textContent = `${row.killer ?? "Agent"} ▸ ${row.victim ?? "Guard"}`;

    const badge = document.createElement("span");
    badge.className = "feed-badge";
    badge.textContent = row.silent ? "SILENT" : (row.weapon ?? "MELEE").toUpperCase();

    item.append(text, badge);
    feedEl.append(item);
  }
}

function renderStatus(st: ShadowStatus): void {
  const alert = st.alert ?? "hidden";
  if (stealthCard) {
    stealthCard.classList.remove("is-hidden", "is-suspicious", "is-compromised");
    stealthCard.classList.add(`is-${alert}`);
  }
  if (stealthStateEl) stealthStateEl.textContent = alert.toUpperCase();
  if (stealthTimerEl) {
    stealthTimerEl.textContent = alert !== "hidden" && (st.alertRemaining ?? 0) > 0 ? `${st.alertRemaining?.toFixed(1)}s` : "";
  }
  const noise = Math.max(0, Math.min(100, Math.round(st.noiseLevel ?? 0)));
  if (noiseFillEl) noiseFillEl.style.width = `${noise}%`;
  if (noisePctEl) noisePctEl.textContent = `${noise}%`;
  if (stealthReasonEl) {
    stealthReasonEl.textContent =
      st.reason ||
      (st.carrying
        ? "Carrying Intel Core — extract at the green Exfil Pad"
        : "Crouch for silent footsteps · Knife from behind for silent takedown");
  }
  if (intelEl) intelEl.textContent = `${st.secured ?? 0} / ${st.goal ?? 2}`;
  if (takedownsEl) takedownsEl.textContent = String(st.takedowns ?? 0);
  if (guardsEl) guardsEl.textContent = String(st.guardsAlive ?? 0);
  if (clockEl && typeof st.timeLeft === "number") clockEl.textContent = formatClock(st.timeLeft);
}

ScrimUI.tables.subscribe("shadow_ops", (_table, data) => {
  if (data.status && typeof data.status === "object" && !Array.isArray(data.status)) {
    renderStatus(data.status as unknown as ShadowStatus);
  }
  if (Array.isArray(data.feed)) {
    renderFeed(data.feed as unknown as readonly TakedownRow[]);
  }
});

ScrimUI.on<{ killer?: string; victim?: string; silent?: boolean }>("takedown", (payload) => {
  if (!payload) return;
  showCallout("SILENT TAKEDOWN", `${payload.killer ?? "Agent"} neutralized ${payload.victim ?? "Guard"}`);
});

ScrimUI.on<{ secured?: number; goal?: number; by?: string }>("intel_secured", (payload) => {
  if (!payload) return;
  showCallout("INTEL SECURED", `${payload.by ?? "Agent"} extracted core (${payload.secured ?? 1}/${payload.goal ?? 2})`);
});
