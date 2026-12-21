// Pure game logic for Blokus — no React, no network.

// -------------------- Types --------------------

export type ColorId = 1 | 2 | 3 | 4;
export type PlayerId = "A" | "B";
export type Cell = 0 | ColorId;
export type Board = Cell[][];
export type Shape = number[][];

export interface PieceDef {
  id: string;
  shape: Shape;
}

export interface PlacedPiece {
  color: ColorId;
  pieceId: string;
  cells: [number, number][];
}

export interface GameState {
  board: Board;
  current: ColorId;
  remaining: Record<ColorId, Set<string>>;
  history: PlacedPiece[];
  consecutivePasses: number;
  lastPlacedWasMonomino: Record<ColorId, boolean>;
  finished: Record<ColorId, boolean>;
  passed: Record<ColorId, boolean>;
}

export type GameMode = "classic" | "timed";

export interface GameSettings {
  mode: GameMode;
  timerSeconds: number;
}

// Wire-format for GameState (Sets → arrays for JSON).
export interface SerializedState {
  board: number[][];
  current: ColorId;
  remaining: Record<string, string[]>;
  history: Array<{ color: ColorId; pieceId: string; cells: [number, number][] }>;
  consecutivePasses: number;
  lastPlacedWasMonomino: Record<string, boolean>;
  finished: Record<string, boolean>;
  passed: Record<string, boolean>;
}

// -------------------- Constants --------------------

export const BOARD_SIZE = 20;

export const COLOR_ORDER: ColorId[] = [1, 2, 3, 4];

export const START_SQUARES: Record<ColorId, [number, number]> = {
  1: [BOARD_SIZE - 1, 0],              // Blue:   bottom-left
  2: [0, BOARD_SIZE - 1],              // Yellow: top-right
  3: [BOARD_SIZE - 1, BOARD_SIZE - 1], // Red:    bottom-right
  4: [0, 0],                           // Green:  top-left
};

export const COLOR_NAME: Record<ColorId, string> = {
  1: "Blue",
  2: "Yellow",
  3: "Red",
  4: "Green",
};

export const DEFAULT_COLOR_HEX: Record<ColorId, string> = {
  1: "#2563eb",
  2: "#eab308",
  3: "#dc2626",
  4: "#16a34a",
};

export const DEFAULT_COLOR_LIGHT: Record<ColorId, string> = {
  1: "#bfdbfe",
  2: "#fde68a",
  3: "#fecaca",
  4: "#bbf7d0",
};

// 128-colour palette: 16 hues × 8 shades (dark → light). Generated in OKLCH so
// every row has the same perceived lightness; light shades are kept softer.
// Hues: Red, Rose, Orange, Amber, Yellow, Lime, Green, Emerald, Teal, Cyan, Sky Blue, Blue, Indigo, Violet, Purple, Fuchsia
const PALETTE_HUES = [
  "Red", "Rose", "Orange", "Amber", "Yellow", "Lime", "Green", "Emerald",
  "Teal", "Cyan", "Sky Blue", "Blue", "Indigo", "Violet", "Purple", "Fuchsia",
];
const PALETTE_SHADES = ["Dark", "Deep", "Rich", "", "Bright", "Light", "Pale", "Soft"];

export const PALETTE: string[] = [
  "#731014", "#721024", "#612c0b", "#54360b", "#4d3a0b", "#2c460b", "#0e4a21", "#0e4832", "#0e4740", "#0e4550", "#0d425e", "#0a3880", "#2f18a2", "#461490", "#521283", "#60106b",
  "#98191e", "#961932", "#813c12", "#704912", "#664f12", "#3d5e13", "#16632f", "#166144", "#165f56", "#165c6b", "#15597c", "#114ca9", "#4037bd", "#5c2ab4", "#6c21a9", "#7f198e",
  "#be2229", "#bc2241", "#a24d19", "#8e5d1a", "#81641a", "#4e771a", "#1e7d3d", "#1e7b57", "#1e786d", "#1e7587", "#1d719c", "#1861d3", "#5252d8", "#7146cf", "#833ec4", "#9b31ab",
  "#de3b3c", "#de3955", "#c55f21", "#ac7221", "#9d7b22", "#609122", "#27984c", "#27966b", "#279385", "#278ea4", "#2689be", "#2f7af3", "#676cf3", "#8860ea", "#9b58df", "#b54cc5",
  "#f0655f", "#ef6372", "#e87229", "#cc8829", "#ba922a", "#73ac2b", "#30b45b", "#30b17f", "#30ae9e", "#2fa9c2", "#2ea3e0", "#5e97f5", "#828df5", "#9d81f5", "#b079ee", "#c96fd6",
  "#f88f87", "#f88d94", "#f79460", "#e8a042", "#d8aa37", "#92c362", "#6bc981", "#4ccc97", "#39cab8", "#39c4e1", "#57bcf7", "#87b2f7", "#9faaf7", "#b4a2f7", "#c49af8", "#da92e4",
  "#fab7b0", "#fab6b8", "#faba9a", "#f5bf80", "#e8c67c", "#b4d893", "#9bdda7", "#8be0b7", "#77e0d0", "#75dbf4", "#97d3fa", "#afccfa", "#bec7fa", "#ccc2fa", "#d7bdfa", "#eab5f2",
  "#fcdcd8", "#fcdbdc", "#fcddce", "#fcdfbe", "#f8e2b4", "#d6eec1", "#c7f1ce", "#bef3d8", "#b5f3e8", "#baeffc", "#cde9fc", "#d7e6fc", "#dee3fc", "#e5e0fc", "#eadefc", "#f8d8fc",
];

/** "#2689be" → "Sky Blue", "#a24d19" → "Rich Orange". The defaults get plain names too. */
export const PALETTE_NAMES: Record<string, string> = {
  ...Object.fromEntries(
    PALETTE.map((hex, i) => {
      const shade = PALETTE_SHADES[Math.floor(i / 16)];
      const hue = PALETTE_HUES[i % 16];
      return [hex, shade ? `${shade} ${hue}` : hue];
    }),
  ),
  [DEFAULT_COLOR_HEX[1]]: "Blue",
  [DEFAULT_COLOR_HEX[2]]: "Yellow",
  [DEFAULT_COLOR_HEX[3]]: "Red",
  [DEFAULT_COLOR_HEX[4]]: "Green",
};

export function lightenColor(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const mix = (v: number) => Math.round(v + (255 - v) * 0.65);
  return `#${mix(r).toString(16).padStart(2, "0")}${mix(g).toString(16).padStart(2, "0")}${mix(b).toString(16).padStart(2, "0")}`;
}

export const COLORS_FOR: Record<PlayerId, ColorId[]> = {
  A: [1, 3],
  B: [2, 4],
};

export const PLAYER_FOR_COLOR: Record<ColorId, PlayerId> = {
  1: "A",
  3: "A",
  2: "B",
  4: "B",
};

// -------------------- Colour names --------------------
// The palette's 16 hue families, shown with plain names in the game.
const BASIC_NAME: Record<string, string> = {
  Red: "Red", Rose: "Pink", Orange: "Orange", Amber: "Orange", Yellow: "Yellow",
  Lime: "Green", Green: "Green", Emerald: "Green", Teal: "Teal", Cyan: "Teal",
  "Sky Blue": "Blue", Blue: "Blue", Indigo: "Blue", Violet: "Purple", Purple: "Purple", Fuchsia: "Pink",
};

/** "Rich Red" → "Red", "Light Sky Blue" → "Blue". */
export function basicColorName(hex: string): string | null {
  const full = PALETTE_NAMES[hex.toLowerCase()];
  if (!full) return null;
  const family = full.replace(/^(Dark|Deep|Rich|Bright|Light|Pale|Soft) /, "");
  return BASIC_NAME[family] ?? family;
}

/**
 * Names for the four board colours: plain names, unless two colours would
 * share one, in which case those two keep their fuller palette names.
 */
export function colorNames(colorHex: Record<ColorId, string>): Record<ColorId, string> {
  const basic = {} as Record<ColorId, string>;
  for (const id of COLOR_ORDER) basic[id] = basicColorName(colorHex[id]) ?? COLOR_NAME[id];
  const out = { ...basic };
  for (const id of COLOR_ORDER) {
    if (COLOR_ORDER.some((o) => o !== id && basic[o] === basic[id])) {
      out[id] = PALETTE_NAMES[colorHex[id].toLowerCase()] ?? basic[id];
    }
  }
  return out;
}

// -------------------- Player colours --------------------
// Each player picks two colours (or keeps the defaults) before they know which
// side they'll get. Their first pick goes on their first colour in turn order.

export type ColorPick = [string, string];

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** True when two colours are hard to tell apart on the board. */
export function colorsClash(a: string, b: string): boolean {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  return Math.hypot(r1 - r2, g1 - g2, b1 - b2) < 60;
}

/**
 * The four board colours for a game. Player A's picks win: any of player B's
 * colours that clash with one already taken falls back to B's default, or
 * to the first default that's still free. Both clients get the same answer.
 */
export function resolveColors(picks: { A?: ColorPick | null; B?: ColorPick | null }): Record<ColorId, string> {
  const out = { ...DEFAULT_COLOR_HEX };
  const taken: string[] = [];
  for (const player of ["A", "B"] as PlayerId[]) {
    const pick = picks[player];
    COLORS_FOR[player].forEach((id, i) => {
      const options = [pick?.[i], DEFAULT_COLOR_HEX[id], ...COLOR_ORDER.map((c) => DEFAULT_COLOR_HEX[c])];
      const chosen = options.find((hex) => hex && !taken.some((t) => colorsClash(t, hex))) ?? DEFAULT_COLOR_HEX[id];
      out[id] = chosen;
      taken.push(chosen);
    });
  }
  return out;
}

// -------------------- Piece definitions (21 standard) --------------------

export const PIECES: PieceDef[] = [
  { id: "I1", shape: [[1]] },
  { id: "I2", shape: [[1, 1]] },
  { id: "I3", shape: [[1, 1, 1]] },
  { id: "V3", shape: [[1, 0], [1, 1]] },
  { id: "I4", shape: [[1, 1, 1, 1]] },
  { id: "L4", shape: [[1, 0], [1, 0], [1, 1]] },
  { id: "T4", shape: [[1, 1, 1], [0, 1, 0]] },
  { id: "S4", shape: [[1, 1, 0], [0, 1, 1]] },
  { id: "O4", shape: [[1, 1], [1, 1]] },
  { id: "F",  shape: [[0, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { id: "I5", shape: [[1, 1, 1, 1, 1]] },
  { id: "L5", shape: [[1, 0], [1, 0], [1, 0], [1, 1]] },
  { id: "N",  shape: [[0, 1], [0, 1], [1, 1], [1, 0]] },
  { id: "P",  shape: [[1, 1], [1, 1], [1, 0]] },
  { id: "T5", shape: [[1, 1, 1], [0, 1, 0], [0, 1, 0]] },
  { id: "U",  shape: [[1, 0, 1], [1, 1, 1]] },
  { id: "V5", shape: [[1, 0, 0], [1, 0, 0], [1, 1, 1]] },
  { id: "W",  shape: [[1, 0, 0], [1, 1, 0], [0, 1, 1]] },
  { id: "X",  shape: [[0, 1, 0], [1, 1, 1], [0, 1, 0]] },
  { id: "Y",  shape: [[0, 1], [1, 1], [0, 1], [0, 1]] },
  { id: "Z5", shape: [[1, 1, 0], [0, 1, 0], [0, 1, 1]] },
];

export const PIECE_BY_ID: Record<string, PieceDef> = Object.fromEntries(
  PIECES.map((p) => [p.id, p])
);

// -------------------- Shape utilities --------------------

export function shapeSize(shape: Shape): number {
  let n = 0;
  for (const row of shape) for (const v of row) if (v) n++;
  return n;
}

export function rotateCW(shape: Shape): Shape {
  const rows = shape.length;
  const cols = shape[0].length;
  const out: Shape = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      out[c][rows - 1 - r] = shape[r][c];
  return out;
}

export function flipH(shape: Shape): Shape {
  return shape.map((row) => [...row].reverse());
}

export function shapesEqual(a: Shape, b: Shape): boolean {
  if (a.length !== b.length) return false;
  if (a[0].length !== b[0].length) return false;
  for (let r = 0; r < a.length; r++)
    for (let c = 0; c < a[0].length; c++)
      if (a[r][c] !== b[r][c]) return false;
  return true;
}

export function shapeCells(shape: Shape): [number, number][] {
  const cells: [number, number][] = [];
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      if (shape[r][c]) cells.push([r, c]);
  return cells;
}

export function allOrientations(shape: Shape): Shape[] {
  const variants: Shape[] = [];
  let cur = shape;
  for (let i = 0; i < 4; i++) {
    if (!variants.some((s) => shapesEqual(s, cur))) variants.push(cur);
    cur = rotateCW(cur);
  }
  cur = flipH(shape);
  for (let i = 0; i < 4; i++) {
    if (!variants.some((s) => shapesEqual(s, cur))) variants.push(cur);
    cur = rotateCW(cur);
  }
  return variants;
}

// -------------------- Placement validation --------------------

export function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE;
}

export function validatePlacement(
  board: Board,
  color: ColorId,
  shape: Shape,
  originR: number,
  originC: number,
  isFirstMove: boolean
): { ok: boolean; reason?: string } {
  const cells: [number, number][] = [];
  for (const [dr, dc] of shapeCells(shape)) {
    const r = originR + dr;
    const c = originC + dc;
    if (!inBounds(r, c)) return { ok: false, reason: "Off the board." };
    if (board[r][c] !== 0) return { ok: false, reason: "Overlaps another piece." };
    cells.push([r, c]);
  }

  const EDGE = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [r, c] of cells) {
    for (const [dr, dc] of EDGE) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] === color)
        return { ok: false, reason: "Cannot share an edge with your own color." };
    }
  }

  if (isFirstMove) {
    const [sr, sc] = START_SQUARES[color];
    if (!cells.some(([r, c]) => r === sr && c === sc))
      return { ok: false, reason: `${COLOR_NAME[color]}'s first piece must cover the corner (${sr + 1}, ${sc + 1}).` };
    return { ok: true };
  }

  const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [r, c] of cells) {
    for (const [dr, dc] of DIAG) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && board[nr][nc] === color) return { ok: true };
    }
  }
  return { ok: false, reason: "Must touch at least one diagonal corner of one of this color's pieces." };
}

// -------------------- Move enumeration --------------------

export function hasAnyLegalMove(
  board: Board,
  color: ColorId,
  remaining: Set<string>,
  isFirstMove: boolean
): boolean {
  const anchors: [number, number][] = [];
  if (isFirstMove) {
    anchors.push(START_SQUARES[color]);
  } else {
    const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (board[r][c] !== 0) continue;
        for (const [dr, dc] of DIAG) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc) && board[nr][nc] === color) {
            anchors.push([r, c]);
            break;
          }
        }
      }
    }
  }
  if (anchors.length === 0) return false;

  for (const pieceId of remaining) {
    const piece = PIECE_BY_ID[pieceId];
    const orients = allOrientations(piece.shape);
    for (const shape of orients) {
      const cells = shapeCells(shape);
      for (const [ar, ac] of anchors) {
        for (const [cr, cc] of cells) {
          if (validatePlacement(board, color, shape, ar - cr, ac - cc, isFirstMove).ok)
            return true;
        }
      }
    }
  }
  return false;
}

// -------------------- Turn rules --------------------
// Every change to GameState goes through these, so both clients apply the
// same rules. All are pure: they return a new state and never mutate.
//
// consecutivePasses counts turns *skipped* in a row (skip button or timer
// running out). Anything else that changes the game resets it to 0: placing a
// piece, resigning, or being knocked out. So "count >= colours still in" means
// every remaining colour skipped with nothing happening in between.

export function isFirstMove(state: GameState, color: ColorId): boolean {
  return !state.history.some((h) => h.color === color);
}

/** Still in the game: hasn't resigned, been knocked out or placed every piece. */
export function isActive(state: GameState, color: ColorId): boolean {
  return !state.passed[color] && !state.finished[color];
}

export function activeColors(state: GameState): ColorId[] {
  return COLOR_ORDER.filter((c) => isActive(state, c));
}

/**
 * The game ends when every colour is out, or when every colour still in has
 * skipped in a row with nothing else happening (nobody is going to move again).
 */
export function isGameOver(state: GameState): boolean {
  const active = activeColors(state).length;
  return active === 0 || state.consecutivePasses >= active;
}

export type MoveResult =
  | { ok: true; state: GameState }
  | { ok: false; reason: string };

/** Place a piece for the current colour, with its top-left cell at (r, c). */
export function placePiece(
  state: GameState,
  pieceId: string,
  shape: Shape,
  r: number,
  c: number
): MoveResult {
  if (isGameOver(state)) return { ok: false, reason: "The game is over." };
  const color = state.current;
  if (!isActive(state, color)) return { ok: false, reason: "This colour is out of the game." };
  const piece = PIECE_BY_ID[pieceId];
  if (!piece || !state.remaining[color].has(pieceId))
    return { ok: false, reason: "That piece has already been played." };
  if (!allOrientations(piece.shape).some((o) => shapesEqual(o, shape)))
    return { ok: false, reason: "That shape doesn't match the piece." };

  const v = validatePlacement(state.board, color, shape, r, c, isFirstMove(state, color));
  if (!v.ok) return { ok: false, reason: v.reason ?? "Illegal placement." };

  const board = state.board.map((row) => [...row]) as Board;
  const cells: [number, number][] = [];
  for (const [dr, dc] of shapeCells(shape)) {
    board[r + dr][c + dc] = color;
    cells.push([r + dr, c + dc]);
  }

  const remaining = { ...state.remaining, [color]: new Set(state.remaining[color]) };
  remaining[color].delete(pieceId);

  return {
    ok: true,
    state: {
      ...state,
      board,
      remaining,
      history: [...state.history, { color, pieceId, cells }],
      current: nextColor(color),
      consecutivePasses: 0,
      finished: { ...state.finished, [color]: remaining[color].size === 0 },
      lastPlacedWasMonomino: { ...state.lastPlacedWasMonomino, [color]: pieceId === "I1" },
    },
  };
}

/** The current colour gives up this turn only (skip button or timer). */
export function skipTurn(state: GameState): GameState {
  return {
    ...state,
    current: nextColor(state.current),
    consecutivePasses: state.consecutivePasses + 1,
  };
}

/**
 * The current colour drops out for the rest of the game. This changes who is
 * left, so earlier skips no longer count towards ending the game.
 */
export function resign(state: GameState): GameState {
  return {
    ...state,
    passed: { ...state.passed, [state.current]: true },
    current: nextColor(state.current),
    consecutivePasses: 0,
  };
}

export type AutoStep =
  | { kind: "advance"; state: GameState }                  // colour already out: move on
  | { kind: "knockout"; color: ColorId; state: GameState }; // no legal move: now out

/**
 * The move the game makes on its own for the current colour, if any.
 * Returns null when the game is over or the colour has a move to make.
 */
export function autoStep(state: GameState): AutoStep | null {
  if (isGameOver(state)) return null;
  const color = state.current;
  if (!isActive(state, color)) {
    return { kind: "advance", state: { ...state, current: nextColor(color) } };
  }
  if (!hasAnyLegalMove(state.board, color, state.remaining[color], isFirstMove(state, color))) {
    return { kind: "knockout", color, state: resign(state) };
  }
  return null;
}

// -------------------- Scoring --------------------

export function colorScore(state: GameState, color: ColorId): number {
  let leftover = 0;
  for (const id of state.remaining[color]) leftover += shapeSize(PIECE_BY_ID[id].shape);
  if (state.finished[color]) {
    leftover -= 15;
    if (state.lastPlacedWasMonomino[color]) leftover -= 5;
  }
  return leftover;
}

export function teamScore(state: GameState, player: PlayerId): number {
  return COLORS_FOR[player].reduce((acc, c) => acc + colorScore(state, c), 0);
}

// -------------------- Initial state --------------------

export function makeInitialState(): GameState {
  const board: Board = Array.from({ length: BOARD_SIZE }, () =>
    Array<Cell>(BOARD_SIZE).fill(0)
  );
  const emptySet = () => new Set(PIECES.map((p) => p.id));
  return {
    board,
    current: 1,
    remaining: { 1: emptySet(), 2: emptySet(), 3: emptySet(), 4: emptySet() },
    history: [],
    consecutivePasses: 0,
    lastPlacedWasMonomino: { 1: false, 2: false, 3: false, 4: false },
    finished: { 1: false, 2: false, 3: false, 4: false },
    passed: { 1: false, 2: false, 3: false, 4: false },
  };
}

export function nextColor(c: ColorId): ColorId {
  const idx = COLOR_ORDER.indexOf(c);
  return COLOR_ORDER[(idx + 1) % COLOR_ORDER.length];
}

// -------------------- Serialization --------------------

export function serializeState(gs: GameState): SerializedState {
  return {
    board: gs.board,
    current: gs.current,
    remaining: {
      "1": [...gs.remaining[1]],
      "2": [...gs.remaining[2]],
      "3": [...gs.remaining[3]],
      "4": [...gs.remaining[4]],
    },
    history: gs.history,
    consecutivePasses: gs.consecutivePasses,
    lastPlacedWasMonomino: gs.lastPlacedWasMonomino as Record<string, boolean>,
    finished: gs.finished as Record<string, boolean>,
    passed: gs.passed as Record<string, boolean>,
  };
}

export function deserializeState(s: SerializedState): GameState {
  return {
    board: s.board as Board,
    current: s.current,
    remaining: {
      1: new Set(s.remaining["1"] ?? []),
      2: new Set(s.remaining["2"] ?? []),
      3: new Set(s.remaining["3"] ?? []),
      4: new Set(s.remaining["4"] ?? []),
    },
    history: s.history.map((h) => ({ ...h, color: h.color as ColorId })),
    consecutivePasses: s.consecutivePasses,
    lastPlacedWasMonomino: s.lastPlacedWasMonomino as Record<ColorId, boolean>,
    finished: s.finished as Record<ColorId, boolean>,
    passed: s.passed as Record<ColorId, boolean>,
  };
}
