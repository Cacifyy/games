import React from "react";

// -------------------- Theme --------------------

export const SKY = {
  sky: "#7E88E8",
  band1: "#A79DEB",
  band2: "#C4A3E4",
  band3: "#E7B2D2",
  cream: "#FFF4E6",
  ink: "#1E1546",
  panel: "#3B2F8A",
  mid: "#6A5FC2",
  pink: "#E8739A",
  muted: "#4F4589",
};
export const DISPLAY = "Anton, Impact, 'Arial Narrow', sans-serif";
export const BODY = "'Space Mono', ui-monospace, Menlo, monospace";

export const display = (size: number): React.CSSProperties => ({
  fontFamily: DISPLAY,
  fontWeight: 400,
  fontSize: size,
  letterSpacing: "0.03em",
  lineHeight: 1,
});

export const bigButton = (bg: string, fg: string, shadow: string, enabled = true): React.CSSProperties => ({
  ...display(24),
  height: 58,
  padding: "0 20px",
  border: `2px solid ${SKY.ink}`,
  borderRadius: 4,
  background: enabled ? bg : "#9A91CF",
  color: enabled ? fg : "#5B5394",
  boxShadow: enabled ? `0 4px 0 ${shadow}` : "none",
  cursor: enabled ? "pointer" : "not-allowed",
});

export const chip = (selected: boolean): React.CSSProperties => ({
  font: "inherit",
  border: `2px solid ${selected ? SKY.cream : SKY.mid}`,
  background: selected ? SKY.cream : "transparent",
  color: selected ? SKY.ink : SKY.cream,
  borderRadius: 4,
  cursor: "pointer",
});

export const linkButton: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  font: "inherit",
  fontWeight: 700,
  textDecoration: "underline",
  cursor: "pointer",
};

// Evening version of the sky, used after a loss.
const DUSK = { sky: "#5D63C6", band1: "#7E74CC", band2: "#9A7FC7", band3: "#C98FB4", cloud1: "#7C82D8", cloud2: "#8F86D6" };

/** The sky background with horizon bands and drifting block "clouds". */
export const Sky: React.FC<{ children: React.ReactNode; dusk?: boolean }> = ({ children, dusk }) => (
  <div
    style={{
      position: "relative",
      overflow: "hidden",
      minHeight: "100vh",
      background: dusk ? DUSK.sky : SKY.sky,
      color: dusk ? SKY.cream : SKY.ink,
      fontFamily: BODY,
      fontSize: 14,
    }}
  >
    <style>{`
      @keyframes bib-drift { from { transform: translateX(0) } to { transform: translateX(24px) } }
      @media (prefers-reduced-motion: reduce) { .bib-drift { animation: none !important } }
      .bib-root input::placeholder { color: #9A91CF }
      .bib-root button:focus-visible, .bib-root input:focus-visible { outline: 3px solid ${SKY.cream}; outline-offset: 2px }
    `}</style>
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 300, background: dusk ? DUSK.band1 : SKY.band1 }} />
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 190, background: dusk ? DUSK.band2 : SKY.band2 }} />
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 90, background: dusk ? DUSK.band3 : SKY.band3 }} />
    <Cloud left="3%" top={110} cell={34} color={dusk ? DUSK.cloud1 : "#B3B6F6"} cols={3} cells={[1, 1, 1, 0, 1, 0]} seconds={9} />
    <Cloud right="3%" top={70} cell={28} color={dusk ? DUSK.cloud2 : "#F1B9D3"} cols={2} cells={[1, 0, 1, 1, 1, 0]} seconds={11} reverse />
    <div className="bib-root" style={{ position: "relative" }}>{children}</div>
  </div>
);

const Cloud: React.FC<{
  left?: string; right?: string; top: number; cell: number; color: string;
  cols: number; cells: number[]; seconds: number; reverse?: boolean;
}> = ({ left, right, top, cell, color, cols, cells, seconds, reverse }) => (
  <div
    aria-hidden
    className="bib-drift"
    style={{
      position: "absolute", left, right, top,
      display: "grid", gridTemplateColumns: `repeat(${cols}, ${cell}px)`, gap: 3,
      animation: `bib-drift ${seconds}s ease-in-out infinite ${reverse ? "alternate-reverse" : "alternate"}`,
    }}
  >
    {cells.map((on, i) => <span key={i} style={{ height: cell, background: on ? color : "transparent" }} />)}
  </div>
);

