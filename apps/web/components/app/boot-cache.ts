export const BOOT_KEY = "warhol_boot";

export function clearBoot() {
  try { localStorage.removeItem(BOOT_KEY); } catch { /* Browser storage is optional. */ }
}

export function sessionMarker() {
  return document.cookie.split("; ").find((c) => c.startsWith("warhol_in="))?.slice("warhol_in=".length);
}

/** Keep the dashboard data that came back with sign-in, so /app opens already drawn. */
export function saveBoot(boot: unknown) {
  const marker = sessionMarker();
  const b = boot as { state?: { wallet?: string }; deposit?: { solana?: unknown } } | null;
  if (!marker || marker === "1" || !b?.state?.wallet || !b.deposit?.solana) return;
  try { localStorage.setItem(BOOT_KEY, JSON.stringify({ marker, boot })); } catch { /* storage is optional */ }
}
