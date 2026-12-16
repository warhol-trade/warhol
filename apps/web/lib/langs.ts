/** The site's languages: small, so client components can import it without the page text. */
export const LANGS = ["en", "zh", "es", "fr", "ja", "ko"] as const;
export type Lang = (typeof LANGS)[number];
export const LANG_NAME: Record<Lang, string> = { en: "English", zh: "简体中文", es: "Español", fr: "Français", ja: "日本語", ko: "한국어" };
/** The html lang attribute for each. */
export const LANG_TAG: Record<Lang, string> = { en: "en", zh: "zh-CN", es: "es", fr: "fr", ja: "ja", ko: "ko" };
export const isLang = (x: unknown): x is Lang => typeof x === "string" && (LANGS as readonly string[]).includes(x);
export const homeHref = (l: Lang) => (l === "en" ? "/" : `/${l}`);
