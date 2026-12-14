import { SECTIONS, type Section } from "@warhol/core/sections";
import { AppBoot } from "@/components/app/AppBoot";

export const metadata = { title: "Wallet" };
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ section: [] }, ...SECTIONS.map((name) => ({ section: [name] }))];
}

export default async function AppPage({ params }: { params: Promise<{ section?: Section[] }> }) {
  const { section } = await params;
  return <AppBoot section={section?.[0] ?? "home"} />;
}
