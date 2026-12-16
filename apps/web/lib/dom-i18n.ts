"use client";

import { WORDS, PATTERNS } from "@warhol/core/card-i18n";
import { APP_PATTERNS, APP_WORDS } from "./app-i18n";
import { LANGS, isLang, type Lang } from "./langs";

/**
 * The dashboard in the chosen language, the same way the card does it: a text node (or a placeholder, aria-label
 * or title) is swapped only when it is exactly a known label or fits a pattern, so names, numbers and what the
 * server wrote stay as they are. A pattern slot holds at most two words and no comma.
 */
const KEY = "warhol-lang";
const IDX = { zh: 0, es: 1, fr: 2, ja: 3, ko: 4 } as const;

export function chosenLang(): Lang {
  try { const v = localStorage.getItem(KEY); if (isLang(v)) return v; } catch {}
  const nav = (typeof navigator !== "undefined" ? navigator.language : "").toLowerCase();
  return LANGS.find((l) => l !== "en" && (nav === l || nav.startsWith(l + "-"))) ?? "en";
}
export function saveLang(l: Lang) { try { localStorage.setItem(KEY, l); } catch {} }

type Pat = [RegExp, string[], string];
function build(lang: Exclude<Lang, "en">) {
  const k = IDX[lang];
  const w = new Map<string, string>();
  for (const src of [WORDS, APP_WORDS]) for (const [en, v] of Object.entries(src)) { const t = v.split("|")[k]; if (t) w.set(en, t); }
  const p: Pat[] = [];
  for (const src of [APP_PATTERNS, PATTERNS]) for (const [en, v] of Object.entries(src)) {
    const t = v.split("|")[k]; if (!t) continue;
    const names: string[] = [];
    const re = "^" + en.split(/(\{x\}|\{y\})/).map((part) => { if (part === "{x}" || part === "{y}") { names.push(part); return "(.+?)"; } return part.replace(/[.*+?^$()|[\]{}\\/]/g, "\\$&"); }).join("") + "$";
    p.push([new RegExp(re), names, t]);
  }
  return { w, p };
}

export function startDomI18n(lang: Lang, root: HTMLElement = document.body): () => void {
  if (lang === "en") return () => {};
  const { w, p } = build(lang);
  const tr = (s: string | null): string | null => {
    if (!s) return null;
    const t = s.trim();
    if (!t || t.length > 160) return null;
    const hit = w.get(t);
    if (hit) return s.replace(t, hit);
    for (const [re, names, out] of p) {
      const m = t.match(re);
      if (m && m.slice(1).every((v) => v.split(" ").length <= 2 && !v.includes(", "))) {
        let o = out; names.forEach((nm, i) => { o = o.replace(nm, m[i + 1]); });
        return s.replace(t, o);
      }
    }
    if (t.includes(" · ")) {
      const parts = t.split(" · "), tp = parts.map((x) => tr(x) ?? x);
      if (tp.some((x, i) => x !== parts[i]) && tp.every((x, i) => x !== parts[i] || !/(^|[^A-Za-z])[a-z]{3,}/.test(x))) return s.replace(t, tp.join(" · "));
    }
    return null;
  };
  const skip = (n: Node) => { const el = n.parentElement; return !el || el.closest("script,style,code,pre,input,textarea,[data-no-tr]"); };
  const node = (n: Node) => { if (skip(n)) return; const r = tr(n.nodeValue); if (r != null && r !== n.nodeValue) n.nodeValue = r; };
  const attrs = (el: Element) => { for (const a of ["placeholder", "aria-label", "title"]) { const v = el.getAttribute(a); if (v) { const r = tr(v); if (r != null && r !== v) el.setAttribute(a, r); } } };
  const walk = (r: Node) => {
    if (r.nodeType === 3) return node(r);
    if (r.nodeType !== 1) return;
    attrs(r as Element);
    const it = document.createTreeWalker(r, NodeFilter.SHOW_TEXT);
    let n: Node | null;
    while ((n = it.nextNode())) node(n);
    (r as Element).querySelectorAll("[placeholder],[aria-label],[title]").forEach(attrs);
  };
  walk(root);
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === "characterData") node(m.target);
      else if (m.type === "attributes") attrs(m.target as Element);
      else m.addedNodes.forEach(walk);
    }
  });
  mo.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title"] });
  document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
  return () => mo.disconnect();
}
