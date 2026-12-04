import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { env } from "./env";

let _sql: NeonQueryFunction<false, false> | null = null;
export function sql() {
  if (!_sql) _sql = neon(env.databaseUrl);
  return _sql;
}
