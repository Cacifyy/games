// Client-side WebSocket wrapper for Blokus multiplayer.
// Handles connect/rejoin/sendMove and exposes an onEvent callback.
// GameState.remaining uses Set<string>, which isn't JSON-serializable,
// so we convert to/from string[] at the boundary here.

import type { ColorPick, GameSettings, PlayerId, SerializedState } from "./games/blokus/engine";
export type { PlayerId, ColorId, SerializedState } from "./games/blokus/engine";

// Both players' colour picks; null means that player kept the defaults.
export type GameColors = { A: ColorPick | null; B: ColorPick | null };

// `settings` is what the server decided this game uses; both players get the same.
export type ServerEvent =
  | { type: "waiting";             code: string }
  | { type: "start";               playerId: PlayerId; opponentName: string; token: string; colors?: GameColors; settings?: GameSettings; rematch?: boolean }
  | { type: "rejoined";            playerId: PlayerId; opponentName: string; state: SerializedState | null; settings?: GameSettings; colors?: GameColors }
  | { type: "state";               state: SerializedState }
  | { type: "opponent_disconnected" }
  | { type: "opponent_reconnected" }
  | { type: "game_abandoned" }
  | { type: "reconnecting" }       // emitted locally by the socket class
  | { type: "lobby_created";       code: string }
  | { type: "lobby_not_found" }
  | { type: "rematch_requested" }  // the opponent wants another game
  | { type: "rematch_declined" };  // the opponent said no or has gone

const SESSION_KEY = "blokus_token";
const MAX_RETRIES = 20;   // 20 × 3s = 60s total retry window
const RETRY_MS    = 3_000;

export class BlokusSocket {
  private ws: WebSocket | null = null;
  private wsUrl = "";
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retries = 0;

  onEvent?: (event: ServerEvent) => void;

  // Closing the tab doesn't run close(), so tell the server on page exit too.
  // The server only uses "leave" to drop a waiting player; games are unaffected.
  private readonly _onPageHide = () => this._send({ type: "leave" });

  constructor() {
    window.addEventListener("pagehide", this._onPageHide);
  }

  // ── Public API ────────────────────────────────────────────────────────────

  connect(url: string, name: string, preferredSide: "A" | "B", settings: GameSettings, colors?: ColorPick | null): void {
    this.wsUrl = url;
    this._dial(() => this._send({ type: "join", name, preferredSide, settings, colors }));
  }

  createLobby(url: string, name: string, preferredSide: "A" | "B", settings: GameSettings, colors?: ColorPick | null): void {
    this.wsUrl = url;
    this._dial(() => this._send({ type: "create_lobby", name, preferredSide, settings, colors }));
  }

  joinLobby(url: string, name: string, code: string, colors?: ColorPick | null): void {
    this.wsUrl = url;
    this._dial(() => this._send({ type: "join_lobby", name, code, colors }));
  }

  sendMove(state: SerializedState): void {
    this._send({ type: "move", state });
  }

  /** Ask for another game with the same opponent. Starts when both ask. */
  requestRematch(): void {
    this._send({ type: "rematch" });
  }

  /** Tell the opponent we're not playing again (e.g. heading to the lobby). */
  declineRematch(): void {
    this._send({ type: "rematch_decline" });
  }

  /** Call on intentional close (reset, unmount). Clears session so no auto-retry. */
  close(): void {
    this._clearToken();
    this._cancelRetry();
    window.removeEventListener("pagehide", this._onPageHide);
    // Let the server drop us from the queue now; the close itself can arrive late.
    this._send({ type: "leave" });
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  private _dial(onOpen: () => void): void {
    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.retries = 0;
      onOpen();
    };

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string) as ServerEvent & { token?: string };

        // Persist token so we can rejoin after a disconnect.
        if (msg.type === "start" && msg.token) {
          this._saveToken(msg.token);
        }

        // Handle rejoin failure internally — surface as a generic disconnect.
        if ((msg as { type: string }).type === "rejoin_failed") {
          this._clearToken();
          this.onEvent?.({ type: "opponent_disconnected" });
          return;
        }

        this.onEvent?.(msg);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) return; // stale handler from a previous socket
      const token = this._loadToken();
      if (token) {
        this._scheduleRetry(token);
      } else {
        this.onEvent?.({ type: "opponent_disconnected" });
      }
    };
  }

  private _scheduleRetry(token: string): void {
    if (this.retries >= MAX_RETRIES) {
      this._clearToken();
      this.onEvent?.({ type: "opponent_disconnected" });
      return;
    }
    this.retries++;
    this.onEvent?.({ type: "reconnecting" });

    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this._dial(() => this._send({ type: "rejoin", token }));
    }, RETRY_MS);
  }

  private _cancelRetry(): void {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
  }

  private _send(payload: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private _saveToken(token: string): void {
    try { sessionStorage.setItem(SESSION_KEY, token); } catch {}
  }

  private _loadToken(): string | null {
    try { return sessionStorage.getItem(SESSION_KEY); } catch { return null; }
  }

  private _clearToken(): void {
    try { sessionStorage.removeItem(SESSION_KEY); } catch {}
  }
}

// ── Open tables ─────────────────────────────────────────────────────────────

export interface OpenTable {
  code: string;
  name: string;
  settings: GameSettings;
  colors: ColorPick | null;
  /** When the table opened, in this browser's clock (ms). */
  since: number;
}

/** Keeps a live list of the server's open tables while the home screen is up. */
export class TablesWatcher {
  private ws: WebSocket | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(private readonly url: string, private readonly onTables: (tables: OpenTable[]) => void) {
    this._dial();
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }

  private _dial(): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "watch" }));
    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data as string);
        if (msg.type !== "tables" || !Array.isArray(msg.tables)) return;
        // Server times → local clock, so "waiting 2 min" survives clock skew.
        const offset = Date.now() - Number(msg.now);
        this.onTables(msg.tables.map((t: OpenTable) => ({ ...t, since: Number(t.since) + offset })));
      } catch {
        // ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.retryTimer = setTimeout(() => this._dial(), 5_000);
    };
  }
}
