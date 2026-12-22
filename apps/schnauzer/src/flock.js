// The one Durable Object: the latest report, history, open problems and activity, plus the
// alarm that notices when reports stop.
import { DurableObject } from 'cloudflare:workers';
import { Store } from './store.js';

export class Flock extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new Store(ctx.storage, async (alert) => {
      if (!env.HOWL) throw new Error('Howl is not connected');
      const r = await env.HOWL.send(alert);
      if (r?.status !== 1) throw new Error(`Howl refused: ${JSON.stringify(r?.errors || r).slice(0, 200)}`);
    });
  }

  report(report) { return this.store.report(report); }
  status() { return this.store.status(); }
  history(host, hours) { return this.store.history(host, hours); }
  alarm() { return this.store.alarm(); }

  // iPhones linked before Collar kept them (devices.js).
  oldDevice(hash) { return this.store.oldDevice(hash); }
  oldDevices() { return this.store.oldDevices(); }
  removeOldDevice(id) { return this.store.removeOldDevice(id); }
}
