// Healthy while a report was accepted in the last five minutes.
import { readFileSync } from 'node:fs';
let last = 0;
try { last = Number(readFileSync(process.env.HEARTBEAT_FILE || '/tmp/last-report', 'utf8')); } catch {}
process.exit(Date.now() - last < 5 * 60_000 ? 0 : 1);
