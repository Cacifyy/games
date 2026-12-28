// Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Board,
  type ColorId,
  type GameState,
  BOARD_SIZE,
  START_SQUARES,
  PIECES,
  PIECE_BY_ID,
  allOrientations,
  shapeSize,
  validatePlacement,
  hasAnyLegalMove,
  colorScore,
  makeInitialState,
  isFirstMove,
  isGameOver,
  placePiece,
  resolveColors,
  colorNames,
  DEFAULT_COLOR_HEX,
  skipTurn,
  resign,
  autoStep,
  serializeState,
  deserializeState,
} from "./engine";

const I1 = PIECE_BY_ID.I1.shape;
const I2 = PIECE_BY_ID.I2.shape;

function emptyBoard(): Board {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(0)) as Board;
}

/** Initial state with some colours already out (passed). */
function withOut(colors: ColorId[], extra: Partial<GameState> = {}): GameState {
  const s = makeInitialState();
  for (const c of colors) s.passed[c] = true;
  return { ...s, ...extra };
}

// -------------------- Pieces --------------------

test("standard piece set: 21 pieces, 89 squares, 91 distinct orientations", () => {
  assert.equal(PIECES.length, 21);
  assert.equal(PIECES.reduce((n, p) => n + shapeSize(p.shape), 0), 89);
  assert.equal(PIECES.reduce((n, p) => n + allOrientations(p.shape).length, 0), 91);
});

// -------------------- Placement rules --------------------

test("first move must cover the colour's starting corner", () => {
  const board = emptyBoard();
  assert.equal(validatePlacement(board, 1, I1, 19, 0, true).ok, true);  // Blue: bottom-left
  assert.equal(validatePlacement(board, 1, I1, 18, 0, true).ok, false);
  assert.equal(validatePlacement(board, 2, I1, 0, 19, true).ok, true);  // Yellow: top-right
});

test("later moves need a diagonal touch and no shared edge with the same colour", () => {
  const board = emptyBoard();
  board[19][0] = 1;
  assert.equal(validatePlacement(board, 1, I1, 18, 1, false).ok, true);   // diagonal
  assert.equal(validatePlacement(board, 1, I1, 18, 0, false).ok, false);  // shares an edge
  assert.equal(validatePlacement(board, 1, I1, 17, 2, false).ok, false);  // touches nothing
  assert.equal(validatePlacement(board, 2, I1, 18, 0, false).ok, false);  // other colour: no diagonal of its own
});

test("pieces can't overlap or leave the board", () => {
  const board = emptyBoard();
  board[19][0] = 2;
  assert.equal(validatePlacement(board, 1, I1, 19, 0, true).ok, false);
  assert.equal(validatePlacement(board, 1, I2, 19, 19, false).ok, false);
});

// -------------------- placePiece --------------------

test("placePiece updates board, pieces, history and turn without mutating the input", () => {
  const before = makeInitialState();
  const r = placePiece(before, "I2", I2, 19, 0);
  assert.ok(r.ok);
  const s = r.state;
  assert.equal(s.board[19][0], 1);
  assert.equal(s.board[19][1], 1);
  assert.equal(s.remaining[1].has("I2"), false);
  assert.equal(s.remaining[1].size, 20);
  assert.deepEqual(s.history, [{ color: 1, pieceId: "I2", cells: [[19, 0], [19, 1]] }]);
  assert.equal(s.current, 2);
  assert.equal(isFirstMove(s, 1), false);
  assert.equal(isFirstMove(s, 2), true);
  // input untouched
  assert.equal(before.board[19][0], 0);
  assert.equal(before.remaining[1].size, 21);
  assert.equal(before.current, 1);
});

test("placePiece rejects illegal moves, used pieces and shapes that don't match the piece", () => {
  const s = makeInitialState();
  assert.equal(placePiece(s, "I1", I1, 10, 10).ok, false);              // misses the corner
  assert.equal(placePiece(s, "I1", I2, 19, 0).ok, false);               // I2 shape claimed as I1
  assert.equal(placePiece(s, "nope", I1, 19, 0).ok, false);             // unknown piece
  const used = { ...s, remaining: { ...s.remaining, 1: new Set<string>() } };
  assert.equal(placePiece(used, "I1", I1, 19, 0).ok, false);            // already played
});

test("placePiece accepts any rotation or flip of the piece", () => {
  // Not every orientation fits every corner, so try each colour's own corner.
  const orientations = allOrientations(PIECE_BY_ID.L4.shape);
  assert.equal(orientations.length, 8);
  for (const o of orientations) {
    const cells = o.flatMap((row, r) => row.flatMap((v, c) => (v ? [[r, c]] : [])));
    const ok = ([1, 2, 3, 4] as ColorId[]).some((color) => {
      const s = { ...makeInitialState(), current: color };
      const [sr, sc] = START_SQUARES[color];
      return cells.some(([r, c]) => placePiece(s, "L4", o, sr - r, sc - c).ok);
    });
    assert.ok(ok, `orientation ${JSON.stringify(o)} should be placeable`);
  }
});

test("placing the last piece finishes the colour; ending on the monomino scores the bonus", () => {
  const s = makeInitialState();
  s.remaining[1] = new Set(["I1"]);
  s.history.push({ color: 1, pieceId: "X", cells: [] }); // not Blue's first move
  s.board[18][1] = 1;                                     // a Blue corner to touch
  const r = placePiece(s, "I1", I1, 19, 0);
  assert.ok(r.ok);
  assert.equal(r.state.finished[1], true);
  assert.equal(colorScore(r.state, 1), -20); // -15 for finishing, -5 for ending on I1
});

test("score is squares left over: 89 at the start", () => {
  assert.equal(colorScore(makeInitialState(), 1), 89);
});

// -------------------- Skips, resigning, game over --------------------

/** Let the game move past colours that are out, as the app does. */
function advance(s: GameState): GameState {
  for (let step = autoStep(s); step; step = autoStep(s)) s = step.state;
  return s;
}

test("skipTurn advances and counts the skip for that colour only", () => {
  const s = skipTurn(makeInitialState());
  assert.equal(s.current, 2);
  assert.deepEqual(s.skips, { 1: 1, 2: 0, 3: 0, 4: 0 });
  assert.equal(s.passed[1], false);
});

test("a second skip in a row puts the colour out, even if others played in between", () => {
  let s = skipTurn(makeInitialState()); // Blue
  const r = placePiece(s, "I1", I1, 0, 19); // Yellow's corner
  assert.ok(r.ok);
  assert.equal(r.state.skips[1], 1, "Yellow's move doesn't clear Blue's skip");
  s = skipTurn({ ...r.state, current: 1 }); // Blue again
  assert.equal(s.passed[1], true);
  assert.equal(s.current, 2);
  assert.equal(isGameOver(s), false, "the others play on");
});

test("placing a piece resets the colour's own skips", () => {
  const skipped = skipTurn(makeInitialState());
  const r = placePiece({ ...skipped, current: 1 }, "I1", I1, 19, 0); // Blue's corner
  assert.ok(r.ok);
  assert.equal(r.state.skips[1], 0);
  const s = skipTurn({ ...r.state, current: 1 });
  assert.equal(s.passed[1], false, "one skip after placing is not two in a row");
});

test("resign takes the colour out", () => {
  const s = resign(makeInitialState());
  assert.equal(s.passed[1], true);
  assert.equal(s.current, 2);
});

test("game is over when every colour is out", () => {
  assert.equal(isGameOver(makeInitialState()), false);
  assert.equal(isGameOver(withOut([1, 2, 3, 4])), true);
});

test("with four colours in, everyone skipping ends the game after two full rounds", () => {
  let s = makeInitialState();
  for (let i = 0; i < 7; i++) s = skipTurn(s);
  assert.equal(isGameOver(s), false);
  s = skipTurn(s);
  assert.equal(isGameOver(s), true);
});

test("the last colour left gets another turn after one skip; a second ends the game", () => {
  let s = advance(skipTurn(withOut([2, 3, 4])));
  assert.equal(isGameOver(s), false);
  assert.equal(s.current, 1);
  s = skipTurn(s);
  assert.equal(isGameOver(s), true);
});

test("other colours being knocked out doesn't cut off a colour that skipped once", () => {
  let s = resign(makeInitialState()); // Blue out
  s = skipTurn(s); // Yellow times out
  s = resign(s); // Red out
  s = resign(s); // Green out
  s = advance(s);
  assert.equal(isGameOver(s), false);
  assert.equal(s.current, 2);
});

// -------------------- autoStep --------------------

test("autoStep moves past a colour that is out", () => {
  const step = autoStep(withOut([1]));
  assert.equal(step?.kind, "advance");
  assert.equal(step?.state.current, 2);
});

test("autoStep knocks out a colour with no legal move", () => {
  const s = makeInitialState();
  s.board[19][0] = 2; // someone else is on Blue's corner, so Blue can't start
  const step = autoStep(s);
  assert.equal(step?.kind, "knockout");
  assert.ok(step?.kind === "knockout" && step.color === 1);
  assert.equal(step?.state.passed[1], true);
});

test("autoStep does nothing when the colour can move or the game is over", () => {
  assert.equal(autoStep(makeInitialState()), null);
  assert.equal(autoStep(withOut([1, 2, 3, 4])), null);
});

test("hasAnyLegalMove finds the opening move", () => {
  const s = makeInitialState();
  assert.equal(hasAnyLegalMove(s.board, 1, s.remaining[1], true), true);
});

// -------------------- Serialization --------------------

test("state survives a round trip through JSON", () => {
  const r = placePiece(makeInitialState(), "V3", PIECE_BY_ID.V3.shape, 18, 0);
  assert.ok(r.ok);
  const s = skipTurn(r.state); // so the skip counts aren't all zero
  const back = deserializeState(JSON.parse(JSON.stringify(serializeState(s))));
  assert.deepEqual(back, s);
});

// -------------------- Player colours --------------------

test("resolveColors: no picks gives the defaults", () => {
  assert.deepEqual(resolveColors({}), DEFAULT_COLOR_HEX);
});

test("resolveColors: each player's picks go on their own colours in turn order", () => {
  const c = resolveColors({ A: ["#7c3aed", "#ea580c"], B: ["#0d9488", "#e11d48"] });
  assert.equal(c[1], "#7c3aed"); // A's first colour
  assert.equal(c[3], "#ea580c"); // A's second colour
  assert.equal(c[2], "#0d9488"); // B's first colour
  assert.equal(c[4], "#e11d48"); // B's second colour
});

test("resolveColors: when B picks A's colour, B falls back to its default", () => {
  const c = resolveColors({ A: ["#7c3aed", "#ea580c"], B: ["#7c3aed", "#e11d48"] });
  assert.equal(c[1], "#7c3aed");
  assert.equal(c[2], DEFAULT_COLOR_HEX[2]);
});

test("resolveColors: a near-identical shade also counts as a clash", () => {
  const c = resolveColors({ A: ["#2563eb", "#dc2626"], B: ["#2a65ea", "#16a34a"] });
  assert.equal(c[2], DEFAULT_COLOR_HEX[2]);
});

test("resolveColors: when B's default is taken too, B gets a free default", () => {
  // A took yellow (B's default first colour); B also picked yellow.
  const c = resolveColors({ A: ["#eab308", "#dc2626"], B: ["#eab308", "#16a34a"] });
  const all = [c[1], c[2], c[3], c[4]];
  assert.equal(new Set(all).size, 4);
  assert.equal(c[2], DEFAULT_COLOR_HEX[1]); // blue was free
});

test("resolveColors: a player's two picks can't clash with each other either", () => {
  const c = resolveColors({ A: ["#7c3aed", "#7c3aed"] });
  assert.equal(c[1], "#7c3aed");
  assert.equal(c[3], DEFAULT_COLOR_HEX[3]);
});

test("colorNames: defaults get plain names", () => {
  assert.deepEqual(colorNames(DEFAULT_COLOR_HEX), { 1: "Blue", 2: "Yellow", 3: "Red", 4: "Green" });
});

test("colorNames: shades of a colour are just that colour", () => {
  const n = colorNames({ 1: "#731014", 2: "#e8c67c", 3: "#de3955", 4: "#2ea3e0" });
  assert.deepEqual(n, { 1: "Red", 2: "Yellow", 3: "Pink", 4: "Blue" });
});

test("colorNames: two colours with the same plain name keep fuller names", () => {
  const n = colorNames({ 1: "#2563eb", 2: "#eab308", 3: "#dc2626", 4: "#2ea3e0" });
  assert.equal(n[1], "Blue");
  assert.equal(n[4], "Bright Sky Blue");
  assert.equal(n[3], "Red");
});
