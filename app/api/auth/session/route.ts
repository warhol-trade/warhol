import { sessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Cheap "am I signed in?" for pages that are pre-built (the sign-in page). */
export async function GET() {
  return Response.json({ signedIn: Boolean(await sessionUserId()) }, { headers: { "cache-control": "no-store" } });
}
