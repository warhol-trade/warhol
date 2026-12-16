import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HomeView } from "@/components/landing/HomeView";
import { HOME, LANGS, LANG_TAG, isLang } from "@/lib/i18n";

// Same as "/": built ahead and refreshed every minute, one copy per language.
export const dynamic = "force-static";
export const revalidate = 60;
export const dynamicParams = false;

export function generateStaticParams() {
  return LANGS.filter((l) => l !== "en").map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) return {};
  const t = HOME[lang];
  return {
    title: t.builtH.replace(/[.。]$/, ""),
    description: t.heroSub,
    alternates: { canonical: `/${lang}`, languages: { ...Object.fromEntries(LANGS.map((l) => [LANG_TAG[l], l === "en" ? "/" : `/${l}`])), "x-default": "/" } },
    openGraph: { locale: LANG_TAG[lang].replace("-", "_"), title: t.builtH.replace(/[.。]$/, ""), description: t.heroSub },
  };
}

export default async function LangHome({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLang(lang) || lang === "en") notFound();
  return <HomeView lang={lang} />;
}
