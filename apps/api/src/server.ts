// The API on our own server: the same app as on Vercel, served by Node on 127.0.0.1.
import { serve } from "@hono/node-server";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { app } from "./app";

// Node gives each address family 250 ms to connect by default; far hosts (Telegram from Sydney) need longer.
setDefaultAutoSelectFamilyAttemptTimeout(2000);

const port = Number(process.env.PORT ?? 4420);
const server = serve({ fetch: app.fetch, port, hostname: process.env.HOST ?? "127.0.0.1" }, (i) => console.log(`warhol api on ${i.address}:${i.port}`));
// long MCP tool calls (signing, confirmations) can take minutes
server.setTimeout?.(310_000);
for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => server.close(() => process.exit(0)));
