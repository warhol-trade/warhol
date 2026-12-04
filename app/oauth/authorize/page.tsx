import { LoginScreen } from "@/components/LoginScreen";
import { SiteHeader } from "@/components/site/SiteHeader";
import { sessionUserId } from "@/lib/session";
import { privyLogin } from "@/lib/privy";
import { getAccount } from "@/lib/users";
import { clientLabel, getClient } from "@/lib/oauth";
import { shortAddr } from "@/lib/format";
import Link from "next/link";
import { usd } from "@/lib/format";
import { avatarOf, displayName } from "@/lib/avatar";
import { Glyph, type GlyphName } from "@/components/app/Glyph";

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

  const name = acct ? displayName(acct) : "";
  const via = !acct ? "" : acct.loginKind === "solana" ? "Signed in with a Solana wallet" : acct.label ?? "Signed in";
  const logo = aiLogoFor(label);
  let back = "";
  try { back = new URL(redirectUri).host; } catch {}
  const L = acct?.limits;
  const appsOn = L ? Object.values(L.apps).filter(Boolean).length : 0;

  const can: [GlyphName, string, string][] = [
    ["wallet", "See your wallet", "Balances, positions, limits and activity"],
    ["activity", "Research any coin", "Prices, charts and trends on any chain, with CoinGecko data"],
    ["bolt", "Prepare moves for you", "Trades, swaps, stakes, loans and launches, each waiting for your tap"],
  ];
  const never: [GlyphName, string][] = [
    ["approvals", "Confirm or sign anything. Only you can, on the card"],
    ["limits", "Go over your limits, whatever it is asked"],
    ["out", "Send money to an address you did not save yourself"],
  ];

  return (
    <div className="ap-root az">
      <main className="az-main">
        <Link href="/" className="az-brand"><span className="ap-brand-m"><img src="/brand/mark-light.svg" alt="" /></span><b>Warhol</b></Link>
        <div className="az-card">
          <div className="az-pair" aria-hidden>
            <span className="az-logo">{logo ? <img src={logo} alt="" /> : <b>{label.slice(0, 1)}</b>}</span>
            <span className="az-link"><i /><span><Glyph name="check" size={12} /></span><i /></span>
            <span className="az-logo dark"><img src="/brand/mark-light.svg" alt="" /></span>
          </div>
          <h1 className="az-h">{label} wants to use your Warhol wallet</h1>
          <p className="az-sub">It prepares; you confirm every move. Disconnect it any time.</p>

          {acct && (
            <div className="az-acct">
              <img className="ap-av" src={avatarOf(acct.userId, acct.avatarUrl)} alt="" />
              <span className="ap-me-t"><b className="ap-trunc">{name}</b><small className="ap-trunc">{via}</small></span>
              <span className="az-wal num" title={acct.wallet}><img src="/protocols/solana.png" alt="" />{shortAddr(acct.wallet, 4)}</span>
            </div>
          )}

          <div className="az-sec">
            <span className="az-sec-t">{label} will be able to</span>
            {can.map(([g, t, d]) => (
              <div key={t} className="az-row">
                <span className="az-ic"><Glyph name={g} size={15} /></span>
                <span className="ap-t"><b>{t}</b><small>{d}</small></span>
              </div>
            ))}
          </div>

          <div className="az-sec">
            <span className="az-sec-t">It can never</span>
            {never.map(([g, t]) => (
              <div key={t} className="az-row never">
                <span className="az-ic"><Glyph name={g} size={15} /></span>
                <span className="ap-t"><b>{t}</b></span>
              </div>
            ))}
          </div>

          {L && (
            <div className="az-lim">
              <div><span>Per trade</span><b className="num">{usd(L.perActionUsd)}</b></div>
              <div><span>Per day</span><b className="num">{usd(L.perDayUsd)}</b></div>
              <div><span>Leverage</span><b className="num">{L.maxLeverage}x max</b></div>
              <div><span>Apps</span><b className="num">{appsOn} on</b></div>
            </div>
          )}

          <form method="post" action="/oauth/authorize/decision" className="az-acts">
            {["client_id", "redirect_uri", "state", "code_challenge", "scope", "resource"].map((k) => (
              <input key={k} type="hidden" name={k} value={sp[k] ?? ""} />
            ))}
            <button name="decision" value="deny" className="ap-btn az-btn">Cancel</button>
            <button name="decision" value="allow" className="ap-btn pri az-btn grow">Allow {label}</button>
          </form>
          {back && <p className="az-back">You will go back to <b>{back}</b></p>}
        </div>
        <p className="az-foot">
          Change limits any time at <Link href="/app/limits">warhol.trade/app</Link> · <Link href="/terms">Terms</Link> · <Link href="/privacy">Privacy</Link>
        </p>
      </main>
    </div>
  );
}

function aiLogoFor(name: string): string | null {
  const k = [[/claude/i, "claude"], [/chatgpt|openai|gpt/i, "chatgpt"], [/gemini/i, "gemini"], [/cursor/i, "cursor"], [/perplexity/i, "perplexity"]].find(([r]) => (r as RegExp).test(name))?.[1];
  return k ? `/ai/${k}.svg` : null;
}
