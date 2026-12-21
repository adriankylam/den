// Reading from the sources at home. Only GET exists here, on purpose: this version of the
// reporter has no code that can change anything.
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';

const MAX_BYTES = 8 * 1024 * 1024;

// Portainer's certificate is self-signed, so it is checked against a pinned fingerprint
// instead of a certificate authority. The check runs before any request (and so before the
// access token) is sent.
export function pinnedAgent(cert) {
  const agent = new https.Agent({ keepAlive: false });
  agent.createConnection = (options, done) => {
    const socket = tls.connect({ ...options, rejectUnauthorized: false });
    const fail = (err) => { socket.destroy(); done(err); };
    socket.once('error', fail);
    socket.once('secureConnect', () => {
      const seen = String(socket.getPeerCertificate().fingerprint256 || '').replace(/:/g, '').toLowerCase();
      if (seen !== cert) return fail(new Error('certificate does not match PORTAINER_CERT_SHA256'));
      socket.removeListener('error', fail);
      done(null, socket);
    });
  };
  return agent;
}

export function getJson(url, { headers = {}, agent, timeout = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.request(url, { method: 'GET', headers: { accept: 'application/json', ...headers }, agent }, (res) => {
      if (res.statusCode !== 200) { res.resume(); clearTimeout(timer); return reject(new Error(`HTTP ${res.statusCode}`)); }
      const parts = [];
      let size = 0;
      res.on('data', (d) => {
        size += d.length;
        if (size > MAX_BYTES) req.destroy(new Error('answer too large'));
        else parts.push(d);
      });
      res.on('end', () => {
        clearTimeout(timer);
        try { resolve(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { reject(new Error('not JSON')); }
      });
      res.on('error', (e) => { clearTimeout(timer); reject(e); });
    });
    // One deadline for the whole exchange, connecting included.
    const timer = setTimeout(() => req.destroy(new Error('timed out')), timeout);
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
    req.end();
  });
}
