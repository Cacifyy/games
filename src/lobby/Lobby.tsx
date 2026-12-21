import React, { useEffect, useRef, useState } from "react";
import type { ColorPick, GameSettings } from "../games/blokus/engine";
import { DEFAULT_COLOR_HEX, PALETTE, PALETTE_NAMES } from "../games/blokus/engine";
import { TablesWatcher, type OpenTable } from "../socket";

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
const DISPLAY = "Anton, Impact, 'Arial Narrow', sans-serif";
const BODY = "'Space Mono', ui-monospace, Menlo, monospace";

const display = (size: number): React.CSSProperties => ({
  fontFamily: DISPLAY,
  fontWeight: 400,
  fontSize: size,
  letterSpacing: "0.03em",
  lineHeight: 1,
});

const bigButton = (bg: string, fg: string, shadow: string, enabled = true): React.CSSProperties => ({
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

const chip = (selected: boolean): React.CSSProperties => ({
  border: `2px solid ${selected ? SKY.cream : SKY.mid}`,
  background: selected ? SKY.cream : "transparent",
  color: selected ? SKY.ink : SKY.cream,
  borderRadius: 4,
  cursor: "pointer",
});

const linkButton: React.CSSProperties = {
  background: "none",
  border: "none",
  padding: 0,
  font: "inherit",
  fontWeight: 700,
  textDecoration: "underline",
  cursor: "pointer",
};

/** The sky background with horizon bands and drifting block "clouds". */
const Sky: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    style={{
      position: "relative",
      overflow: "hidden",
      minHeight: "100vh",
      background: SKY.sky,
      color: SKY.ink,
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
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 300, background: SKY.band1 }} />
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 190, background: SKY.band2 }} />
    <div aria-hidden style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 90, background: SKY.band3 }} />
    <Cloud left="3%" top={110} cell={34} color="#B3B6F6" cols={3} cells={[1, 1, 1, 0, 1, 0]} seconds={9} />
    <Cloud right="3%" top={70} cell={28} color="#F1B9D3" cols={2} cells={[1, 0, 1, 1, 1, 0]} seconds={11} reverse />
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

/** Indigo panel with the dark rail along the top. */
const Panel: React.FC<{ children: React.ReactNode; style?: React.CSSProperties; label?: string }> = ({ children, style, label }) => (
  <section aria-label={label} style={{ display: "flex", flexDirection: "column", minWidth: 0, ...style }}>
    <div aria-hidden style={{ height: 14, background: SKY.ink, borderRadius: "4px 4px 0 0", display: "flex", alignItems: "center", justifyContent: "center", gap: 40 }}>
      <span style={{ width: 54, height: 4, background: "#7FE3F0" }} />
      <span style={{ width: 54, height: 4, background: "#7FE3F0" }} />
    </div>
    <div style={{ flex: 1, background: SKY.panel, color: SKY.cream, padding: "clamp(16px, 4vw, 26px)", display: "flex", flexDirection: "column", gap: 22, borderRadius: "0 0 6px 6px" }}>
      {children}
    </div>
  </section>
);

const Squares: React.FC<{ colors: string[]; size?: number; columns?: number }> = ({ colors, size = 12, columns = 2 }) => (
  <span aria-hidden style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, ${size}px)`, gap: 2, flex: "none" }}>
    {colors.map((c, i) => <span key={i} style={{ height: size, background: c }} />)}
  </span>
);

const DEFAULT_SQUARES = [DEFAULT_COLOR_HEX[1], DEFAULT_COLOR_HEX[2], DEFAULT_COLOR_HEX[4], DEFAULT_COLOR_HEX[3]];

export function timeLabel(s: GameSettings): string {
  return s.mode === "timed" ? `${s.timerSeconds}S` : "∞";
}

function ageLabel(since: number, now: number): string {
  const mins = Math.floor((now - since) / 60_000);
  if (mins < 1) return "just now";
  return `${mins} min`;
}

// -------------------- Saved choices --------------------

type TimeChoice = "untimed" | "15" | "20" | "25" | "30" | "custom";
const PRESETS: { id: TimeChoice; label: string }[] = [
  { id: "untimed", label: "∞" },
  { id: "15", label: "15S" },
  { id: "20", label: "20S" },
  { id: "25", label: "25S" },
  { id: "30", label: "30S" },
  { id: "custom", label: "CUSTOM" },
];

interface Saved {
  name: string;
  time: TimeChoice;
  customSecs: number;
  colorMode: "default" | "custom";
  picks: ColorPick;
}

const SAVE_KEY = "bib_lobby";
const DEFAULT_SAVED: Saved = {
  name: "",
  time: "untimed",
  customSecs: 45,
  colorMode: "default",
  picks: [DEFAULT_COLOR_HEX[1], DEFAULT_COLOR_HEX[3]],
};

function loadSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return DEFAULT_SAVED;
    const s = { ...DEFAULT_SAVED, ...raw } as Saved;
    if (!PRESETS.some((p) => p.id === s.time)) s.time = "untimed";
    if (!(s.customSecs >= 5 && s.customSecs <= 90)) s.customSecs = 45;
    if (!Array.isArray(s.picks) || s.picks.length !== 2 || !s.picks.every((h) => PALETTE.includes(h) || Object.values(DEFAULT_COLOR_HEX).includes(h))) {
      s.picks = DEFAULT_SAVED.picks;
    }
    return s;
  } catch {
    return DEFAULT_SAVED;
  }
}

function settingsFor(s: Saved): GameSettings {
  if (s.time === "untimed") return { mode: "classic", timerSeconds: 20 };
  return { mode: "timed", timerSeconds: s.time === "custom" ? s.customSecs : Number(s.time) };
}

// -------------------- Home / waiting --------------------

export type WaitingKind = "matchmaking" | "private" | "joining";

export const LobbyPage: React.FC<{
  status: "idle" | "waiting";
  waitingKind: WaitingKind;
  waitingSettings: GameSettings;
  waitingPicks: ColorPick | null;
  myName: string;
  onFindGame: (name: string, settings: GameSettings, picks: ColorPick | null) => void;
  onCreateLobby: (name: string, settings: GameSettings, picks: ColorPick | null) => void;
  onJoinLobby: (name: string, code: string, picks: ColorPick | null, fromList?: boolean) => void;
  onCancel: () => void;
  lobbyCode: string | null;
  lobbyError: string | null;
  onClearError: () => void;
  wsUrl: string;
}> = (props) => {
  if (props.status === "waiting") {
    return (
      <Waiting
        kind={props.waitingKind}
        code={props.lobbyCode}
        settings={props.waitingSettings}
        picks={props.waitingPicks}
        name={props.myName}
        onCancel={props.onCancel}
      />
    );
  }
  return <Home {...props} />;
};

const Home: React.FC<React.ComponentProps<typeof LobbyPage>> = ({
  onFindGame, onCreateLobby, onJoinLobby, lobbyError, onClearError, wsUrl,
}) => {
  const [saved, setSaved] = useState<Saved>(loadSaved);
  const [slot, setSlot] = useState<0 | 1>(0);
  const [code, setCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromLink = params.get("join") ?? "";
    if (fromLink) {
      // Use the invite once; don't leave a stale code in the address bar.
      params.delete("join");
      const rest = params.toString();
      window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
    }
    return fromLink.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 6);
  });
  const [tables, setTables] = useState<OpenTable[] | null>(null);
  const [now, setNow] = useState(Date.now());
  const [needName, setNeedName] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const update = (patch: Partial<Saved>) => {
    setSaved((prev) => {
      const next = { ...prev, ...patch };
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  };

  useEffect(() => {
    const watcher = new TablesWatcher(wsUrl, setTables);
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => { watcher.close(); clearInterval(tick); };
  }, [wsUrl]);

  const name = saved.name.trim();
  const picks: ColorPick | null = saved.colorMode === "custom" ? saved.picks : null;
  const settings = settingsFor(saved);

  // Every way into a game needs a name; point at the box instead of failing.
  const withName = (go: () => void) => {
    onClearError();
    if (!name) {
      setNeedName(true);
      nameRef.current?.focus();
      return;
    }
    go();
  };

  const joinCode = () => withName(() => code.length === 6 && onJoinLobby(name, code, picks));

  return (
    <Sky>
      <header style={{ maxWidth: 1040, margin: "0 auto", padding: "22px 24px", display: "flex", justifyContent: "flex-end" }}>
        <a href="https://en.wikipedia.org/wiki/Blokus#Rules" target="_blank" rel="noreferrer" style={{ color: SKY.ink, fontWeight: 700 }}>How to play</a>
      </header>

      <main style={{ maxWidth: 1040, margin: "0 auto", padding: "8px clamp(12px, 4vw, 24px) 64px", display: "flex", flexDirection: "column", gap: 32 }}>
        {lobbyError && (
          <div role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "12px 16px", background: SKY.cream, border: `2px solid ${SKY.ink}`, borderLeft: `10px solid #D9483F`, borderRadius: 4, fontWeight: 700 }}>
            {lobbyError}
            <button onClick={onClearError} aria-label="Dismiss" style={{ ...linkButton, textDecoration: "none", fontSize: 20, lineHeight: 1 }}>×</button>
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 24, alignItems: "stretch" }}>
          <Panel label="Start a game" style={{ flex: "1 1 min(460px, 100%)" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <label htmlFor="bib-name" style={display(22)}>YOUR NAME</label>
              <input
                id="bib-name"
                ref={nameRef}
                autoFocus={!saved.name}
                value={saved.name}
                maxLength={24}
                placeholder="Type your name"
                aria-invalid={needName && !name}
                aria-describedby={needName && !name ? "bib-name-hint" : undefined}
                onChange={(e) => { update({ name: e.target.value }); setNeedName(false); }}
                onKeyDown={(e) => e.key === "Enter" && withName(() => onFindGame(name, settings, picks))}
                style={{ ...display(30), height: 60, padding: "0 16px", border: `2px solid ${needName && !name ? SKY.pink : SKY.ink}`, borderRadius: 4, background: SKY.cream, color: SKY.ink, outline: "none", minWidth: 0 }}
              />
              {needName && !name && (
                <span id="bib-name-hint" style={{ color: "#F7C6DA", fontWeight: 700, fontSize: 13 }}>Pick a name first so your opponent knows who you are.</span>
              )}
            </div>

            <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
              <legend style={{ padding: 0, marginBottom: 10, fontWeight: 700 }}>Time per move</legend>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(58px, 1fr))", gap: 6 }}>
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    aria-pressed={saved.time === p.id}
                    onClick={() => update({ time: p.id })}
                    style={{ ...chip(saved.time === p.id), ...display(17), height: 44, padding: 0, minWidth: 0 }}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {saved.time === "custom" && (
                <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "10px 12px", border: `2px solid ${SKY.mid}`, borderRadius: 4 }}>
                  <label htmlFor="bib-secs" style={{ fontSize: 13, fontWeight: 700, flex: "none" }}>Seconds</label>
                  <input
                    id="bib-secs"
                    type="range"
                    min={5}
                    max={90}
                    step={5}
                    value={saved.customSecs}
                    onChange={(e) => update({ customSecs: Number(e.target.value) })}
                    style={{ flex: 1, accentColor: SKY.pink, minWidth: 0 }}
                  />
                  <span style={{ ...display(24), width: 56, textAlign: "right" }}>{saved.customSecs}S</span>
                </div>
              )}
            </fieldset>

            <fieldset style={{ border: 0, margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10, minWidth: 0 }}>
              <legend style={{ padding: 0, marginBottom: 10, fontWeight: 700 }}>Colours</legend>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 6 }}>
                <button
                  aria-pressed={saved.colorMode === "default"}
                  onClick={() => update({ colorMode: "default" })}
                  style={{ ...chip(saved.colorMode === "default"), ...display(17), minHeight: 52, padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}
                >
                  <Squares colors={DEFAULT_SQUARES} />
                  DEFAULT COLOURS
                </button>
                <button
                  aria-pressed={saved.colorMode === "custom"}
                  onClick={() => update({ colorMode: "custom" })}
                  style={{ ...chip(saved.colorMode === "custom"), ...display(17), minHeight: 52, padding: "8px 12px", display: "flex", alignItems: "center", justifyContent: "center", gap: 10 }}
                >
                  <Squares colors={saved.picks} columns={1} />
                  PICK MY OWN
                </button>
              </div>
              {saved.colorMode === "custom" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: 12, border: `2px solid ${SKY.mid}`, borderRadius: 4 }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {(["First colour", "Second colour"] as const).map((label, i) => (
                      <button
                        key={label}
                        aria-pressed={slot === i}
                        onClick={() => setSlot(i as 0 | 1)}
                        style={{ display: "flex", alignItems: "center", gap: 8, height: 40, padding: "0 10px 0 6px", borderRadius: 4, border: `2px solid ${slot === i ? SKY.cream : SKY.mid}`, background: "transparent", color: SKY.cream, fontFamily: BODY, fontSize: 12, fontWeight: 700, cursor: "pointer" }}
                      >
                        <span aria-hidden style={{ width: 24, height: 24, background: saved.picks[i], border: `2px solid ${SKY.ink}` }} />
                        {label}
                      </button>
                    ))}
                  </div>
                  <div role="group" aria-label={`Colour for your ${slot === 0 ? "first" : "second"} colour`} style={{ display: "grid", gridTemplateColumns: "repeat(16, minmax(0, 1fr))", gap: 2, maxWidth: 448 }}>
                    {PALETTE.map((hex) => {
                      const selected = saved.picks[slot] === hex;
                      const label = PALETTE_NAMES[hex] ?? hex;
                      return (
                        <button
                          key={hex}
                          aria-label={label}
                          aria-pressed={selected}
                          title={label}
                          onClick={() => {
                            const next = [...saved.picks] as ColorPick;
                            next[slot] = hex;
                            update({ picks: next });
                            if (slot === 0) setSlot(1);
                          }}
                          style={{ aspectRatio: "1", padding: 0, border: `2px solid ${selected ? SKY.cream : "transparent"}`, borderRadius: 2, background: hex, cursor: "pointer", minWidth: 0 }}
                        />
                      );
                    })}
                  </div>
                  <span style={{ fontSize: 12, color: "#D6D0F5" }}>If your opponent's colours are too close to yours, theirs switch back to a default.</span>
                </div>
              )}
            </fieldset>

            <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
              <button onClick={() => withName(() => onFindGame(name, settings, picks))} style={{ ...bigButton(SKY.pink, SKY.ink, SKY.ink), ...display(26), height: 60 }}>
                ENTER MATCHMAKING
              </button>
              <button onClick={() => withName(() => onCreateLobby(name, settings, picks))} style={{ ...linkButton, alignSelf: "center", color: SKY.cream, fontSize: 13 }}>
                Private game instead: get a code for a friend
              </button>
            </div>
          </Panel>

          <section aria-label="Join your friend" style={{ flex: "1 1 min(340px, 100%)", minWidth: 0, alignSelf: "flex-start", background: SKY.cream, border: `2px solid ${SKY.ink}`, borderRadius: 6, boxShadow: `6px 6px 0 ${SKY.panel}`, padding: "clamp(16px, 4vw, 26px)", display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ ...display(36), margin: 0 }}>JOIN YOUR FRIEND</h2>
            <p style={{ margin: 0 }}>Type the code they sent you. Their time limit comes with it.</p>
            <label htmlFor="bib-code" style={{ fontWeight: 700, marginTop: 4 }}>Game code</label>
            <input
              id="bib-code"
              value={code}
              placeholder="CB1ABB"
              maxLength={6}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => { onClearError(); setCode(e.target.value.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 6)); }}
              onKeyDown={(e) => e.key === "Enter" && joinCode()}
              style={{ ...display(48), fontSize: "clamp(36px, 11vw, 48px)", letterSpacing: "0.2em", height: 80, width: "100%", padding: "0 12px", border: `2px solid ${SKY.ink}`, borderRadius: 4, background: "#fff", color: SKY.ink, textAlign: "center", minWidth: 0, outline: "none" }}
            />
            <button disabled={code.length !== 6} onClick={joinCode} style={{ ...bigButton(SKY.ink, SKY.cream, SKY.panel, code.length === 6), ...display(22), height: 56 }}>
              JOIN GAME
            </button>
          </section>
        </div>

        <section aria-labelledby="bib-open" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 id="bib-open" style={{ ...display(26), margin: 0, color: SKY.cream, textShadow: `3px 3px 0 ${SKY.panel}` }}>OPEN TABLES</h2>
          <div style={{ background: SKY.cream, border: `2px solid ${SKY.ink}`, borderRadius: 6, overflow: "hidden" }}>
            {tables === null ? (
              <p style={{ margin: 0, padding: "14px 16px", color: SKY.muted }}>Looking for open tables…</p>
            ) : tables.length === 0 ? (
              <p style={{ margin: 0, padding: "14px 16px", color: SKY.muted }}>No one's waiting right now. Enter matchmaking and you'll show up here.</p>
            ) : (
              tables.map((t, i) => (
                <div key={t.code} style={{ display: "flex", alignItems: "center", gap: 16, padding: "10px 16px", borderTop: i ? "1px solid #E3D6C8" : "none", flexWrap: "wrap" }}>
                  <span style={{ flex: "1 1 120px", minWidth: 0, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</span>
                  <span style={{ ...display(18), width: 56 }}>{timeLabel(t.settings)}</span>
                  <span role="img" aria-label={t.colors ? "Custom colours" : "Default colours"}>
                    <Squares colors={t.colors ?? [DEFAULT_COLOR_HEX[1], DEFAULT_COLOR_HEX[3]]} columns={2} />
                  </span>
                  <span style={{ width: 130, fontSize: 12, color: SKY.muted, whiteSpace: "nowrap" }}>waiting {ageLabel(t.since, now)}</span>
                  <button
                    onClick={() => withName(() => onJoinLobby(name, t.code, picks, true))}
                    aria-label={`Join ${t.name}`}
                    style={{ ...display(15), height: 36, padding: "0 14px", border: `2px solid ${SKY.ink}`, borderRadius: 4, background: SKY.pink, color: SKY.ink, cursor: "pointer" }}
                  >
                    JOIN
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </Sky>
  );
};

// -------------------- Waiting --------------------

const CopyButtons: React.FC<{ code: string; primary?: boolean }> = ({ code }) => {
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const copy = (what: "link" | "code") => {
    const text = what === "link" ? `${window.location.origin}/?join=${code}` : code;
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    }).catch(() => {});
  };
  return (
    <span style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
      <button onClick={() => copy("link")} style={{ ...bigButton(SKY.pink, SKY.ink, SKY.ink), ...display(20), height: 48 }}>
        {copied === "link" ? "COPIED!" : "COPY LINK"}
      </button>
      <button onClick={() => copy("code")} style={{ ...display(20), height: 48, padding: "0 20px", border: `2px solid ${SKY.cream}`, borderRadius: 4, background: "transparent", color: SKY.cream, cursor: "pointer" }}>
        {copied === "code" ? "COPIED!" : "COPY CODE"}
      </button>
    </span>
  );
};

const Waiting: React.FC<{
  kind: WaitingKind;
  code: string | null;
  settings: GameSettings;
  picks: ColorPick | null;
  name: string;
  onCancel: () => void;
}> = ({ kind, code, settings, picks, name, onCancel }) => {
  if (kind === "joining") {
    return <SkyScreen title="JOINING…" text="Connecting you to the table." onCancel={onCancel} cancelLabel="CANCEL" />;
  }

  const summary = (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 18px", background: SKY.cream, border: `2px solid ${SKY.ink}`, borderRadius: 4, boxShadow: `4px 4px 0 ${SKY.panel}`, flexWrap: "wrap", justifyContent: "center" }}>
      <span style={display(24)}>{settings.mode === "timed" ? `${settings.timerSeconds}S PER MOVE` : "∞ UNTIMED"}</span>
      <span aria-hidden style={{ width: 2, height: 26, background: SKY.ink }} />
      <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 700 }}>
        <Squares colors={picks ?? DEFAULT_SQUARES} columns={2} size={11} />
        {picks ? "Your colours" : "Default colours"}
      </span>
    </div>
  );

  return (
    <Sky>
      <header style={{ maxWidth: 1040, margin: "0 auto", padding: "22px 24px", display: "flex", justifyContent: "flex-end" }}>
        <span style={{ fontWeight: 700 }}>{name}</span>
      </header>
      <main style={{ maxWidth: 620, margin: "0 auto", padding: "32px 24px 120px", display: "flex", flexDirection: "column", alignItems: "center", gap: 24, textAlign: "center" }}>
        {kind === "matchmaking" ? (
          <>
            <h1 style={{ ...display(64), fontSize: "clamp(44px, 12vw, 64px)", margin: 0, color: SKY.cream, textShadow: `5px 5px 0 ${SKY.panel}`, lineHeight: 0.95 }}>FINDING YOU AN OPPONENT</h1>
            <p style={{ margin: 0, maxWidth: 460, lineHeight: 1.6, fontWeight: 700 }}>
              You'll be paired with the next person who picks the same time limit. You're also listed in Open tables.
            </p>
            {summary}
            <div style={{ width: "100%", maxWidth: 440 }}>
              <div aria-hidden style={{ height: 12, background: SKY.ink, borderRadius: "4px 4px 0 0" }} />
              <div style={{ background: SKY.panel, color: SKY.cream, padding: 20, borderRadius: "0 0 6px 6px", display: "flex", flexDirection: "column", gap: 14, alignItems: "center" }}>
                <span style={{ fontWeight: 700 }}>Rather play a friend? Send them this code</span>
                <span style={{ ...display(48), fontSize: "clamp(40px, 12vw, 48px)", letterSpacing: "0.14em" }}>{code ?? "······"}</span>
                {code && <CopyButtons code={code} />}
              </div>
            </div>
            <button onClick={onCancel} style={{ ...bigButton(SKY.cream, SKY.ink, SKY.ink), ...display(20), height: 52 }}>LEAVE MATCHMAKING</button>
          </>
        ) : (
          <>
            <h1 style={{ ...display(64), fontSize: "clamp(44px, 12vw, 64px)", margin: 0, color: SKY.cream, textShadow: `5px 5px 0 ${SKY.panel}`, lineHeight: 0.95 }}>SEND THIS TO YOUR FRIEND</h1>
            <div style={{ width: "100%", maxWidth: 480 }}>
              <div aria-hidden style={{ height: 14, background: SKY.ink, borderRadius: "4px 4px 0 0" }} />
              <div style={{ background: SKY.panel, color: SKY.cream, padding: "28px 24px", borderRadius: "0 0 6px 6px", display: "flex", flexDirection: "column", gap: 18, alignItems: "center" }}>
                <span style={{ ...display(80), fontSize: "clamp(48px, 15vw, 80px)", letterSpacing: "0.14em" }}>{code ?? "······"}</span>
                {code && <CopyButtons code={code} />}
              </div>
            </div>
            {summary}
            <p style={{ margin: 0, maxWidth: 440, lineHeight: 1.6, fontWeight: 700 }}>The game starts as soon as they join. Keep this tab open.</p>
            <button onClick={onCancel} style={{ ...linkButton, color: SKY.ink }}>Cancel game</button>
          </>
        )}
      </main>
    </Sky>
  );
};

/** A simple full-screen message on the sky, e.g. while waiting for a rematch. */
export const SkyScreen: React.FC<{ title: string; text: string; onCancel: () => void; cancelLabel: string }> = ({ title, text, onCancel, cancelLabel }) => (
  <Sky>
    <main style={{ maxWidth: 620, margin: "0 auto", padding: "120px 24px", display: "flex", flexDirection: "column", alignItems: "center", gap: 24, textAlign: "center" }}>
      <h1 style={{ ...display(64), fontSize: "clamp(44px, 12vw, 64px)", margin: 0, color: SKY.cream, textShadow: `5px 5px 0 ${SKY.panel}` }}>{title}</h1>
      <p style={{ margin: 0, fontWeight: 700 }}>{text}</p>
      <button onClick={onCancel} style={{ ...bigButton(SKY.cream, SKY.ink, SKY.ink), ...display(20), height: 52 }}>{cancelLabel}</button>
    </main>
  </Sky>
);
