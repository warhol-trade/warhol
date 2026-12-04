import { LoginScreen } from "@/components/LoginScreen";
import { SiteHeader } from "@/components/site/SiteHeader";
import { Glass } from "@/components/site/Glass";
import { sessionUserId } from "@/lib/session";
import { privyLogin } from "@/lib/privy";
import { getAccount } from "@/lib/users";
import { clientLabel, getClient } from "@/lib/oauth";
import { shortAddr } from "@/lib/format";
import { safety } from "@/lib/config";

export const metadata = { title: "Connect" };
export const dynamic = "force-dynamic";

type SP = Record<string, string | undefined>;

export default async function Authorize({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const clientId = sp.client_id ?? "";
  const redirectUri = sp.redirect_uri ?? "";
  const client = clientId ? await getClient(clientId) : null;

  const problem = !client
    ? "This app is not registered with Warhol. Remove the connector and add it again."
    : !client.redirectUris.includes(redirectUri)
      ? "The app sent a return address Warhol does not know."
      : sp.response_type !== "code"
        ? "Unsupported sign-in request."
        : !sp.code_challenge || (sp.code_challenge_method ?? "S256") !== "S256"
          ? "The app did not use a secure sign-in (PKCE S256)."
          : null;

  if (problem) {
    return (
      <div className="site min-h-dvh">
        <SiteHeader signedIn={false} right={<span />} />
        <main className="mx-auto max-w-[480px] px-5 pt-20 text-center">
          <h1 className="h text-[48px]">Can't connect.</h1>
          <p className="mt-4 text-[17px] text-[var(--s-muted)]">{problem}</p>
        </main>
      </div>
    );
  }

  const label = clientLabel(client!);
  const userId = await sessionUserId();
  if (!userId) {
    const here = `/oauth/authorize?${new URLSearchParams(sp as Record<string, string>).toString()}`;
    return <LoginScreen next={here} title={`Sign in to connect ${label}`} privy={await privyLogin()} />;
  }
  const acct = await getAccount(userId);

  const can = [
    "See your Warhol wallet: balances, positions, limits",
    "Research any coin on any chain with CoinGecko data",
    "Prepare Phoenix perp trades and withdrawals for you to confirm",
  ];
  const cannot = [
    "Confirm or sign anything. Only you can, on the card",
    `Go over your limits (${"$" + safety.perActionUsd} a trade, ${"$" + safety.perDayUsd} a day to start)`,
    "Send funds to an address you did not save yourself",
  ];

  return (
    <div className="site min-h-dvh">
      <SiteHeader signedIn right={<span />} />
      <main className="mx-auto flex max-w-[520px] flex-col px-5 pb-10 pt-10 sm:pt-14">
        <p className="eyebrow self-start">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--s-y)]" />
          Connect {label}
        </p>
        <h1 className="h mt-6 text-[clamp(40px,8vw,60px)]">
          Let {label} use your <span className="text-[var(--s-y-ink)]">wallet</span>?
        </h1>
        <div className="mono mt-5 flex flex-wrap gap-x-6 gap-y-1 text-[13px] text-[var(--s-muted)]">
          <span>you {acct ? (acct.label ?? shortAddr(acct.loginId, 5)) : ""}</span>
          <span>wallet {acct ? shortAddr(acct.wallet, 5) : ""}</span>
        </div>

        <Glass className="mt-8 p-5 sm:p-6">
          <p className="mono text-[11px] uppercase tracking-[0.12em] text-[var(--s-faint)]">{label} can</p>
          <ul className="mt-3 space-y-2.5">
            {can.map((t) => (
              <li key={t} className="flex gap-3 text-[15px]">
                <svg className="mt-1 shrink-0 text-[#0ba05f]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
                {t}
              </li>
            ))}
          </ul>
          <div className="my-5 h-px bg-[var(--s-line)]" />
          <p className="mono text-[11px] uppercase tracking-[0.12em] text-[var(--s-faint)]">It can never</p>
          <ul className="mt-3 space-y-2.5">
            {cannot.map((t) => (
              <li key={t} className="flex gap-3 text-[15px]">
                <svg className="mt-1 shrink-0 text-[#d2372c]" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
                {t}
              </li>
            ))}
          </ul>
        </Glass>

        <form method="post" action="/oauth/authorize/decision" className="mt-8 flex gap-2">
          {["client_id", "redirect_uri", "state", "code_challenge", "scope", "resource"].map((k) => (
            <input key={k} type="hidden" name={k} value={sp[k] ?? ""} />
          ))}
          <button name="decision" value="deny" className="lbtn lbtn-n lbtn-lg flex-1 justify-center">Not now</button>
          <button name="decision" value="allow" className="lbtn lbtn-y lbtn-lg flex-[2] justify-center">Allow {label}</button>
        </form>
        <p className="mt-4 text-center text-[13px] text-[var(--s-faint)]">Disconnect it any time from your wallet.</p>
      </main>
    </div>
  );
}
