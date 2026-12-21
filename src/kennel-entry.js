// For Kennel only, over its SHEEPDOG service binding (RPC, not reachable from the web):
//   await env.SHEEPDOG.summary()  ->  see summary.js
// It can read this one summary and nothing else.
import { WorkerEntrypoint } from 'cloudflare:workers';
import { summary } from './summary.js';

export class SheepdogSummary extends WorkerEntrypoint {
  async summary() {
    return summary(await this.env.FLOCK.get(this.env.FLOCK.idFromName('home')).status());
  }

  async fetch() { return new Response('Use summary() over RPC', { status: 404 }); }
}
