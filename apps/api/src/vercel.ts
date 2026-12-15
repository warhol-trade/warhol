// The API as a Vercel Node function: the same Hono app, behind a Node request listener.
import { getRequestListener } from "@hono/node-server";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { app } from "./app";

// Node gives each address family 250 ms to connect by default; far hosts (Telegram from Sydney) need longer.
setDefaultAutoSelectFamilyAttemptTimeout(2000);

export default getRequestListener(app.fetch);
