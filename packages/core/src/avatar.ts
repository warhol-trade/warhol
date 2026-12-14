/**
 * A person's picture: the one from their X account when they signed in with X,
 * otherwise an illustrated face picked from their user id, the same on every visit.
 * Pure, so server and client draw the same face.
 */
import { TYPE_PICS } from "./pov/type-pics";

/** The pictures people can have: the 100 Agent POV card characters. */
export const AVATARS: readonly string[] = TYPE_PICS.map(([, img]) => `/pov/types/${img}.webp`);
const POOL = AVATARS;

function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A card character picture (the 100 Agent POV types), e.g. /pov/types/alfa.webp. */
export const isPovAvatar = (a: string) => /^\/pov\/types\/[a-z0-9-]+\.webp$/.test(a);
export const povAvatar = (img: string) => `/pov/types/${img}.webp`;

export function avatarOf(id: string, url?: string | null): string {
  // the old pop-art portraits are retired: anyone who had one gets a card character instead
  return (url && !url.startsWith("/avatars/pop/") ? url : null) || POOL[hash(id) % POOL.length];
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
