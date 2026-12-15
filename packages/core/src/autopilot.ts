/**
 * Autopilot: the user turns it on in the dashboard (never from a chat) with a cap per trade and a cap per day. A card
 * the user's AI prepares under both caps runs at once, with no hold, through the same confirm path and price checks as
 * a held card. Money leaving the wallet (sends), coin launches and new recurring automations always still need a hold.
 */
import { sql } from "./db";
import { getAccount } from "./users";
import { confirmIntent, type IntentView } from "./intents";

/** Cards autopilot may run: trades that keep the money in the user's own wallet or accounts. */
const AUTO_KINDS = new Set(["swap", "bet", "bet_sell", "perp_open", "perp_close", "lend", "lend_withdraw", "limit", "order_cancel", "combo"]);

/** Dollars autopilot ran in the last 24 hours. */
export async function autopilotSpentToday(userId: string): Promise<number> {
  const [r] = await sql()`select coalesce(sum(usd), 0) as s from intents where user_id = ${userId}
    and quote->>'autopilot' = 'true' and status in ('signed', 'filling', 'done') and created_at > now() - interval '24 hours'`;
  return Number(r?.s ?? 0);
}

/** Why autopilot leaves this card for a hold, or null when it may run it now. */
export async function autopilotSkip(userId: string, it: IntentView): Promise<string | null> {
  if (it.status !== "needs_confirmation") return "not ready";
  const acct = await getAccount(userId);
  const ap = acct?.limits.autopilot;
  if (!acct || !ap?.on) return "off";
  if (acct.limits.paused) return "paused";
  if (!AUTO_KINDS.has(it.kind)) return it.kind === "withdraw" ? "sends always need a hold" : it.kind === "launch" ? "launches always need a hold" : "new automations need one hold";
  const usd = Math.max(0, Number(it.usd) || 0);
  if (usd > ap.perTradeUsd) return `over the $${ap.perTradeUsd} autopilot cap per trade`;
  const spent = await autopilotSpentToday(userId);
  if (spent + usd > ap.perDayUsd) return `over the $${ap.perDayUsd} autopilot cap per day ($${spent.toFixed(2)} used)`;
  return null;
}

/**
 * Runs a freshly prepared card when autopilot covers it; otherwise returns it as it was (a card to hold), with the
 * reason in quote.autopilotSkip when autopilot is on, so the card can say why it waits.
 */
export async function autopilot<T extends { intent: IntentView; confirmToken: string | null }>(userId: string, r: T): Promise<T> {
  if (r.intent.status !== "needs_confirmation" || !r.confirmToken) return r;
  const skip = await autopilotSkip(userId, r.intent).catch(() => "error");
  if (skip) {
    if (skip !== "off" && skip !== "not ready" && skip !== "error") {
      await sql()`update intents set quote = quote || ${JSON.stringify({ autopilotSkip: skip })}::jsonb where id = ${r.intent.id}`;
      return { ...r, intent: { ...r.intent, quote: { ...(r.intent.quote ?? {}), autopilotSkip: skip } } };
    }
    return r;
  }
  await sql()`update intents set quote = quote || '{"autopilot": true}'::jsonb where id = ${r.intent.id}`;
  const done = await confirmIntent(userId, r.intent.id, { automation: "autopilot" });
  return { ...r, intent: { ...done, quote: { ...(done.quote ?? {}), autopilot: true } }, confirmToken: null };
}
