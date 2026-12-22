// Dogear's old reminder clock, on its way out: reminders moved to the dogear-tasks Worker
// (../dogear-tasks/src/reminders.js). Its last alarm was set before the move, so when that rings
// it tells the new clock how far it got, then clears itself. It never sends anything.
// Once that has happened this class can go, with a "deleted_classes" migration in wrangler.jsonc.
export class Reminders {
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }

  async fetch() { await this.handOver(); return new Response('ok'); }

  // If the new clock can't be reached this throws, and Cloudflare rings the alarm again.
  async alarm() { await this.handOver(); }

  async handOver() {
    const sentUntil = (await this.state.storage.get('sentUntil')) || null;
    const res = await this.env.REMINDERS.get(this.env.REMINDERS.idFromName('main')).fetch('https://reminders/kick', { method: 'POST', body: JSON.stringify({ sentUntil }) });
    if (!res.ok) throw new Error(`The new clock answered ${res.status}`);
    await this.state.storage.deleteAlarm();
    await this.state.storage.deleteAll();
  }
}
