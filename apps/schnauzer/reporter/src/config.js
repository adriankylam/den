// Settings come from environment variables only (set in Portainer, never in Git).
//
//   SCHNAUZER_URL           https://schnauzer.adrianlam.com
//   SCHNAUZER_KEY           the reporter's key (Schnauzer keeps only its SHA-256)
//   HOSTS                  one per host, comma-separated: "Name;Portainer environment;Glances URL"
//                          Glances may be left out: "Name;environment"
//   PORTAINER_URL          https://<address>:9443
//   PORTAINER_KEY          access token of a read-only (Helpdesk) Portainer user
//   PORTAINER_CERT_SHA256  fingerprint of Portainer's self-signed certificate
//   KUMA_URL, KUMA_PAGE    Uptime Kuma's address and status page slug
//   SABNZBD_URL, SABNZBD_KEY
//   INTERVAL_SECONDS       default 60 (30 to 300)
// A source that isn't set is left out of the report.

const trim = (v) => String(v || '').trim().replace(/\/+$/, '');

export function parseHosts(text) {
  return String(text || '').split(',').map((s) => s.trim()).filter(Boolean).map((entry) => {
    const [name, environment, glances] = entry.split(';').map((s) => s.trim());
    if (!name || !environment) throw new Error('HOSTS: each entry is "Name;Portainer environment;Glances URL"');
    return { name, environment, glances: trim(glances) || null };
  });
}

export function loadConfig(env) {
  const url = trim(env.SCHNAUZER_URL);
  if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(url)) throw new Error('SCHNAUZER_URL must start with https://');
  const key = String(env.SCHNAUZER_KEY || '').trim();
  if (key.length < 32) throw new Error('SCHNAUZER_KEY is missing or too short');
  const hosts = parseHosts(env.HOSTS);
  if (!hosts.length) throw new Error('HOSTS is empty');

  let portainer = null;
  if (env.PORTAINER_URL) {
    portainer = { url: trim(env.PORTAINER_URL), key: String(env.PORTAINER_KEY || '').trim(), cert: fingerprint(env.PORTAINER_CERT_SHA256) };
    if (!portainer.key) throw new Error('PORTAINER_KEY is missing');
    if (!/^https:\/\//.test(portainer.url)) throw new Error('PORTAINER_URL must start with https://');
    if (!portainer.cert) throw new Error('PORTAINER_CERT_SHA256 must be the certificate\'s SHA-256 fingerprint (64 hex digits)');
  }
  const kuma = env.KUMA_URL ? { url: trim(env.KUMA_URL), page: String(env.KUMA_PAGE || 'homepage').trim() } : null;
  const sabnzbd = env.SABNZBD_URL ? { url: trim(env.SABNZBD_URL), key: String(env.SABNZBD_KEY || '').trim() } : null;
  const interval = Math.min(300, Math.max(30, Number(env.INTERVAL_SECONDS) || 60)) * 1000;
  return {
    url, key, hosts, portainer, kuma, sabnzbd, interval,
    // Never allowed to appear in a report, whatever a source returns.
    secrets: [key, portainer?.key, sabnzbd?.key].filter((s) => s && s.length >= 8),
  };
}

// "AA:BB:..", "sha256 Fingerprint=AA:BB.." or plain hex -> lower-case hex, or null.
export function fingerprint(value) {
  const hex = String(value || '').replace(/^.*=/, '').replace(/[^0-9a-f]/gi, '').toLowerCase();
  return hex.length === 64 ? hex : null;
}
