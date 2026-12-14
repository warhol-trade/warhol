import { readFileSync } from "node:fs";
import postgres from "postgres";

const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
const text = readFileSync(new URL("../packages/core/db/schema.sql", import.meta.url), "utf8");
const statements = text
  .split(/;\s*$/m)
  .map((s) => s.replace(/^\s*--.*$/gm, "").trim())
  .filter(Boolean);
for (const s of statements) await sql.unsafe(s);
console.log(`applied ${statements.length} statements`);
await sql.end();
