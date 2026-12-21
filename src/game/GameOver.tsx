import React, { useMemo } from "react";
import type { ColorId, GameState, PlayerId } from "../games/blokus/engine";
import { BOARD_SIZE, COLORS_FOR, PIECES, PIECE_BY_ID, colorScore, shapeSize, teamScore } from "../games/blokus/engine";
import { SKY, Sky, display } from "../shared/theme";

export type Outcome = "win" | "lose" | "tie" | "forfeit";
/** none: nobody has asked; asked: I asked; offered: they asked; gone: they left or said no. */
export type RematchState = "none" | "asked" | "offered" | "gone";

const other = (p: PlayerId): PlayerId => (p === "A" ? "B" : "A");

function squaresLeft(state: GameState, c: ColorId): number {
  let n = 0;
  for (const id of state.remaining[c]) n += shapeSize(PIECE_BY_ID[id].shape);
  return n;
}

const placed = (state: GameState, c: ColorId) => PIECES.length - state.remaining[c].size;
const points = (n: number) => `${n} point${Math.abs(n) === 1 ? "" : "s"}`;

function duration(startedAt: number | null): string | null {
  if (!startedAt) return null;
  const mins = Math.round((Date.now() - startedAt) / 60_000);
  return mins < 1 ? "under a minute" : `${mins} min`;
}

interface Highlight { icon: string; bg: string; title: string; text: string }

function highlights(state: GameState, me: PlayerId, names: Record<ColorId, string>, mine: boolean): Highlight[] {
  const out: Highlight[] = [];
  const order = [...COLORS_FOR[me], ...COLORS_FOR[other(me)]];
  for (const c of order) {
    if (state.finished[c]) {
      const bonus = state.lastPlacedWasMonomino[c] ? "−20 with the single square last" : "−15 bonus";
      out.push({ icon: "★", bg: "#F2B830", title: `${names[c].toUpperCase()} CLEARED OUT`, text: `Every piece placed: ${bonus}` });
    }
  }
  for (const c of order) {
    if (state.passed[c] && !state.finished[c]) {
      const n = state.remaining[c].size;
      out.push({ icon: "×", bg: "#B3B6F6", title: `${names[c].toUpperCase()} GOT STUCK`, text: `Out of moves with ${n} piece${n === 1 ? "" : "s"} left` });
    }
  }
  // Fill up with the best showing from this player's side.
  if (out.length < 3 && mine) {
    const best = [...COLORS_FOR[me]].sort((a, b) => placed(state, b) - placed(state, a))[0];
    if (!state.finished[best] && placed(state, best) > 0) {
      out.push({ icon: String(placed(state, best)), bg: "#F1B9D3", title: "YOUR BEST", text: `${names[best]} placed ${placed(state, best)} of ${PIECES.length} pieces` });
    }
  }
  return out.slice(0, 3);
}

/** One block per square still in hand: the shorter tower wins. */
const Tower: React.FC<{ state: GameState; player: PlayerId; colorHex: Record<ColorId, string>; width: number; grow?: boolean }> = ({ state, player, colorHex, width, grow }) => {
  const blocks = COLORS_FOR[player].flatMap((c) => Array<string>(squaresLeft(state, c)).fill(colorHex[c]));
  const size = blocks.length > 100 ? 7 : blocks.length > 50 ? 9 : 12;
  return (
    <div
      aria-hidden
      className={grow ? "bib-rise" : undefined}
      style={{ display: "flex", flexWrap: "wrap-reverse", alignContent: "flex-start", justifyContent: "center", gap: 2, width, transformOrigin: "bottom" }}
    >
      {blocks.map((hex, i) => <span key={i} style={{ width: size, height: size, background: hex }} />)}
    </div>
  );
};

const MiniBoard: React.FC<{ state: GameState; colorHex: Record<ColorId, string>; flip: boolean }> = ({ state, colorHex, flip }) => (
  <div
    role="img"
    aria-label="The final board"
    style={{ display: "grid", gridTemplateColumns: `repeat(${BOARD_SIZE}, 1fr)`, gap: 1, background: "#CFC7EE", border: `4px solid ${SKY.ink}`, transform: flip ? "rotate(180deg)" : undefined }}
  >
    {state.board.flatMap((row, r) => row.map((cell, c) => (
      <span key={`${r}-${c}`} style={{ aspectRatio: "1", background: cell ? colorHex[cell] : "#FFFBF5" }} />
    )))}
  </div>
);

// Pieces falling from the top of a winner's screen, in both teams' colours.
const CONFETTI_SHAPES: [number, number[]][] = [[2, [1, 1, 1, 1]], [3, [1, 1, 1, 0, 1, 0]], [1, [1, 1, 1]], [2, [1, 0, 1, 1]], [3, [1, 1, 1]], [2, [1, 1, 0, 1, 0, 1]]];
const Confetti: React.FC<{ colors: string[] }> = ({ colors }) => {
  const pieces = useMemo(() => Array.from({ length: 16 }, (_, i) => {
    const [cols, mask] = CONFETTI_SHAPES[i % CONFETTI_SHAPES.length];
    return {
      cols, mask, hex: colors[i % colors.length],
      left: 3 + Math.random() * 92, size: 10 + Math.round(Math.random() * 8),
      dur: 6 + Math.random() * 5, delay: -Math.random() * 10,
    };
  }), [colors]);
  return (
    <>
      {pieces.map((p, i) => (
        <div
          key={i}
          aria-hidden
          className="bib-fall"
          style={{ position: "fixed", top: 0, left: `${p.left}%`, display: "grid", gridTemplateColumns: `repeat(${p.cols}, ${p.size}px)`, gap: 2, animation: `bib-fall ${p.dur}s linear ${p.delay}s infinite`, pointerEvents: "none" }}
        >
          {p.mask.map((m, j) => <span key={j} style={{ height: p.size, background: m ? p.hex : "transparent" }} />)}
        </div>
      ))}
    </>
  );
};

const button = (bg: string, fg: string, border: string, size: number, height: number, shadow?: string): React.CSSProperties => ({
  ...display(size), width: "100%", height, border: `2px solid ${border}`, borderRadius: 4, background: bg, color: fg,
  boxShadow: shadow ? `0 5px 0 ${shadow}` : "none", cursor: "pointer",
});

export const GameOverScreen: React.FC<{
  outcome: Outcome;
  state: GameState;
  me: PlayerId;
  myName: string;
  oppName: string;
  colorHex: Record<ColorId, string>;
  names: Record<ColorId, string>;
  flipBoard: boolean;
  startedAt: number | null;
  rematch: RematchState;
  onRematch: () => void;
  onFindNew: () => void;
  onBackToLobby: () => void;
  onViewBoard: () => void;
}> = ({ outcome, state, me, myName, oppName, colorHex, names, flipBoard, startedAt, rematch, onRematch, onFindNew, onBackToLobby, onViewBoard }) => {
  const opp = other(me);
  const myScore = teamScore(state, me);
  const oppScore = teamScore(state, opp);
  const margin = Math.abs(oppScore - myScore);
  const oppLabel = oppName || "Your opponent";
  const minutes = duration(startedAt);
  const dusk = outcome === "lose";

  // ── Rematch controls, shared by every ending ────────────────────────────
  const rematchLabel = outcome === "lose" ? "DOUBLE OR NOTHING" : outcome === "tie" ? "SETTLE THE DRAW" : "REMATCH";
  const status = rematch === "offered"
    ? { dot: "#3FA25E", ring: "#CDEFD8", text: `${oppLabel} wants a rematch` }
    : rematch === "gone"
    ? { dot: "#9A91CF", ring: "#E3DEF7", text: `${oppLabel} has left` }
    : rematch === "asked"
    ? { dot: "#F2B830", ring: "#FBE7B5", text: `Asked ${oppLabel} for a rematch…` }
    : null;

  const actions = (onDark: boolean) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, width: "100%" }}>
      {status && outcome !== "forfeit" && (
        <div role="status" style={{ background: SKY.cream, color: SKY.ink, border: `2px solid ${SKY.ink}`, borderRadius: 6, padding: "12px 14px", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ width: 12, height: 12, borderRadius: "50%", background: status.dot, flex: "none", boxShadow: `0 0 0 4px ${status.ring}` }} />
          <span style={{ fontWeight: 700 }}>{status.text}</span>
        </div>
      )}
      {outcome === "forfeit" || rematch === "gone" ? (
        <button onClick={onFindNew} style={button(SKY.pink, SKY.ink, SKY.ink, 26, 62, SKY.ink)}>FIND A NEW GAME</button>
      ) : (
        <>
          <button onClick={onRematch} disabled={rematch === "asked"} style={{ ...button(SKY.pink, SKY.ink, SKY.ink, 26, 62, SKY.ink), opacity: rematch === "asked" ? 0.6 : 1, cursor: rematch === "asked" ? "default" : "pointer" }}>
            {rematch === "asked" ? "WAITING…" : rematchLabel}
          </button>
          <span style={{ fontSize: 12, textAlign: "center", marginTop: -4 }}>Same time limit · you swap sides</span>
        </>
      )}
      <button onClick={onBackToLobby} style={onDark ? button("transparent", SKY.cream, SKY.cream, 20, 50) : button(SKY.cream, SKY.ink, SKY.ink, 20, 50, SKY.ink)}>BACK TO LOBBY</button>
      {outcome !== "forfeit" && (
        <button onClick={onViewBoard} style={{ background: "none", border: "none", color: "inherit", font: "inherit", fontWeight: 700, textDecoration: "underline", cursor: "pointer" }}>Look at the board</button>
      )}
    </div>
  );

  const colourRows = (player: PlayerId, muted: string) => COLORS_FOR[player].map((c) => (
    <div key={c} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
      <span style={{ width: 14, height: 14, background: colorHex[c], border: `2px solid ${SKY.ink}`, flex: "none" }} />
      <span style={{ fontWeight: 700 }}>{names[c]}</span>
      <span style={{ marginLeft: "auto", color: muted, whiteSpace: "nowrap" }}>
        {state.finished[c] ? `all placed ★ ${colorScore(state, c)}` : `${squaresLeft(state, c)} left`}
      </span>
    </div>
  ));

  const finalBoard = (
    <div>
      <div aria-hidden style={{ height: 12, background: SKY.ink, borderRadius: "4px 4px 0 0" }} />
      <div style={{ background: SKY.panel, color: SKY.cream, padding: 16, borderRadius: "0 0 6px 6px", display: "flex", flexDirection: "column", gap: 10 }}>
        <span style={display(20)}>FINAL BOARD</span>
        <MiniBoard state={state} colorHex={colorHex} flip={flipBoard} />
        <span style={{ fontSize: 12, color: "#D6D0F5" }}>
          {state.history.length} piece{state.history.length === 1 ? "" : "s"} placed{minutes ? ` · ${minutes}` : ""}
        </span>
      </div>
    </div>
  );

  const wrap = (body: React.ReactNode) => (
    <div role="dialog" aria-modal="true" aria-label="Game over" style={{ position: "fixed", inset: 0, zIndex: 100, overflowY: "auto" }}>
      <style>{`
        @keyframes bib-fall { 0% { transform: translateY(-140px) rotate(0deg) } 100% { transform: translateY(110vh) rotate(260deg) } }
        @keyframes bib-pop { 0% { transform: scale(.6) rotate(-4deg); opacity: 0 } 60% { transform: scale(1.06) rotate(-4deg); opacity: 1 } 100% { transform: scale(1) rotate(-4deg) } }
        @keyframes bib-rise { from { transform: scaleY(0) } to { transform: scaleY(1) } }
        .bib-rise { animation: bib-rise .9s cubic-bezier(.2,.8,.2,1) both }
        @media (prefers-reduced-motion: reduce) { .bib-fall { display: none } .bib-rise, .bib-pop { animation: none !important } }
      `}</style>
      <Sky dusk={dusk}>{body}</Sky>
    </div>
  );

  // ── Win ─────────────────────────────────────────────────────────────────
  if (outcome === "win") {
    const hl = highlights(state, me, names, true);
    const card = (player: PlayerId, winner: boolean) => (
      <div style={{ flex: "1 1 260px", background: SKY.cream, border: `2px solid ${SKY.ink}`, borderRadius: 6, boxShadow: `6px 6px 0 ${SKY.panel}`, padding: 18, display: "flex", gap: 14, position: "relative", minWidth: 0 }}>
        {winner && (
          <div aria-label="Winner" style={{ position: "absolute", top: -22, left: 18, display: "grid", gridTemplateColumns: "repeat(5, 10px)", gap: 2 }}>
            {[1, 0, 1, 0, 1, 1, 1, 1, 1, 1].map((on, i) => <span key={i} style={{ height: 10, background: on ? "#F2B830" : "transparent" }} />)}
          </div>
        )}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
          <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{player === me ? `You (${myName || "Player " + me})` : oppLabel}</span>
          <span style={{ ...display(64), lineHeight: 0.95 }}>{teamScore(state, player)}</span>
          <span style={{ fontSize: 12, color: SKY.muted }}>points</span>
          {colourRows(player, SKY.muted)}
        </div>
        <div style={{ alignSelf: "flex-end" }}><Tower state={state} player={player} colorHex={colorHex} width={100} grow /></div>
      </div>
    );
    return wrap(
      <>
        <Confetti colors={[...COLORS_FOR[me].map((c) => colorHex[c]), ...COLORS_FOR[opp].map((c) => colorHex[c]), SKY.cream, SKY.pink]} />
        <main style={{ maxWidth: 1140, margin: "0 auto", padding: "40px clamp(16px, 4vw, 32px) 60px", display: "flex", flexWrap: "wrap", gap: 40, alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 520px", minWidth: 0, display: "flex", flexDirection: "column", gap: 26 }}>
            <div>
              <div className="bib-pop" style={{ display: "inline-block", padding: "6px 14px", background: SKY.pink, border: `2px solid ${SKY.ink}`, boxShadow: `3px 3px 0 ${SKY.ink}`, ...display(20), transform: "rotate(-4deg)", animation: "bib-pop .5s ease-out both" }}>GAME OVER</div>
              <h1 style={{ ...display(150), fontSize: "clamp(72px, 14vw, 150px)", lineHeight: 0.9, margin: "14px 0 0", color: SKY.cream, textShadow: `7px 7px 0 ${SKY.panel}` }}>YOU WIN!</h1>
              <p style={{ margin: "14px 0 0", fontSize: 17, fontWeight: 700 }}>
                You beat {oppLabel} by <span style={{ background: SKY.cream, padding: "0 6px", border: `2px solid ${SKY.ink}` }}>{points(margin)}</span>. Lowest score wins.
              </p>
            </div>
            <section aria-label="Final scores" style={{ display: "flex", flexWrap: "wrap", gap: 28, marginTop: 10 }}>
              {card(me, true)}
              {card(opp, false)}
            </section>
            {hl.length > 0 && (
              <section aria-label="Highlights" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                {hl.map((h) => (
                  <div key={h.title} style={{ display: "flex", background: SKY.panel, color: SKY.cream, borderRadius: 6, overflow: "hidden" }}>
                    <div style={{ width: 54, flex: "none", background: h.bg, borderRight: `3px dashed ${SKY.ink}`, display: "flex", alignItems: "center", justifyContent: "center", ...display(22), color: SKY.ink }}>{h.icon}</div>
                    <div style={{ padding: "10px 12px", display: "flex", flexDirection: "column", gap: 2 }}>
                      <span style={display(18)}>{h.title}</span>
                      <span style={{ fontSize: 12, color: "#D6D0F5" }}>{h.text}</span>
                    </div>
                  </div>
                ))}
              </section>
            )}
          </div>
          <aside style={{ flex: "1 1 320px", maxWidth: 400, display: "flex", flexDirection: "column", gap: 18, margin: "0 auto" }}>
            {finalBoard}
            {actions(false)}
          </aside>
        </main>
      </>
    );
  }

  // ── Lose ────────────────────────────────────────────────────────────────
  if (outcome === "lose") {
    const hl = highlights(state, me, names, true).filter((h) => h.title === "YOUR BEST" || h.bg === "#F2B830").slice(0, 2);
    const side = (player: PlayerId) => (
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <span style={{ ...display(56), lineHeight: 1 }}>{teamScore(state, player)}</span>
        <Tower state={state} player={player} colorHex={colorHex} width={150} grow />
      </div>
    );
    const label = (player: PlayerId) => (
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
        <span style={{ fontWeight: 700, display: "flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
          {player === opp && <span style={{ fontSize: 11, background: "#F2B830", border: `2px solid ${SKY.ink}`, padding: "0 6px" }}>WINNER</span>}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{player === me ? "You" : oppLabel}</span>
        </span>
        <div style={{ display: "flex", flexDirection: "column", gap: 4, width: "100%", maxWidth: 200 }}>{colourRows(player, SKY.muted)}</div>
      </div>
    );
    return wrap(
      <main style={{ maxWidth: 900, margin: "0 auto", padding: "48px clamp(16px, 4vw, 32px) 60px", display: "flex", flexDirection: "column", alignItems: "center", gap: 28, textAlign: "center" }}>
        <div>
          <span style={{ ...display(20), letterSpacing: "0.08em", color: "#D6D0F5" }}>GAME OVER</span>
          <h1 style={{ ...display(120), fontSize: "clamp(64px, 12vw, 120px)", lineHeight: 0.9, margin: "6px 0 0", color: SKY.cream, textShadow: "6px 6px 0 #2C2270" }}>{oppLabel.toUpperCase()} WINS</h1>
          <p style={{ margin: "14px 0 0", fontSize: 17, fontWeight: 700 }}>
            {margin <= 5 ? "So close: just " : "They won by "}
            <span style={{ background: SKY.cream, color: SKY.ink, padding: "0 6px" }}>{points(margin)}</span>
            {margin <= 5 ? " in it." : "."}
          </p>
        </div>
        <section aria-label="Final scores" style={{ width: "100%", maxWidth: 680, background: SKY.cream, color: SKY.ink, border: `2px solid ${SKY.ink}`, borderRadius: 6, boxShadow: "6px 6px 0 #2C2270", padding: "24px clamp(14px, 4vw, 28px) 0" }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 16 }}>
            {side(me)}
            <span style={{ ...display(28), color: "#9A91CF", alignSelf: "center" }}>VS</span>
            {side(opp)}
          </div>
          <div style={{ height: 6, background: SKY.ink, margin: "0 calc(-1 * clamp(14px, 4vw, 28px))" }} />
          <div style={{ display: "flex", gap: 16, padding: "12px 0 16px" }}>
            {label(me)}
            <span style={{ width: 28, flex: "none" }} />
            {label(opp)}
          </div>
        </section>
        {hl.length > 0 && (
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            {hl.map((h) => (
              <span key={h.title} style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: "8px 12px", background: SKY.panel, borderRadius: 4, fontSize: 13 }}>
                <b style={display(16)}>{h.title}</b> {h.text}
              </span>
            ))}
          </div>
        )}
        <div style={{ width: "100%", maxWidth: 360 }}>{actions(true)}</div>
      </main>
    );
  }

  // ── Tie ─────────────────────────────────────────────────────────────────
  if (outcome === "tie") {
    return wrap(
      <main style={{ maxWidth: 560, margin: "0 auto", padding: "56px clamp(16px, 4vw, 32px) 60px" }}>
        <section style={{ background: SKY.cream, border: `2px solid ${SKY.ink}`, borderRadius: 6, boxShadow: `8px 8px 0 ${SKY.panel}`, padding: "clamp(20px, 5vw, 32px)", display: "flex", flexDirection: "column", alignItems: "center", gap: 18, textAlign: "center" }}>
          <span style={{ ...display(18), letterSpacing: "0.08em", color: SKY.muted }}>GAME OVER</span>
          <h1 style={{ ...display(88), fontSize: "clamp(56px, 13vw, 88px)", lineHeight: 0.9, margin: 0 }}>STALEMATE</h1>
          <p style={{ margin: 0, fontWeight: 700 }}>You and {oppLabel} both finished on {points(myScore)}.</p>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 40, borderBottom: `6px solid ${SKY.ink}`, width: "100%", justifyContent: "center" }}>
            {[me, opp].map((p) => (
              <div key={p} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, paddingBottom: 6 }}>
                <span style={{ ...display(40), lineHeight: 1 }}>{teamScore(state, p)}</span>
                <Tower state={state} player={p} colorHex={colorHex} width={96} grow />
                <span style={{ fontWeight: 700 }}>{p === me ? "You" : oppLabel}</span>
              </div>
            ))}
          </div>
          <p style={{ margin: 0, fontSize: 13, color: SKY.muted }}>Settle it?</p>
          {actions(false)}
        </section>
      </main>
    );
  }

  // ── Opponent left mid-game ──────────────────────────────────────────────
  const standing = myScore < oppScore ? `You were ahead ${myScore} to ${oppScore} when they left.`
    : myScore > oppScore ? `They were ahead ${oppScore} to ${myScore}, but they left.`
    : `It was level at ${myScore} each when they left.`;
  return wrap(
    <main style={{ maxWidth: 560, margin: "0 auto", padding: "56px clamp(16px, 4vw, 32px) 60px" }}>
      <div aria-hidden style={{ height: 14, background: SKY.ink, borderRadius: "4px 4px 0 0" }} />
      <section style={{ background: SKY.panel, color: SKY.cream, borderRadius: "0 0 6px 6px", boxShadow: `8px 8px 0 ${SKY.ink}`, padding: "clamp(20px, 5vw, 32px)", display: "flex", flexDirection: "column", alignItems: "center", gap: 18, textAlign: "center" }}>
        <div aria-hidden style={{ display: "grid", gridTemplateColumns: "repeat(4, 18px)", gap: 3 }}>
          {[1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0, 1].map((on, i) => <span key={i} style={{ height: 18, background: on ? SKY.pink : "transparent" }} />)}
        </div>
        <h1 style={{ ...display(72), fontSize: "clamp(48px, 11vw, 72px)", lineHeight: 0.9, margin: 0 }}>{oppLabel.toUpperCase()} LEFT<br />THE TABLE</h1>
        <p style={{ margin: 0, fontWeight: 700 }}>They didn't come back within 60 seconds.</p>
        <div style={{ background: SKY.cream, color: SKY.ink, border: `2px solid ${SKY.ink}`, borderRadius: 4, padding: "12px 18px" }}>
          <span style={display(24)}>YOU WIN BY FORFEIT</span>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: "#D6D0F5" }}>{standing}</p>
        {actions(true)}
      </section>
    </main>
  );
};
