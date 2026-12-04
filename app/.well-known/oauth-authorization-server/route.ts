import { authServerMetadata } from "@/lib/oauth";

export const dynamic = "force-dynamic";
export function GET() {
  return Response.json(authServerMetadata(), { headers: { "access-control-allow-origin": "*" } });
}
export function OPTIONS() {
  return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
}
