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

  devices() { return this.store.devices(); }
  addDevice(row) { return this.store.addDevice(row); }
  removeDevice(id) { return this.store.removeDevice(id); }
  // One call for the app: checks the key and answers in the same trip. null = not linked.
  forDevice(hash, ask, ...args) {
    const device = this.store.device(hash);
    if (!device) return null;
    if (ask === 'unlink') return { ok: this.store.removeDevice(device.id) };
    return ask === 'history' ? this.store.history(...args) : this.store.status();
  }
}
