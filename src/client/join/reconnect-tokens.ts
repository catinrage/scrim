/**
 * In-memory per-server reconnect token store (Zero-VPS Networking).
 *
 * Keeps the cryptographic seat-hold token issued by a server in `HelloMessage.resume`
 * keyed by normalized server WebSocket URL (`ws://host:port`). Tokens live strictly
 * in memory (never written to localStorage, disk, or logs) and expire automatically
 * once the server's hold window (`mp.seat_hold_s` / `HelloMessage.hold`) elapses.
 */
import { serverUrl } from "../../net/address";

export interface StoredReconnectToken {
  readonly token: string;
  readonly holdS: number;
  readonly savedAt: number;
}

export interface ActiveReconnectToken {
  readonly token: string;
  readonly remainingS: number;
}

const TOKENS = new Map<string, StoredReconnectToken>();

function normalizeKey(address: string): string | null {
  return serverUrl(address);
}

/** Remember a server-issued reconnect token in memory for `address`. */
export function rememberReconnectToken(address: string, token: string, holdS: number, now: number = Date.now()): void {
  const key = normalizeKey(address);
  if (!key || token === "" || !Number.isFinite(holdS) || holdS <= 0) return;
  TOKENS.set(key, { token, holdS, savedAt: now });
}

/** Return the unexpired reconnect token for `address`, or null if absent/expired. */
export function getReconnectToken(address: string, now: number = Date.now()): ActiveReconnectToken | null {
  const key = normalizeKey(address);
  if (!key) return null;
  const entry = TOKENS.get(key);
  if (!entry) return null;
  const elapsedS = Math.max(0, (now - entry.savedAt) / 1000);
  const remainingS = entry.holdS - elapsedS;
  if (remainingS <= 0) {
    TOKENS.delete(key);
    return null;
  }
  return { token: entry.token, remainingS };
}

/** Remove any stored reconnect token for `address` (explicit leave, kick, map change, or refusal). */
export function forgetReconnectToken(address: string): void {
  const key = normalizeKey(address);
  if (key) TOKENS.delete(key);
}

/** Clear all stored reconnect tokens (tests). */
export function clearReconnectTokens(): void {
  TOKENS.clear();
}
