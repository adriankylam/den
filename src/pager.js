// The pager: one Durable Object whose alarm repeats emergency alerts until acknowledged, and
// once a day deletes history older than keep_days. No cron needed (the account's cron
// slots are all used). SQLite-backed, so it runs on Workers Free.
import { DurableObject } from 'cloudflare:workers';
import { ensureSchema } from './db.js';
import { runPager } from './send.js';

export class Pager extends DurableObject {
  // Run at `at` (or sooner, if an earlier alarm is already set).
  async wake(at) {
    const cur = await this.ctx.storage.getAlarm();
    const when = Math.max(Date.now() + 1000, Number(at) || Date.now());
    if (!cur || when < cur) await this.ctx.storage.setAlarm(when);
    return true;
  }

  async alarm() {
    await ensureSchema(this.env.DB);
    const next = await runPager(this.env);
    await this.ctx.storage.setAlarm(Math.max(Date.now() + 5000, next));
  }
}
