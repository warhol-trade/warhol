import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono, Outfit } from "next/font/google";
import { site } from "@warhol/core/config";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const instrument = Instrument_Serif({ variable: "--font-instrument", subsets: ["latin"], weight: "400", style: ["normal", "italic"], display: "swap" });
const outfit = Outfit({ variable: "--font-outfit", subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap" });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"], weight: ["400", "500"], display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name}: ${site.tagline}`, template: `%s · ${site.name}` },
  description: site.description,
  openGraph: { type: "website", url: "/", locale: "en_US", siteName: site.name, title: `${site.name}: ${site.tagline}`, description: site.description },
  twitter: { card: "summary_large_image", site: "@WarholTrade", creator: "@WarholTrade", title: `${site.name}: ${site.tagline}`, description: site.description },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fbfaf6" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0712" },
  ],
};

/** Night is remembered per browser and set before paint, so there is no flash. */
const themeScript = `try{if(localStorage.getItem("warhol-theme")==="dark")document.documentElement.classList.add("dark")}catch(e){}`
  // a referral link (?ref=code) is remembered for 30 days; the first sign-in records who invited the user
  + `try{var r=new URLSearchParams(location.search).get("ref");if(r&&/^[a-z0-9]{3,16}$/i.test(r))document.cookie="wref="+r.toLowerCase()+";path=/;max-age=2592000;samesite=lax;secure"}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${instrument.variable} ${jetbrains.variable} ${outfit.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
