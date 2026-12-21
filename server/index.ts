import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import crypto from "crypto";

type PlayerId = "A" | "B";

interface GameSettings { mode: "classic" | "timed"; timerSeconds: number }

interface JoinMsg         { type: "join";         name: string; preferredSide: PlayerId; colors?: Record<string, string>; settings?: unknown }
interface RejoinMsg       { type: "rejoin";       token: string }
interface MoveMsg         { type: "move";         state: unknown }
interface CreateLobbyMsg  { type: "create_lobby"; name: string; preferredSide: PlayerId; colors?: Record<string, string>; settings?: unknown }
interface JoinLobbyMsg    { type: "join_lobby";   name: string; code: string; colors?: Record<string, string> }
// Sent by a client just before it closes on purpose. Closes can take a few
// seconds to reach us through Fly's proxy, so this lets us drop the player
// from the queue straight away instead of pairing someone with them.
interface LeaveMsg        { type: "leave" }
type ClientMsg = JoinMsg | RejoinMsg | MoveMsg | CreateLobbyMsg | JoinLobbyMsg | LeaveMsg;

const PORT = Number(process.env.PORT ?? 3001);
const GRACE_MS = 60_000; // wait 60s before declaring a player gone

interface PlayerSlot {
  token: string;
  name: string;
  ws: WebSocket | null;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface Game {
  id: string;
  players: Record<PlayerId, PlayerSlot>;
  settings: GameSettings;
  state: unknown; // latest serialized game state (null until first move)
}

// A player waiting to be paired (quick match queue or private lobby creator).
interface Waiting {
  ws: WebSocket;
  name: string;
  preferredSide: PlayerId;
  colors?: Record<string, string>;
  settings: GameSettings;
}

const TIMER_OPTIONS = [10, 15, 20, 25, 30];

// Clients from before settings were sent (or bad input) get classic.
function normalizeSettings(raw: unknown): GameSettings {
  const s = raw as Partial<GameSettings> | undefined;
  if (s?.mode === "timed" && TIMER_OPTIONS.includes(Number(s.timerSeconds))) {
    return { mode: "timed", timerSeconds: Number(s.timerSeconds) };
  }
  return { mode: "classic", timerSeconds: 20 };
}

// Quick match only pairs players who picked the same mode and timer.
function queueKey(s: GameSettings): string {
  return s.mode === "timed" ? `timed:${s.timerSeconds}` : "classic";
}

const httpServer = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("Blokus WS server");
});

// A full game state is a few KB; the ws default limit is 100 MB.
const wss = new WebSocketServer({ server: httpServer, maxPayload: 256 * 1024 });

// token  → session info
const sessions = new Map<string, { game: Game; playerId: PlayerId }>();
// socket → session info
const sockets  = new Map<WebSocket, { game: Game; playerId: PlayerId }>();

// queue key (mode + timer) → player waiting for a quick match
const waiting = new Map<string, Waiting>();

// code → private lobby creator
const privateLobbies = new Map<string, Waiting>();

function generateCode(): string {
  return crypto.randomBytes(3).toString("hex").toUpperCase(); // e.g. "A3F2C1"
}

function send(ws: WebSocket | null, payload: object): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function other(side: PlayerId): PlayerId {
  return side === "A" ? "B" : "A";
}

// ── Input validation ───────────────────────────────────────────────────────
// Anyone can send anything, so check shape before trusting a message.
// Returns null for anything malformed; callers just ignore those.

const MAX_NAME = 40;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const name = v.trim().slice(0, MAX_NAME);
  return name || null;
}

function cleanSide(v: unknown): PlayerId {
  return v === "B" ? "B" : "A";
}

// Colour overrides are relayed to the opponent: keep only short string values.
function cleanColors(v: unknown): Record<string, string> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (typeof val === "string" && val.length <= 32) out[k] = val;
  }
  return out;
}

function parseClientMsg(text: string): ClientMsg | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isRecord(raw)) return null;

  switch (raw.type) {
    case "join":
    case "create_lobby": {
      const name = cleanName(raw.name);
      if (!name) return null;
      return { type: raw.type, name, preferredSide: cleanSide(raw.preferredSide), colors: cleanColors(raw.colors), settings: raw.settings };
    }
    case "join_lobby": {
      const name = cleanName(raw.name);
      if (!name || typeof raw.code !== "string") return null;
      return { type: "join_lobby", name, code: raw.code.slice(0, 16), colors: cleanColors(raw.colors) };
    }
    case "rejoin":
      return typeof raw.token === "string" ? { type: "rejoin", token: raw.token } : null;
    case "move":
      return isRecord(raw.state) ? { type: "move", state: raw.state } : null;
    case "leave":
      return { type: "leave" };
    default:
      return null;
  }
}

// Take a socket out of the quick-match queue or private lobbies.
// Returns the player's name if they were waiting, otherwise null.
function removeWaiting(ws: WebSocket): string | null {
  for (const [key, w] of waiting) {
    if (w.ws === ws) { waiting.delete(key); return w.name; }
  }
  for (const [code, lobby] of privateLobbies) {
    if (lobby.ws === ws) { privateLobbies.delete(code); return lobby.name; }
  }
  return null;
}

// Pair a waiting player with a newcomer. The waiting player's side and
// settings win; both clients are told the settings so they run the same game.
function startGame(host: Waiting, ws: WebSocket, name: string, colors?: Record<string, string>): Game {
  const gameId = crypto.randomUUID();
  const tokenA = crypto.randomUUID();
  const tokenB = crypto.randomUUID();
  const sideA: PlayerId = host.preferredSide;
  const sideB: PlayerId = other(sideA);

  const game: Game = {
    id: gameId,
    players: {
      [sideA]: { token: tokenA, name: host.name, ws: host.ws, disconnectTimer: null },
      [sideB]: { token: tokenB, name,             ws,          disconnectTimer: null },
    } as Record<PlayerId, PlayerSlot>,
    settings: host.settings,
    state: null,
  };

  sessions.set(tokenA, { game, playerId: sideA });
  sessions.set(tokenB, { game, playerId: sideB });
  sockets.set(host.ws, { game, playerId: sideA });
  sockets.set(ws,      { game, playerId: sideB });

  send(host.ws, { type: "start", playerId: sideA, opponentName: name,      token: tokenA, opponentColors: colors,      settings: game.settings });
  send(ws,      { type: "start", playerId: sideB, opponentName: host.name, token: tokenB, opponentColors: host.colors, settings: game.settings });
  return game;
}

wss.on("connection", (ws) => {
  console.log(`Client connected (${wss.clients.size} total)`);

  // Handles one message that has already passed parseClientMsg.
  const handleMessage = (msg: ClientMsg): void => {

    // ── Rejoin ──────────────────────────────────────────────────────────────
    if (msg.type === "rejoin") {
      const session = sessions.get(msg.token);
      if (!session) {
        send(ws, { type: "rejoin_failed" });
        console.log(`Rejoin failed — token not found`);
        return;
      }

      const { game, playerId } = session;
      const slot        = game.players[playerId];
      const partnerSlot = game.players[other(playerId)];

      // Cancel the grace timer
      if (slot.disconnectTimer) {
        clearTimeout(slot.disconnectTimer);
        slot.disconnectTimer = null;
      }

      // Swap old socket for new one
      if (slot.ws) {
        sockets.delete(slot.ws);
        slot.ws.onclose = null;
        slot.ws.close();
      }
      slot.ws = ws;
      sockets.set(ws, { game, playerId });

      send(ws, {
        type: "rejoined",
        playerId,
        opponentName: partnerSlot.name,
        state: game.state ?? null,
        settings: game.settings,
      });
      send(partnerSlot.ws, { type: "opponent_reconnected" });
      console.log(`${slot.name} rejoined game ${game.id}`);
      return;
    }

    // ── New join ─────────────────────────────────────────────────────────────
    if (msg.type === "join") {
      const settings = normalizeSettings(msg.settings);
      const key = queueKey(settings);
      let host = waiting.get(key);
      if (host && host.ws.readyState !== WebSocket.OPEN) {
        waiting.delete(key); // already closing; don't pair with it
        host = undefined;
      }
      if (!host) {
        waiting.set(key, { ws, name: msg.name, preferredSide: msg.preferredSide, colors: msg.colors, settings });
        send(ws, { type: "waiting" });
        console.log(`${msg.name} is waiting for an opponent [${key}]`);
      } else {
        waiting.delete(key);
        const game = startGame(host, ws, msg.name, msg.colors);
        console.log(`Paired: ${host.name} vs ${msg.name} [${key}] [${game.id}]`);
      }
      return;
    }

    // ── Create private lobby ─────────────────────────────────────────────────
    if (msg.type === "create_lobby") {
      const code = generateCode();
      const settings = normalizeSettings(msg.settings);
      privateLobbies.set(code, { ws, name: msg.name, preferredSide: msg.preferredSide, colors: msg.colors, settings });
      send(ws, { type: "lobby_created", code });
      console.log(`${msg.name} created private lobby [${code}] [${queueKey(settings)}]`);
      return;
    }

    // ── Join private lobby ───────────────────────────────────────────────────
    if (msg.type === "join_lobby") {
      const code = msg.code.toUpperCase();
      const lobby = privateLobbies.get(code);
      if (!lobby) {
        send(ws, { type: "lobby_not_found" });
        return;
      }
      privateLobbies.delete(code);

      // The joiner plays with the creator's settings, whatever they picked.
      const game = startGame(lobby, ws, msg.name, msg.colors);
      console.log(`Private game: ${lobby.name} vs ${msg.name} [${queueKey(game.settings)}] [${game.id}]`);
      return;
    }

    // ── Leave (queue / private lobby only; games still use the grace period) ─
    if (msg.type === "leave") {
      const removed = removeWaiting(ws);
      if (removed) console.log(`${removed} left before being paired`);
      return;
    }

    // ── Move relay ───────────────────────────────────────────────────────────
    if (msg.type === "move") {
      const session = sockets.get(ws);
      if (!session) return;
      const { game, playerId } = session;
      game.state = msg.state; // persist latest state for reconnectors
      send(game.players[other(playerId)].ws, { type: "state", state: msg.state });
    }
  };

  ws.on("message", (raw) => {
    const msg = parseClientMsg(raw.toString());
    if (!msg) return;
    // An exception here would otherwise crash the process and lose every game.
    try {
      handleMessage(msg);
    } catch (err) {
      console.error(`Error handling "${msg.type}" message:`, err);
    }
  });

  ws.on("close", () => {
    console.log(`Client disconnected (${wss.clients.size} remaining)`);

    if (removeWaiting(ws)) return;

    const session = sockets.get(ws);
    if (!session) return;
    sockets.delete(ws);

    const { game, playerId } = session;
    const slot        = game.players[playerId];
    const partnerSlot = game.players[other(playerId)];

    slot.ws = null;

    // Immediately tell partner their opponent dropped.
    send(partnerSlot.ws, { type: "opponent_disconnected" });

    // After grace period, end the game if they haven't come back.
    slot.disconnectTimer = setTimeout(() => {
      slot.disconnectTimer = null;
      send(partnerSlot.ws, { type: "game_abandoned" });
      sessions.delete(slot.token);
      sessions.delete(partnerSlot.token);
      console.log(`Game ${game.id} ended — ${slot.name} did not reconnect in time`);
    }, GRACE_MS);

    console.log(`${slot.name} disconnected — ${GRACE_MS / 1000}s grace period started`);
  });

  // Bad frames or oversized messages emit "error"; without a listener Node
  // treats it as uncaught and the process exits. ws closes the socket itself.
  ws.on("error", (err) => {
    console.error("Socket error:", err.message);
  });
});

httpServer.listen(PORT, () => {
  console.log(`Blokus WS server → ws://localhost:${PORT}`);
});
