import React from "react";
import type { Shape } from "../games/blokus/engine";

export const ShapePreview: React.FC<{
  shape: Shape;
  color: string;
  cellPx: number;
  muted?: boolean;
}> = ({ shape, color, cellPx, muted }) => (
  <div
    style={{
      display: "grid",
      gridTemplateColumns: `repeat(${shape[0].length}, ${cellPx}px)`,
      gridTemplateRows: `repeat(${shape.length}, ${cellPx}px)`,
      gap: 1,
    }}
  >
    {shape.flatMap((row, r) =>
      row.map((v, c) => (
        <div
          key={`${r}-${c}`}
          style={{
            width: cellPx,
            height: cellPx,
            background: v ? (muted ? "#cbd5e1" : color) : "transparent",
            border: v ? "1px solid rgba(0,0,0,0.1)" : "none",
          }}
        />
      ))
    )}
  </div>
);

export const GameMessage: React.FC<{ message: string }> = ({ message }) => {
  const isError = /illegal|cannot|must|off the board|overlaps/i.test(message);
  const isSuccess = /reconnected/i.test(message);
  const isWarning = /disconnected|reconnecting|resigned|no legal moves|skipped/i.test(message);

  const accent = isError ? "#D9483F" : isSuccess ? "#3FA25E" : isWarning ? "#F2B830" : "#6A5FC2";

  return (
    <div
      role="status"
      style={{
        marginTop: 8,
        padding: "10px 14px",
        background: "#FFF4E6",
        border: "2px solid #1E1546",
        borderLeft: `10px solid ${accent}`,
        borderRadius: 4,
        color: "#1E1546",
        fontSize: 13,
        fontWeight: 700,
      }}
    >
      {message}
    </div>
  );
};

export const Spinner: React.FC = () => (
  <div
    style={{
      width: 16,
      height: 16,
      border: "2px solid rgba(249,168,212,0.3)",
      borderTopColor: "#f9a8d4",
      borderRadius: "50%",
      animation: "spin 0.8s linear infinite",
      flexShrink: 0,
    }}
  >
    <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
  </div>
);

export function btn(variant: "primary" | "warn" | "ghost" = "primary"): React.CSSProperties {
  // Buttons sit on the indigo turn panel or on cream cards.
  const base: React.CSSProperties = {
    padding: "7px 12px",
    borderRadius: 4,
    border: "2px solid #1E1546",
    background: "#FFF4E6",
    color: "#1E1546",
    cursor: "pointer",
    fontSize: 13,
    fontWeight: 700,
    fontFamily: "inherit",
  };
  if (variant === "warn") {
    base.background = "#E8739A";
  } else if (variant === "ghost") {
    base.background = "transparent";
    base.border = "2px solid transparent";
  }
  return base;
}
