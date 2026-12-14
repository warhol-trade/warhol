import { sessionUserId } from "../session";
import { getClient, issueCode, linkAgent } from "@warhol/core/oauth";
import { env } from "@warhol/core/env";

export async function POST(req: Request) {
  const f = await req.formData();
  const g = (k: string) => (f.get(k) as string | null) ?? "";
  const userId = await sessionUserId();
  if (!userId) return Response.redirect(`${env.publicUrl}/login`, 303);
  const client = await getClient(g("client_id"));
  const redirectUri = g("redirect_uri");
  if (!client || !client.redirectUris.includes(redirectUri)) return new Response("Unknown app or redirect", { status: 400 });
  const to = new URL(redirectUri);
  if (g("state")) to.searchParams.set("state", g("state"));
  if (g("decision") !== "allow") {
    to.searchParams.set("error", "access_denied");
    return Response.redirect(to.toString(), 303);
  }
  const code = await issueCode({ clientId: client.clientId, userId, redirectUri, codeChallenge: g("code_challenge"), scope: g("scope") || null, resource: g("resource") || null });
  await linkAgent(userId, client);
  to.searchParams.set("code", code);
  to.searchParams.set("iss", env.publicUrl);
  return Response.redirect(to.toString(), 303);
}
