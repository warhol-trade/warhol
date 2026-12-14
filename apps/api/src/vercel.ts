// The API as a Vercel Node function: the same Hono app, behind a Node request listener.
import { getRequestListener } from "@hono/node-server";
import { app } from "./app";

export default getRequestListener(app.fetch);
