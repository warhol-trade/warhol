/** Monid's binary asterisk, as our banana: rows of 0/1 cut to the mark. Static, seeded, server-rendered. */
function rows(seed: number, n = 70, w = 120) {
  let x = seed >>> 0;
  const r = () => ((x = (x * 1664525 + 1013904223) >>> 0) >>> 31).toString();
  return Array.from({ length: n }, () => Array.from({ length: w }, r).join("")).join("\n");
}

export function BinaryBanana({ side }: { side: "left" | "right" }) {
  return (
    <div
      aria-hidden
      className="bin"
      style={{
        width: "var(--astrid)",
        height: "var(--astrid)",
        top: "calc(50% - var(--astrid) / 2 + 40px)",
        [side]: "calc(var(--astrid) / -2.4)",
        transform: side === "right" ? "scaleX(-1)" : undefined,
        lineHeight: "22px",
      }}
    >
      <div style={{ transform: side === "right" ? "scaleX(-1)" : undefined }}>{rows(side === "left" ? 7 : 42)}</div>
    </div>
  );
}
