/** One formatter per kind of number, shared by every surface. */
export function usd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n == null || !Number.isFinite(n)) return "";
  if (n < 0) return "-" + usd(-n, opts);
  const a = Math.abs(n);
  if (opts.compact && a >= 1000) return "$" + compact(n);
  if (a >= 1000) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (a >= 1) return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (a === 0) return "$0.00";
  return "$" + n.toPrecision(4);
}

/** Honest compact: 987K stays 987K, 1.23M when it really is millions. */
export function compact(n: number): string {
  const a = Math.abs(n);
  const f = (v: number, s: string) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)).replace(/\.?0+$/, "") + s;
  if (a >= 1e12) return (n < 0 ? "-" : "") + f(a / 1e12, "T");
  if (a >= 1e9) return (n < 0 ? "-" : "") + f(a / 1e9, "B");
  if (a >= 1e6) return (n < 0 ? "-" : "") + f(a / 1e6, "M");
  if (a >= 1e3) return (n < 0 ? "-" : "") + f(a / 1e3, "K");
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function pct(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "";
  return (n > 0 ? "+" : "") + n.toFixed(digits) + "%";
}

export function shortAddr(a: string, n = 4): string {
  return a.length > n * 2 + 3 ? `${a.slice(0, n)}...${a.slice(-n)}` : a;
}

export function ago(iso: string): string {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
