import { ensureSessionMarker, sessionUserId } from "../session";


/** Cheap "am I signed in?" for pages that are pre-built (the sign-in page). */
export async function GET() {
  const signedIn = Boolean(await sessionUserId());
  if (signedIn) ensureSessionMarker();
  return Response.json({ signedIn }, { headers: { "cache-control": "no-store" } });
}
