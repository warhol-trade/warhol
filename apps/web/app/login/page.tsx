import { Suspense } from "react";
import { LoginEntry } from "@/components/login/LoginEntry";
import { privyLogin } from "@warhol/core/privy";

export const metadata = { title: "Sign in" };

/** Pre-built (refreshed every 5 minutes) so the landing page can load it ahead of the click. */
export const dynamic = "force-static";
export const revalidate = 300;

export default async function Login() {
  const privy = await privyLogin();
  return (
    <Suspense>
      <LoginEntry privy={privy} />
    </Suspense>
  );
}
