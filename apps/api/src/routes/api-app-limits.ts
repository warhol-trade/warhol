import { requireUser } from "../session";
import { setLimits } from "@warhol/core/users";

export async function POST(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return u;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const pick = (k: string) => (typeof b[k] === "number" && Number.isFinite(b[k]) ? (b[k] as number) : undefined);
  const next = await setLimits(u, {
    ...(pick("perActionUsd") !== undefined ? { perActionUsd: pick("perActionUsd") } : {}),
    ...(pick("perDayUsd") !== undefined ? { perDayUsd: pick("perDayUsd") } : {}),
    ...(pick("maxLeverage") !== undefined ? { maxLeverage: pick("maxLeverage") } : {}),
    ...(typeof b.paused === "boolean" ? { paused: b.paused } : {}),
    ...(typeof b.worldGuard === "boolean" ? { worldGuard: b.worldGuard } : {}),
    ...(b.autopilot && typeof b.autopilot === "object" ? { autopilot: (() => {
      const o = b.autopilot as Record<string, unknown>;
      const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
      return { ...(typeof o.on === "boolean" ? { on: o.on } : {}), ...(n(o.perTradeUsd) !== undefined ? { perTradeUsd: n(o.perTradeUsd) } : {}), ...(n(o.perDayUsd) !== undefined ? { perDayUsd: n(o.perDayUsd) } : {}) } as never;
    })() } : {}),
  });
  return Response.json({ limits: next });
}
