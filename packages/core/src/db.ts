import postgres from "postgres";
import { env } from "./env";

/** Tagged-template SQL like the old Neon client: any JS value as a parameter, rows back as plain records. */
type Sql = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (strings: TemplateStringsArray, ...params: any[]): postgres.PendingQuery<postgres.Row[]>;
  begin: postgres.Sql["begin"];
  end: postgres.Sql["end"];
};

// Warhol passes JSON to json/jsonb columns already stringified (as the Neon client expected): send strings as they are.
const json = {
  to: 114,
  from: [114, 3802],
  serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
  parse: (x: string) => JSON.parse(x),
};

// One pool per process (Warhol runs as a long-lived Node server next to its Postgres).
const g = globalThis as unknown as { __warholSql?: Sql };
export function sql(): Sql {
  // a transaction pooler (Supabase :6543, used from Vercel) allows no prepared statements; serverless keeps few connections
  const pooled = /:6543\//.test(env.databaseUrl);
  if (!g.__warholSql) g.__warholSql = postgres(env.databaseUrl, { max: process.env.VERCEL ? 3 : 10, idle_timeout: 60, prepare: !pooled, onnotice: () => {}, transform: { undefined: null }, types: { json } }) as unknown as Sql;
  return g.__warholSql;
}
