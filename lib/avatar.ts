/**
 * A person's picture: the one from their X account when they signed in with X,
 * otherwise an illustrated face picked from their user id, the same on every visit.
 * Pure, so server and client draw the same face.
 */
/** Pop-art portraits, silkscreen style (bold flat colour, offset ink), made for Warhol. */
export const AVATARS: readonly string[] = Array.from({ length: 12 }, (_, i) => `/avatars/pop/${String(i + 1).padStart(2, "0")}.png`);
const POOL = AVATARS;

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function avatarOf(id: string, url?: string | null): string {
  return url || POOL[hash(id) % POOL.length];
}

/** What to call someone: their name, else the part of the email before @, else their @handle, else a short wallet. */
export function displayName(a: { name: string | null; label: string | null; loginId: string }): string {
  if (a.name) return a.name;
  const l = a.label ?? "";
  if (l.startsWith("@")) return l;
  if (l.includes("@")) {
    const local = l.split("@")[0].replace(/[._-]+/g, " ").replace(/\d+$/, "").trim();
    return local ? local.replace(/\b\w/g, (c) => c.toUpperCase()) : l;
  }
  return `${a.loginId.slice(0, 4)}…${a.loginId.slice(-4)}`;
}
