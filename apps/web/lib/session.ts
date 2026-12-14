import "server-only";
import { cookies } from "next/headers";
import { SESSION_COOKIE, verifySession } from "@warhol/core/session";

/** Read-only: pages still rendered by the web app look up who is signed in. Sign-in/out lives in the API. */
export async function sessionUserId(): Promise<string | null> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}
