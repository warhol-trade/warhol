import { leaderboard, myPoints } from "@warhol/core/points";
import { requireUser } from "../session";

const headers = { "cache-control": "private, no-store" };

/** Points page: my points, my referral code, and the weekly (or all-time) leaderboard. */
export async function GET(req: Request) {
  const u = await requireUser();
  if (u instanceof Response) return Response.json({ error: "Sign in again." }, { status: 401, headers });
  const period = new URL(req.url).searchParams.get("period") === "all" ? "all" : "week";
  try {
    const [me, board] = await Promise.all([myPoints(u), leaderboard(period, 50)]);
    return Response.json({ me, board: board.map(({ userId, ...b }) => ({ ...b, you: userId === u })), period }, { headers });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500, headers });
  }
}
