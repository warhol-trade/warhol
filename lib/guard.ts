import "server-only";
import { sessionUserId } from "./session";

export async function requireUser(): Promise<string | Response> {
  const id = await sessionUserId();
  return id ?? Response.json({ error: "Sign in again." }, { status: 401 });
}
