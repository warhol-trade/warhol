import { HomeView } from "@/components/landing/HomeView";

// Built ahead and refreshed every minute, so Cloudflare can serve it from the edge (live market fetches use no-store elsewhere).
export const dynamic = "force-static";
export const revalidate = 60;

export default function Home() {
  return <HomeView />;
}
