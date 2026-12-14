/**
 * Warhol worker: runs due automations at the top of every minute. Its own process, so a slow round
 * (a swap waiting for confirmation) never holds up the API. Rounds are claimed in the database
 * (claiming moves next_run_at), so a second worker or a manual tick can never run one twice.
 */
import { runDue } from "@warhol/core/automations";
import { flushMeter, installMeter } from "@warhol/core/meter";

installMeter();

const EVERY_MS = 60_000;
let stopping = false;
let running: Promise<void> | null = null;

async function tick() {
  const at = new Date().toISOString();
  try {
    const ran = await runDue(8);
    console.log(JSON.stringify({ at, ran: ran.map((r) => ({ id: r.id, status: r.result.status, reason: r.result.reason })) }));
  } catch (e) {
    console.error(at, "tick failed:", (e as Error).message);
  }
  await flushMeter().catch(() => null);
}

async function loop() {
  while (!stopping) {
    running = tick();
    await running;
    running = null;
    const wait = EVERY_MS - (Date.now() % EVERY_MS) + 1_000; // just after the next minute starts
    await new Promise((r) => setTimeout(r, wait));
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    stopping = true;
    if (running) await running; // let a round in progress finish before exiting
    process.exit(0);
  });
}
console.log("warhol worker started");
void loop();
