// The Content-Security-Policy lines from _headers that apply to a path (all of
// them, as Cloudflare sends them), so CSP violations show up as page errors.
export function cspFor(headers) {
  const rules = [];
  let pat = null;
  for (const line of headers.split('\n')) {
    if (line.startsWith('/')) pat = new RegExp('^' + line.trim().replace(/[.]/g, '\\.').replace(/\*/g, '.*') + '$');
    else if (pat && /^\s+Content-Security-Policy:/.test(line)) rules.push([pat, line.slice(line.indexOf(':') + 1).trim()]);
  }
  return (path) => rules.filter(([re]) => re.test(path)).map(([, v]) => v).join(', ');
}
