import { WebSocketServer, WebSocket } from "ws";
import http from "http";
import crypto from "crypto";

type PlayerId = "A" | "B";

interface GameSettings { mode: "classic" | "timed"; timerSeconds: number }

// A player's two colours, in turn order. Missing means the default colours.
type ColorPick = [string, string];

// "join" is matchmaking: pair with a listed table of the same time setting,
// or open a listed table. "create_lobby" opens an unlisted table (code only).
interface JoinMsg         { type: "join";         name: string; preferredSide: PlayerId; colors?: ColorPick; settings?: unknown }
interface RejoinMsg       { type: "rejoin";       token: string }
interface MoveMsg         { type: "move";         state: unknown }
interface CreateLobbyMsg  { type: "create_lobby"; name: string; preferredSide: PlayerId; colors?: ColorPick; settings?: unknown }
interface JoinLobbyMsg    { type: "join_lobby";   name: string; code: string; colors?: ColorPick }
// Home screen asks for the live list of open tables.
interface WatchMsg        { type: "watch" }
// After a game: ask the same opponent for another (sides swap), or say no.
interface RematchMsg      { type: "rematch" }
interface RematchDeclineMsg { type: "rematch_decline" }
// Sent by a client just before it closes on purpose. Closes can take a few
// seconds to reach us through Fly's proxy, so this lets us drop the player
// from the queue straight away instead of pairing someone with them.
interface LeaveMsg        { type: "leave" }
type ClientMsg = JoinMsg | RejoinMsg | MoveMsg | CreateLobbyMsg | JoinLobbyMsg | LeaveMsg | WatchMsg | RematchMsg | RematchDeclineMsg;

const PORT = Number(process.env.PORT ?? 3001);
const GRACE_MS = 60_000; // wait 60s before declaring a player gone

interface PlayerSlot {
  token: string;
  name: string;
  ws: WebSocket | null;
  colors?: ColorPick;
  wantsRematch: boolean;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

interface Game {
  id: string;
  players: Record<PlayerId, PlayerSlot>;
  settings: GameSettings;
  state: unknown; // latest serialized game state (null until first move)
}

// A player waiting for an opponent. Every table has a code a friend can use;
// listed tables (from matchmaking) also show in everyone's Open tables.
interface Table {
  code: string;
  ws: WebSocket;
  name: string;
  preferredSide: PlayerId;
  colors?: ColorPick;
  settings: GameSettings;
  listed: boolean;
  since: number;
}

// Custom times allow any whole number of seconds in this range.
const MIN_TIMER = 5;
const MAX_TIMER = 90;

// Clients from before settings were sent (or bad input) get classic.
function normalizeSettings(raw: unknown): GameSettings {
  const s = raw as Partial<GameSettings> | undefined;
  const secs = Number(s?.timerSeconds);
  if (s?.mode === "timed" && Number.isInteger(secs) && secs >= MIN_TIMER && secs <= MAX_TIMER) {
    return { mode: "timed", timerSeconds: secs };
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

// code → waiting player. Insertion order is oldest first.
const tables = new Map<string, Table>();

// Sockets on the home screen that want Open tables updates.
const watchers = new Set<WebSocket>();

function generateCode(): string {
  let code: string;
  do {
    code = crypto.randomBytes(3).toString("hex").toUpperCase(); // e.g. "A3F2C1"
  } while (tables.has(code));
  return code;
}

function listedTables() {
  return [...tables.values()]
    .filter((t) => t.listed && t.ws.readyState === WebSocket.OPEN)
    .map((t) => ({ code: t.code, name: t.name, settings: t.settings, colors: t.colors ?? null, since: t.since }));
}

function sendTables(ws: WebSocket): void {
  send(ws, { type: "tables", tables: listedTables(), now: Date.now() });
}

function broadcastTables(): void {
  for (const w of watchers) sendTables(w);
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

// Colours are shown to other players, so only accept two #rrggbb values.
const HEX = /^#[0-9a-f]{6}$/i;
function cleanColors(v: unknown): ColorPick | undefined {
  if (!Array.isArray(v) || v.length !== 2) return undefined;
  if (!v.every((c) => typeof c === "string" && HEX.test(c))) return undefined;
  return [v[0].toLowerCase(), v[1].toLowerCase()];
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
    case "watch":
      return { type: "watch" };
    case "rematch":
      return { type: "rematch" };
    case "rematch_decline":
      return { type: "rematch_decline" };
    default:
      return null;
  }
}

// Take a socket's table down. Returns the player's name if they had one.
function removeWaiting(ws: WebSocket): string | null {
  for (const [code, t] of tables) {
    if (t.ws === ws) {
      tables.delete(code);
      if (t.listed) broadcastTables();
      return t.name;
    }
  }
  return null;
}

function colorsOf(game: Game) {
  return { A: game.players.A.colors ?? null, B: game.players.B.colors ?? null };
}

// Pair a waiting player with a newcomer. The waiting player's side and
// settings win; both clients are told the settings so they run the same game.
function startGame(host: Table, ws: WebSocket, name: string, colors?: ColorPick): Game {
  const gameId = crypto.randomUUID();
  const tokenA = crypto.randomUUID();
  const tokenB = crypto.randomUUID();
  const sideA: PlayerId = host.preferredSide;
  const sideB: PlayerId = other(sideA);

  const game: Game = {
    id: gameId,
    players: {
      [sideA]: { token: tokenA, name: host.name, ws: host.ws, colors: host.colors, wantsRematch: false, disconnectTimer: null },
      [sideB]: { token: tokenB, name,             ws,          colors,              wantsRematch: false, disconnectTimer: null },
    } as Record<PlayerId, PlayerSlot>,
    settings: host.settings,
    state: null,
  };

  sessions.set(tokenA, { game, playerId: sideA });
  sessions.set(tokenB, { game, playerId: sideB });
  sockets.set(host.ws, { game, playerId: sideA });
  sockets.set(ws,      { game, playerId: sideB });

  const allColors = colorsOf(game);
  send(host.ws, { type: "start", playerId: sideA, opponentName: name,      token: tokenA, colors: allColors, settings: game.settings });
  send(ws,      { type: "start", playerId: sideB, opponentName: host.name, token: tokenB, colors: allColors, settings: game.settings });
  return game;
}

// Both players asked for another game: same settings and colours, sides
// swapped so the other player moves first. Old tokens stop working.
function startRematch(old: Game): Game {
  const prevA = old.players.A;
  const prevB = old.players.B;
  const game: Game = {
    id: crypto.randomUUID(),
    players: {
      A: { token: crypto.randomUUID(), name: prevB.name, ws: prevB.ws, colors: prevB.colors, wantsRematch: false, disconnectTimer: null },
      B: { token: crypto.randomUUID(), name: prevA.name, ws: prevA.ws, colors: prevA.colors, wantsRematch: false, disconnectTimer: null },
    },
    settings: old.settings,
    state: null,
  };
  sessions.delete(prevA.token);
  sessions.delete(prevB.token);
  const allColors = colorsOf(game);
  for (const side of ["A", "B"] as PlayerId[]) {
    const slot = game.players[side];
    sessions.set(slot.token, { game, playerId: side });
    if (slot.ws) sockets.set(slot.ws, { game, playerId: side });
    send(slot.ws, {
      type: "start", rematch: true, playerId: side, opponentName: game.players[other(side)].name,
      token: slot.token, colors: allColors, settings: game.settings,
    });
  }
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
        colors: colorsOf(game),
      });
      send(partnerSlot.ws, { type: "opponent_reconnected" });
      console.log(`${slot.name} rejoined game ${game.id}`);
      return;
    }

    // ── Matchmaking ──────────────────────────────────────────────────────────
    if (msg.type === "join") {
      removeWaiting(ws);
      const settings = normalizeSettings(msg.settings);
      const key = queueKey(settings);
      // Oldest open listed table with the same time setting.
      const host = [...tables.values()].find(
        (t) => t.listed && t.ws !== ws && t.ws.readyState === WebSocket.OPEN && queueKey(t.settings) === key,
      );
      if (host) {
        tables.delete(host.code);
        broadcastTables();
        const game = startGame(host, ws, msg.name, msg.colors);
        console.log(`Paired: ${host.name} vs ${msg.name} [${key}] [${game.id}]`);
      } else {
        const code = generateCode();
        tables.set(code, { code, ws, name: msg.name, preferredSide: msg.preferredSide, colors: msg.colors, settings, listed: true, since: Date.now() });
        send(ws, { type: "waiting", code });
        broadcastTables();
        console.log(`${msg.name} opened table [${code}] [${key}]`);
      }
      return;
    }

    // ── Private game: a table only reachable by its code ─────────────────────
    if (msg.type === "create_lobby") {
      removeWaiting(ws);
      const code = generateCode();
      const settings = normalizeSettings(msg.settings);
      tables.set(code, { code, ws, name: msg.name, preferredSide: msg.preferredSide, colors: msg.colors, settings, listed: false, since: Date.now() });
      send(ws, { type: "lobby_created", code });
      console.log(`${msg.name} created private table [${code}] [${queueKey(settings)}]`);
      return;
    }

    // ── Join a table by code (typed by a friend, or picked from Open tables) ─
    if (msg.type === "join_lobby") {
      const code = msg.code.trim().toUpperCase();
      const table = tables.get(code);
      if (!table || table.ws === ws || table.ws.readyState !== WebSocket.OPEN) {
        send(ws, { type: "lobby_not_found" });
        return;
      }
      tables.delete(code);
      if (table.listed) broadcastTables();

      // The joiner plays with the host's settings, whatever they picked.
      const game = startGame(table, ws, msg.name, msg.colors);
      console.log(`Joined table: ${table.name} vs ${msg.name} [${queueKey(game.settings)}] [${game.id}]`);
      return;
    }

    // ── Watch Open tables ────────────────────────────────────────────────────
    if (msg.type === "watch") {
      watchers.add(ws);
      sendTables(ws);
      return;
    }

    // ── Rematch ──────────────────────────────────────────────────────────────
    if (msg.type === "rematch" || msg.type === "rematch_decline") {
      const session = sockets.get(ws);
      if (!session) return;
      const { game, playerId } = session;
      const slot = game.players[playerId];
      const partner = game.players[other(playerId)];

      if (msg.type === "rematch_decline") {
        slot.wantsRematch = false;
        partner.wantsRematch = false;
        send(partner.ws, { type: "rematch_declined" });
        return;
      }
      if (!partner.ws || partner.ws.readyState !== WebSocket.OPEN) {
        send(ws, { type: "rematch_declined" });
        return;
      }
      slot.wantsRematch = true;
      if (partner.wantsRematch) {
        const next = startRematch(game);
        console.log(`Rematch: ${next.players.A.name} vs ${next.players.B.name} [${next.id}]`);
      } else {
        send(partner.ws, { type: "rematch_requested" });
      }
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

    watchers.delete(ws);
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
