import type { PovFormat } from "./formats";
import { ESTIMATE_LABEL, localizedRole } from "./locale";
/**
 * Agent POV: the user as their agent sees them, as a 16:9 card.
 *
 * The agent supplies what only it can see (language, a personality code, the recurring topic, the best and
 * dumbest question, projects asked about). Warhol never sees chat text. Warhol adds what it can read from its
 * own log (tool_calls + intents + automations): five skill scores, a check of the personality against the log,
 * the apps the user actually uses, a salary estimate. The card payload is fully localised here, so the widget
 * only draws it.
 */
import { sql } from "../db";
import { id } from "../crypto";
import { GENERIC, LABELS, LANGS, NUMLOC, PROJECTS, TYPES, type PovType } from "./data";

export type PovLang = (typeof LANGS)[number];
export const POV_LANGS = LANGS as unknown as [PovLang, ...PovLang[]];

// ---------------------------------------------------------------- the tool-call log

const COIN_KEYS = ["coin", "query", "symbol", "market", "token", "outToken", "inToken", "to", "from", "asset"];
const isTicker = (v: unknown): v is string => typeof v === "string" && v.length >= 2 && v.length <= 48;

/** Record one tool call. Never throws: logging must not break a tool. */
export async function logToolCall(userId: string | undefined, tool: string, args: unknown, result: { isError?: boolean; structuredContent?: Record<string, unknown> } | undefined) {
  if (!userId) return;
  try {
    const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
    const coins = new Set<string>();
    for (const k of COIN_KEYS) {
      const v = a[k];
      if (!isTicker(v)) continue;
      // tickers are compared upper-case; Solana mints and addresses keep their case
      coins.add(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v) ? v : v.toUpperCase());
    }
    // trending: remember what was trending, so "asked before it trended" can be scored later
    if (tool === "trending" && result?.structuredContent) {
      for (const c of ((result.structuredContent.coins as { symbol?: string }[] | undefined) ?? []).slice(0, 20)) if (isTicker(c.symbol)) coins.add(c.symbol.toUpperCase());
    }
    const s = JSON.stringify(a);
    await sql()`insert into tool_calls (user_id, tool, args, coins, ok)
      values (${userId}, ${tool.slice(0, 64)}, ${s.length <= 4000 ? s : null}::jsonb, ${[...coins].slice(0, 24)}, ${!result?.isError})`;
  } catch { /* best effort */ }
}

// ---------------------------------------------------------------- scoring

type Signals = {
  moves: number; done: number; perps: number; maxLev: number; stops: number; autos: number; orders: number;
  avgSizeFrac: number | null; chartBefore: number; research: number; researched: number; earlyHits: number; calls: number;
};

const RESEARCH = ["chart", "token_research", "lending_rates", "market_gap", "prediction_markets", "perp_markets", "price", "trending", "pump_coins"];
const MONEY_KINDS = ["perp_open", "perp_close", "swap", "lend", "lend_withdraw", "launch", "bet", "bet_sell", "limit", "dca", "combo", "withdraw"];

async function signals(userIds: string[] | null): Promise<Map<string, Signals>> {
  const all = userIds == null;
  const ids = userIds ?? [];
  const rows = await sql()`
    with u as (select id from users where ${all} or id = any(${ids})),
    mv as (
      select i.user_id, i.id, i.kind, i.status, i.usd, i.created_at, (i.params->>'leverage')::numeric as lev
      from intents i join u on u.id = i.user_id
      where i.kind = any(${MONEY_KINDS}) and i.status <> 'rejected' and i.created_at > now() - interval '90 days'),
    tc as (
      select t.user_id, t.tool, t.coins, t.at from tool_calls t join u on u.id = t.user_id where t.at > now() - interval '90 days'),
    looks as (
      select user_id, c as coin, min(at) as first_at from tc, unnest(coins) c
      where tool in ('token_research', 'price', 'chart') group by user_id, c),
    early as (
      select l.user_id, count(*) as n from looks l
      where exists (select 1 from tool_calls t where t.tool = 'trending' and l.coin = any(t.coins) and t.at > l.first_at and t.at < l.first_at + interval '7 days')
        and not exists (select 1 from tool_calls t where t.tool = 'trending' and l.coin = any(t.coins) and t.at between l.first_at - interval '1 day' and l.first_at)
      group by l.user_id)
    select u.id as user_id,
      (select count(*) from mv where mv.user_id = u.id) as moves,
      (select count(*) from mv where mv.user_id = u.id and mv.status = 'done') as done,
      (select count(*) from mv where mv.user_id = u.id and mv.kind = 'perp_open' and mv.status = 'done') as perps,
      (select coalesce(max(lev), 0) from mv where mv.user_id = u.id and mv.kind = 'perp_open') as max_lev,
      (select count(*) from automations a where a.user_id = u.id and a.action->>'kind' = 'perp_close') +
        (select count(*) from intents i where i.user_id = u.id and i.kind = 'limit' and (i.quote->>'stop')::boolean is true and i.status = 'done') as stops,
      (select count(*) from automations a where a.user_id = u.id) as autos,
      (select count(*) from mv where mv.user_id = u.id and mv.kind in ('limit', 'dca') and mv.status = 'done') as orders,
      (select avg(least(mv.usd / nullif(l.per_action_usd, 0), 2)) from mv join limits l on l.user_id = mv.user_id where mv.user_id = u.id and mv.usd > 0) as size_frac,
      (select count(*) from mv where mv.user_id = u.id and exists (
         select 1 from tc where tc.user_id = mv.user_id and tc.tool = 'chart' and tc.at between mv.created_at - interval '2 hours' and mv.created_at)) as chart_before,
      (select count(*) from tc where tc.user_id = u.id and tc.tool = any(${RESEARCH})) as research,
      (select count(*) from looks where looks.user_id = u.id) as researched,
      coalesce((select n from early where early.user_id = u.id), 0) as early_hits,
      (select count(*) from tc where tc.user_id = u.id) as calls
    from u`;
  const out = new Map<string, Signals>();
  for (const r of rows) {
    out.set(r.user_id as string, {
      moves: +r.moves, done: +r.done, perps: +r.perps, maxLev: +r.max_lev, stops: +r.stops, autos: +r.autos, orders: +r.orders,
      avgSizeFrac: r.size_frac == null ? null : +r.size_frac, chartBefore: +r.chart_before, research: +r.research,
      researched: +r.researched, earlyHits: +r.early_hits, calls: +r.calls,
    });
  }
  return out;
}

/** Raw 0..1 per skill (chart, narrative, command, risk, thesis); null where the log has nothing to go on. */
function raw(s: Signals): (number | null)[] {
  const clip = (v: number) => Math.max(0, Math.min(1, v));
  const chart = s.moves ? s.chartBefore / s.moves : null;
  const narrative = s.researched ? clip((3 * s.earlyHits) / s.researched) : null;
  const command = s.moves ? clip(0.5 * (s.done / s.moves) + 0.25 * Math.min(1, s.autos / 2) + 0.25 * Math.min(1, s.orders / 2)) : null;
  const stopRatio = s.perps ? Math.min(1, s.stops / s.perps) : s.stops ? 1 : 0.6;
  const risk = s.moves ? clip(0.5 * stopRatio + 0.5 * (1 - Math.min(1, s.avgSizeFrac ?? 0.5))) : null;
  const thesis = s.moves ? clip(s.research / s.moves / 4) : s.research ? 0.8 : null;
  return [chart, narrative, command, risk, thesis];
}

let population: { at: number; raws: (number | null)[][] } | null = null;
const MIN_POPULATION = 20; // below this, percentiles mean nothing: show the raw signal instead

const SKILL_KEYS = ["chart_sense", "narrative_radar", "agent_command", "risk_control", "thesis_depth"] as const;
type SkillEstimates = Partial<Record<(typeof SKILL_KEYS)[number], number>>;
// Eight relevant observations give the activity record half the weight on that specific skill.
const PRIOR_WEIGHT = 8;
async function scores(userId: string, agent: SkillEstimates = {}) {
  const mine = (await signals([userId])).get(userId)!;
  const r = raw(mine);
  if (!population || Date.now() - population.at > 10 * 60_000) {
    const all = await signals(null);
    population = { at: Date.now(), raws: [...all.values()].filter((x) => x.moves + x.calls >= 5).map(raw) };
  }
  const pop = population.raws;
  const observations = [mine.done, mine.researched, mine.done, mine.done, Math.max(mine.done, mine.research)];
  const v = r.map((x, k) => {
    const estimate = agent[SKILL_KEYS[k]];
    const prior = estimate === undefined ? 0.5 : estimate / 100;
    if (x == null || observations[k] === 0) return prior;
    const peers = pop.map((p) => p[k]).filter((p): p is number => p != null);

    const below = peers.filter((p) => p < x).length, same = peers.filter((p) => p === x).length;
    const observed = peers.length < MIN_POPULATION ? 0.15 + 0.8 * x : Math.max(0.08, Math.min(1, (below + same / 2) / peers.length));
    return (PRIOR_WEIGHT * prior + observations[k] * observed) / (PRIOR_WEIGHT + observations[k]);
  });
  const supported = SKILL_KEYS.map((key,k) => agent[key] !== undefined || (r[k] != null && observations[k] >= 2));
  return { v, hasRole: supported.filter(Boolean).length >= 2, supported,
    estimated: observations.some(n => n < PRIOR_WEIGHT) || pop.length < MIN_POPULATION || r.some(x => x == null), s: mine };
}

// ---------------------------------------------------------------- personality

export function povTypes() {
  return TYPES.map((t) => ({ code: t.code, name: t.i18n.en?.[0] ?? t.code, signal: t.signal, group: t.group }));
}
const typeBy = (code: string) => TYPES.find((t) => t.code.toLowerCase() === code.trim().toLowerCase()) ?? null;

/** Types whose signal Warhol can check in its own log. A type the log contradicts falls back to the runner-up. */
const LOG_CHECK: Record<string, (s: Signals) => boolean> = {
  STOP: (s) => s.stops >= 1 && (s.perps === 0 || s.stops / s.perps >= 0.5),
  AUTO: (s) => s.autos >= 1,
  REKT: (s) => s.perps >= 1 && s.maxLev >= 5,
  "100X": (s) => s.maxLev >= 10,
  "APE-R": (s) => s.moves >= 1,
};

// ---------------------------------------------------------------- role and salary

const SKILL_EN = ["Chart sense", "Narrative radar", "Agent command", "Risk control", "Thesis depth"];
const ROLES: Record<string, { en: string; zh: string; band: [number, number] }> = {
  "0-1": { en: "Momentum desk trader", zh: "动量交易员", band: [4200, 11000] },
  "0-2": { en: "Execution trader", zh: "执行交易员", band: [4000, 10000] },
  "0-3": { en: "Risk-first swing trader", zh: "稳健波段交易员", band: [4500, 11500] },
  "0-4": { en: "Technical analyst", zh: "技术分析师", band: [3800, 9500] },
  "1-2": { en: "Narrative trading lead", zh: "叙事交易负责人", band: [4800, 12500] },
  "1-3": { en: "Early-stage scout", zh: "早期项目猎手", band: [4200, 10500] },
  "1-4": { en: "Narrative research lead", zh: "叙事研究负责人", band: [5000, 12000] },
  "2-3": { en: "Automation desk lead", zh: "自动化交易负责人", band: [4600, 11500] },
  "2-4": { en: "Quant research analyst", zh: "量化研究员", band: [5200, 13000] },
  "3-4": { en: "Portfolio risk analyst", zh: "组合风控分析师", band: [4800, 12000] },
};

// ---------------------------------------------------------------- projects

type Proj = { i: number; name: string; id: string; cat: string; chain: string };
const P: Proj[] = PROJECTS.map((r, i) => ({ i, name: r[0], id: r[1], cat: r[2], chain: r[3] }));
const KEYS: { l: string; k: string; p: Proj; strict: boolean }[] = (() => {
  const seen = new Set<string>(), out: { l: string; k: string; p: Proj; strict: boolean }[] = [];
  PROJECTS.forEach((r, i) => [r[0], ...r[4]].forEach((k) => {
    const l = k.toLowerCase();
    if (l.length < 3 || l === "the" || seen.has(l)) return;
    seen.add(l);
    out.push({ l, k, p: P[i], strict: GENERIC.has(l) });
  }));
  return out.sort((a, b) => b.l.length - a.l.length);
})();

/** The project a name refers to, or null. Ordinary words (Sky, Curve) only match with the project's own capitals. */
export function findProject(name: string): Proj | null {
  const t = name.trim();
  const low = t.toLowerCase();
  const exact = KEYS.find((K) => K.l === low && (!K.strict || t === K.k));
  if (exact) return exact.p;
  const edge = (c: string | undefined) => !c || !/[a-z0-9]/.test(c);
  for (const K of KEYS) {
    const at = low.indexOf(K.l);
    if (at > -1 && edge(low[at - 1]) && edge(low[at + K.l.length]) && (!K.strict || t.slice(at, at + K.l.length) === K.k)) return K.p;
  }
  return null;
}
const hash = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
/** A lesser-known project in the same category, not already on the card. */
function gemFor(p: Proj, taken: Proj[], salt: number): Proj | null {
  const pool = P.filter((q) => q.cat === p.cat && q !== p && !taken.includes(q));
  if (!pool.length) return null;
  const after = pool.filter((q) => q.i > p.i);
  const src = (after.length >= 4 ? after : pool).slice(0, 40);
  return src[(hash(p.name) + salt) % src.length];
}
const byId = (pid: string) => P.find((p) => p.id === pid)!;
/** What the user did through Warhol, per app in the icon library. */
const KIND_APP: Record<string, string> = {
  perp_open: "phoenix", perp_close: "phoenix", swap: "jupiter", limit: "jupiter", dca: "jupiter", order_cancel: "jupiter",
  launch: "pump", lend: "kamino", lend_withdraw: "kamino", bet: "world", bet_sell: "world", combo: "world",
};

// ---------------------------------------------------------------- the card

// footer: "from my chat history" (the AI's whole history, not a count) plus Warhol's own tool-call count
export const FOOT: Record<string, string> = {
  en: "Built by my AI from my chat history and {t} Warhol tool calls",
  zh: "我的 AI 根据我的聊天记录和 {t} 次 Warhol 调用生成",
  "zh-Hant": "我的 AI 根據我的聊天紀錄和 {t} 次 Warhol 呼叫生成",
  ja: "私のチャット履歴と{t}回のWarhol呼び出しから、私のAIが作成",
  ko: "내 AI가 내 채팅 기록과 Warhol 호출 {t}번으로 만든 카드",
  es: "Hecha por mi IA con mi historial de chats y {t} llamadas a Warhol",
  pt: "Feito pela minha IA com meu histórico de chats e {t} chamadas ao Warhol",
  fr: "Créée par mon IA à partir de mon historique de chats et {t} appels Warhol",
  de: "Von meiner KI aus meinem Chatverlauf und {t} Warhol-Aufrufen erstellt",
  ru: "Собрано моим ИИ из моей истории чатов и {t} вызовов Warhol",
  ar: "أنشأها ذكائي الاصطناعي من سجل محادثاتي و{t} استدعاء لـ Warhol",
  hi: "मेरे AI ने मेरी चैट हिस्ट्री और {t} Warhol कॉल से बनाया",
  tr: "Yapay zekâm sohbet geçmişimden ve {t} Warhol çağrısından üretti",
  vi: "AI của tôi tạo từ lịch sử trò chuyện của tôi và {t} lần gọi Warhol",
  id: "Dibuat AI saya dari riwayat chat saya dan {t} panggilan Warhol",
  th: "AI ของฉันสร้างจากประวัติแชตของฉัน และการเรียก Warhol {t} ครั้ง",
};

export type PovInput = {
  lang: PovLang; skill_estimates?: SkillEstimates; ratio?: PovFormat; chats_read?: number; type_code?: string; type_runner_up?: string;
  recurring_topic?: string; topic_mentions?: number; best_question?: string; best_question_tool?: string;
  dumbest_question?: string; dumbest_note?: string; salary_usd_month?: number; role_guess?: string; name?: string; fresh?: boolean; interests?: { name: string; mentions: number }[]; print?: "paper" | "banana" | "ink";
};

const cut = (s: string | undefined, n: number) => { const t = (s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };
const quote = (s: string, cjk: boolean) => { const q = s.replace(/^["“”'「『]+|["“”'」』]+$/g, ""); return cjk ? `“${q}”` : `“${q}”`; };

/** Real questions from the person's own Warhol use, for when the AI gave none (never made up). */
async function realQuestions(userId: string): Promise<{ best: string | null; dumbest: string | null }> {
  const calls = await sql()`select tool, args from tool_calls where user_id = ${userId} and ok and tool not in ('agent_pov','agent_pov_types','wallet','recheck_intent','intent_status','positions','orders','automations','get_limits','deposit') order by at desc limit 60`.catch(() => []);
  const a = (r: { args: Record<string, unknown> }, k: string) => String(r.args?.[k] ?? "").slice(0, 30);
  const say = (r: { tool: string; args: Record<string, unknown> }): string | null => {
    switch (r.tool) {
      case "prepare_swap": return a(r, "to") ? `Swap ${a(r, "amount")} ${a(r, "from")} into ${a(r, "to")}?`.replace(/\s+/g, " ") : null;
      case "prepare_perp_order": return a(r, "symbol") ? `${a(r, "side") === "short" ? "Short" : "Long"} ${a(r, "symbol")} at ${a(r, "leverage") || "1"}x?` : null;
      case "prepare_bet": return a(r, "market") ? `Bet on “${a(r, "market")}”?` : null;
      case "prepare_launch": return a(r, "ticker") ? `Launch my own coin, $${a(r, "ticker")}?` : "Launch my own coin?";
      case "chart": return a(r, "symbol") || a(r, "coin") ? `Show me the ${a(r, "symbol") || a(r, "coin")} chart` : null;
      case "price": return a(r, "symbol") || a(r, "coin") ? `What's ${a(r, "symbol") || a(r, "coin")} at right now?` : null;
      case "token_research": return a(r, "query") || a(r, "token") ? `Is ${a(r, "query") || a(r, "token")} legit?` : null;
      case "trending": return "What's trending right now?";
      case "market_gap": return "Where do World and Phoenix disagree?";
      case "prepare_stake": return "Where do I stake my SOL?";
      case "prepare_lend": return "Where's the best yield for my USDC?";
      default: return null;
    }
  };
  const lines = (calls as { tool: string; args: Record<string, unknown> }[]).map(say).filter((x): x is string => Boolean(x));
  const freq = new Map<string, number>(); for (const l of lines) freq.set(l, (freq.get(l) ?? 0) + 1);
  const best = [...freq.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  const [broke] = await sql()`select kind, usd from intents where user_id = ${userId} and status = 'needs_funding' order by created_at desc limit 1`.catch(() => []);
  const [ghost] = broke ? [] : await sql()`select kind from intents where user_id = ${userId} and status in ('expired','cancelled') order by created_at desc limit 1`.catch(() => []);
  const verb = (k: string) => ({ swap: "swap", perp_open: "open a perp", bet: "place a bet", launch: "launch a coin", lend: "lend", stake: "stake" } as Record<string, string>)[k] ?? "trade";
  const dumbest = broke ? `Tried to ${verb(String(broke.kind))} $${Number(broke.usd ?? 0).toFixed(0)} with an empty wallet` : ghost ? `Set up a ${verb(String(ghost.kind))} and never confirmed it` : (lines.find((l) => l !== best) ?? null);
  return { best, dumbest };
}

/**
 * A person's card stays the same for a week, so asking twice (or in two chats) gives the same answer and the card
 * reads as truly theirs. Within the week: the same language returns the same card; another language keeps the same
 * character, numbers and apps. Only an explicit redo (fresh) draws a new one.
 */
export const CARD_LOCK_DAYS = 7;
export async function makePovCard(userId: string, input: PovInput) {
  if (!input.fresh) {
    const [prev] = await sql()`select id, payload, created_at from pov_cards where user_id = ${userId} and created_at > now() - make_interval(days => ${CARD_LOCK_DAYS}) order by created_at desc limit 1`;
    if (prev) {
      const p = prev.payload as { lang: string; name: string; pay: number | null; scores: number[]; type: { code: string }; top: { name: string; share: number }[] };
      const lang = (LANGS as readonly string[]).includes(input.lang) ? input.lang : "en";
      const rank = p.scores.map((x, k) => [x, k] as const).sort((a, b) => b[0] - a[0]);
      const keptUntil = new Date(new Date(prev.created_at).getTime() + CARD_LOCK_DAYS * 86_400_000).toISOString();
      if (p.lang === lang) {
        return { id: prev.id as string, payload: { ...(prev.payload as Awaited<ReturnType<typeof buildPovCard>>["payload"]), id: prev.id as string }, strongest: SKILL_EN[rank[0][1]], weakest: SKILL_EN[rank[rank.length - 1][1]], swapped: false, roleEn: String((prev.payload as { role?: string }).role ?? ""), filled: [] as string[], keptUntil };
      }
      const same: PovInput = { ...input, type_code: p.type.code, type_runner_up: undefined, salary_usd_month: p.pay ?? input.salary_usd_month, name: p.name,
        skill_estimates: Object.fromEntries(SKILL_KEYS.map((k, n) => [k, Math.round((p.scores[n] ?? 0.5) * 100)])) as SkillEstimates,
        interests: p.top.map((a) => ({ name: a.name, mentions: Math.max(1, a.share) })) };
      return { ...(await buildPovCard(userId, same)), keptUntil };
    }
  }
  return buildPovCard(userId, input);
}

async function buildPovCard(userId: string, input: PovInput) {
  const lang: PovLang = (LANGS as readonly string[]).includes(input.lang) ? input.lang : "en";
  const t = LABELS[lang];
  const cjk = /^(zh|zh-Hant|ja|ko)$/.test(lang);
  const [u] = await sql()`select u.id, u.label, u.display_name, u.login_kind, u.created_at, w.address,
      (select count(*) from users x where x.created_at <= u.created_at) as no
    from users u join wallets w on w.user_id = u.id where u.id = ${userId}`;
  if (!u) throw new Error("No Warhol account");

  const { v, estimated, hasRole, supported, s } = await scores(userId, input.skill_estimates);
  const filled: string[] = [];

  // personality: the agent's pick unless Warhol's own log contradicts it; none given, Warhol picks from the log
  let first = input.type_code ? typeBy(input.type_code) : null;
  const second = input.type_runner_up ? typeBy(input.type_runner_up) : null;
  if (!first && second) first = second;
  if (!first) {
    const pick = (Object.keys(LOG_CHECK).find((c) => s.done >= PRIOR_WEIGHT && LOG_CHECK[c](s) && c !== "APE-R") ?? "ALFA"); // ALFA, the kit's default type
    first = typeBy(pick) ?? TYPES[0];
    filled.push("the personality");
  }
  let ty: PovType = first, swapped = false;
  const check = LOG_CHECK[first.code];
  if (s.perps >= PRIOR_WEIGHT && check && !check(s) && second) { ty = second; swapped = true; }
  const [tName, tLine] = ty.i18n[lang] ?? ty.i18n.en;

  // role and pay from the top two skills
  const order = v.map((x, k) => [x, k] as const).sort((a, b) => b[0] - a[0]);
  const rankedSkills = order.filter(([,k]) => supported[k]);
  const pair = hasRole ? rankedSkills.slice(0, 2).map(([,k]) => k).sort().join("-") : "0-1";
  const role = ROLES[pair];
  const avg = v.reduce((a, b) => a + b, 0) / 5;
  // the agent's own estimate from the user's whole chat history wins; the skill bands are the fallback
  const agentPay = input.salary_usd_month != null ? Math.round(input.salary_usd_month / 100) * 100 : null;
  const pay = agentPay ?? Math.round((role.band[0] + (role.band[1] - role.band[0]) * avg) / 100) * 100;
  const roleGuess = cut(input.role_guess, 40);
  const showPay = true; // a card never shows an empty salary; thin evidence is already labelled "Estimate"

  // apps: what the agent says the user asks about, plus what they did through Warhol
  const counts = new Map<Proj, number>();
  for (const it of input.interests ?? []) {
    const p = findProject(it.name);
    if (p) counts.set(p, (counts.get(p) ?? 0) + Math.max(1, Math.min(10_000, Math.round(it.mentions || 1))));
  }
  const used = await sql()`select kind, count(*) as n from intents where user_id = ${userId} and status = 'done' and created_at > now() - interval '90 days' group by kind`;
  const activity = new Map<Proj, number>();
  for (const row of used) {
    const project = byId(KIND_APP[row.kind as string]);
    if (project) activity.set(project, (activity.get(project) ?? 0) + Number(row.n));
  }
  // A one-off transaction is not a recurring interest. Normalize chat mentions and completed moves
  // separately, so counts estimated from memory needn't use the same units as on-chain activity.
  const mentions = [...counts.values()].reduce((sum, n) => sum+n, 0);
  if (mentions) for (const [project,n] of counts) counts.set(project, PRIOR_WEIGHT*n/mentions);
  // what the person discusses (from the AI's chat history) leads; Warhol activity adds a little, or leads only
  // when the AI named nothing
  const actTotal = [...activity.values()].reduce((a, n) => a + n, 0) || 1;
  for (const [project,n] of activity) if (n >= 2) counts.set(project, (counts.get(project) ?? 0) + (mentions ? PRIOR_WEIGHT * 0.25 : PRIOR_WEIGHT) * n / actTotal);
  const usedApps = new Set(used.map((r) => KIND_APP[r.kind as string]).filter(Boolean));
  const fillers = new Set<Proj>();
  // a card always lists three apps: if the AI and the log name fewer, fill with Warhol's own starting set
  for (const id of ["jupiter", "phoenix", "world", "pump", "solana"]) {
    if (counts.size >= 3) break;
    const p = byId(id);
    if (p && !counts.has(p)) { counts.set(p, 0.05); fillers.add(p); }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const total = ranked.reduce((a, [, n]) => a + n, 0) || 1;
  // percentages are shared only among apps the person really uses or discussed; filler apps show none
  const realTotal = ranked.filter(([p]) => !fillers.has(p)).reduce((a, [, n]) => a + n, 0);
  const top = ranked.map(([p, n]) => ({ name: p.name, id: p.id, sub: cut(p.cat + (p.chain ? ", " + p.chain : ""), cjk ? 16 : 34), share: fillers.has(p) || !realTotal ? 0 : Math.max(1, Math.round((n / realTotal) * 100)) }));
  const taken = ranked.map(([p]) => p);
  const gems: { name: string; id: string; sub: string }[] = [];
  for (const [p] of ranked) {
    const g = gemFor(p, [...taken, ...P.filter((q) => usedApps.has(q.id))], hash(userId) % 97);
    if (g) { taken.push(g); gems.push({ name: g.name, id: g.id, sub: cut(String(t.like).replace("{x}", p.name), cjk ? 16 : 34) }); }
  }

  // what the agent left out, Warhol fills from its own log (language-neutral where it can be)
  let topic = input.recurring_topic, topicCount = input.topic_mentions;
  if (!topic) {
    const [c] = await sql()`select c, count(*) as n from tool_calls, unnest(coins) c where user_id = ${userId} and ok and tool in ('price', 'chart', 'token_research') and at > now() - interval '90 days' group by c having count(distinct id) >= 2 order by n desc, c limit 1`;
    topic = c ? String(c.c) : "SOL"; topicCount = c ? Number(c.n) : undefined; filled.push("the topic");
  }
  // questions the AI left out are never invented: they come from what this person really asked Warhol to do
  const real = input.best_question && input.dumbest_question ? null : await realQuestions(userId);
  const none = lang === "en" ? "Not enough chats yet" : "—";
  const best = input.best_question || real?.best || none;
  const dumbest = input.dumbest_question || real?.dumbest || none;
  if (!input.best_question || !input.dumbest_question) filled.push("the questions");

  const calls = s.calls + (await sql()`select count(*) as n from intents where user_id = ${userId}`)[0].n * 1;
  const n = (x: number) => x.toLocaleString(NUMLOC[lang] || "en-US");
  const topicNote = topicCount && topicCount > 1 ? String(t.q1c).replace(/\d+/, n(Math.round(topicCount))) : "";
  const bestTool = input.best_question_tool && /^[a-z_]{3,40}$/.test(input.best_question_tool) ? input.best_question_tool : null;
  const publicLabel = typeof u.label === "string" && !/[^@\s]+@[^@\s]+/.test(u.label) ? u.label : "";
  // the name on a public card: the one set on Warhol, else what the AI calls them (never an email or a link)
  const agentName = typeof input.name === "string" && !/@|https?:|www\.|\d{5,}/i.test(input.name) ? input.name.replace(/[<>"]/g, "").trim() : "";
  const name = cut((u.display_name as string) || agentName || publicLabel || "Anon", 24);
  const handle = publicLabel ? "@" + cut(publicLabel.replace(/^@|\s+/g, "").toLowerCase(), 18) : `${String(u.address).slice(0, 4)}…${String(u.address).slice(-4)}`;
  const now = new Date();

  const payload = {
    v: 1, lang, ratio: input.ratio ?? "16:9", rtl: Boolean(t.rtl), print: input.print ?? "paper",
    labels: { estimate: ESTIMATE_LABEL[lang], badge: t.badge, map: t.map, sk: t.sk, pers: t.pers, sal: t.sal, per: t.per, rl: t.rl, q1t: t.q1t, q2t: t.q2t, q3t: t.q3t, d1t: t.d1t, d2t: t.d2t, foot: FOOT[lang] ?? t.foot, cta: t.cta, sh: t.sh, sv: t.sv, ex: t.ex, numloc: NUMLOC[lang] || lang },
    name, handle, no: String(Number(u.no)).padStart(6, "0"), date: `${now.getUTCFullYear()}.${String(now.getUTCMonth() + 1).padStart(2, "0")}`,
    scores: v.map((x) => Math.round(x * 100) / 100), estimated,
    type: { code: ty.code, name: tName, line: tLine, img: ty.img, i: TYPES.indexOf(ty) },
    pay: showPay ? pay : null, role: roleGuess || localizedRole(lang, pair, lang === "zh" ? role.zh : role.en),
    topic: cut(topic, cjk ? 18 : 44), topicNote,
    best: best === none ? none : quote(cut(best, cjk ? 40 : 85), cjk), bestTool,
    dumbest: dumbest === none ? none : quote(cut(dumbest, cjk ? 40 : 85), cjk), dumbestNote: cut(input.dumbest_note, cjk ? 14 : 28),
    top, gems,
    // chats the AI read; if it did not say, the days this person used Warhol from an AI (never a bare "1")
    chats: input.chats_read && input.chats_read > 1 ? Math.round(input.chats_read)
      : Math.max(Number((await sql()`select count(distinct date_trunc('day', at)) as n from tool_calls where user_id = ${userId}`)[0]?.n ?? 0), Math.round(input.chats_read || 1), 1), calls,
  };
  const cardId = id("pov");
  await sql()`insert into pov_cards (id, user_id, payload) values (${cardId}, ${userId}, ${JSON.stringify(payload)})`;
  const strongest = hasRole ? SKILL_EN[rankedSkills[0][1]] : null, weakest = hasRole ? SKILL_EN[rankedSkills[rankedSkills.length - 1][1]] : null;
  return { id: cardId, payload: { ...payload, id: cardId }, strongest, weakest, swapped, roleEn: roleGuess || role.en, filled };
}

export async function getPovCard(cardId: string) {
  if (!/^pov_[A-Za-z0-9_-]{4,64}$/.test(cardId)) return null;
  const [r] = await sql()`select payload from pov_cards where id = ${cardId}`;
  return r ? { ...(r.payload as Awaited<ReturnType<typeof makePovCard>>["payload"]), id: cardId } : null;
}
