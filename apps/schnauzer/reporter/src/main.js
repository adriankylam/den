// Reports to Schnauzer once a minute. It only makes outgoing requests and listens on nothing.
import { writeFileSync } from 'node:fs';
import { loadConfig } from './config.js';
import { buildReport, sendReport } from './report.js';

const BEAT = process.env.HEARTBEAT_FILE || '/tmp/last-report'; // read by the healthcheck

// The same message is logged once until it changes, so a source that is down for a day
// doesn't fill the log. Messages never include addresses or keys.
let quiet = new Map();
const log = (text) => {
  const key = text.split(':')[0];
  if (quiet.get(key) === text) return;
  quiet.set(key, text);
  console.log(new Date().toISOString(), text);
};

let config;
try { config = loadConfig(process.env); } catch (err) { console.error(`Settings: ${err.message}`); process.exit(1); }

let stopping = false;
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stopping = true; process.exit(0); });

console.log(new Date().toISOString(), `Reporting ${config.hosts.length} hosts every ${config.interval / 1000} s`);
while (!stopping) {
  const started = Date.now();
  try {
    await sendReport(config, await buildReport(config, { log }));
    writeFileSync(BEAT, String(Date.now()));
    log('sending: ok');
  } catch (err) {
    log(`sending: ${err.name === 'TimeoutError' ? 'timed out' : err.message}`);
  }
  await new Promise((r) => setTimeout(r, Math.max(1000, config.interval - (Date.now() - started))));
}
