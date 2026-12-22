// Pictures and documents. The bytes live in R2 (m/<tree>/f/<path>, and a small preview at
// m/<tree>/t/<path> made by the browser); a media record (OBJE) says which file it uses with
// "1 FILE <path>". Files are only ever served through their media record, after the same
// privacy check as the record itself.

import { json, error } from '../../../packages/kit/http.js';
import { can, visibility, treeSettings } from './privacy.js';
import { getGraph } from './graph.js';
import { parse, all } from '../public/assets/gedcom.js';

export const MAX_FILE = 50 * 1024 * 1024;
const TYPES = /^(image\/(jpeg|png|gif|webp|avif|heic|heif|tiff|bmp|svg\+xml)|application\/pdf|audio\/(mpeg|mp4|wav|ogg)|video\/(mp4|quicktime|webm)|text\/plain)$/;

// "C:\photos\..\x.jpg" or "./media/x.jpg" -> "media/x.jpg"; null if unusable.
export function cleanPath(p) {
  let s = String(p || '').replace(/\\/g, '/').replace(/^[a-z]:\//i, '').replace(/^(\.\/|\/)+/, '').trim();
  if (!s || s.length > 400) return null;
  const parts = s.split('/').filter((x) => x && x !== '.');
  if (parts.some((x) => x === '..')) return null;
  s = parts.join('/');
  return s || null;
}
const key = (tree, path, thumb) => `m/${tree}/${thumb ? 't' : 'f'}/${path}`;

function typeFor(path, given) {
  if (given && TYPES.test(given)) return given;
  const ext = (/\.([a-z0-9]+)$/i.exec(path) || [])[1] || '';
  const map = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', txt: 'text/plain' };
  return map[ext.toLowerCase()] || null;
}

export const mediaRoutes = {
  // Upload: PUT ?path=media/x.jpg[&thumb=1], body = the file.
  'PUT /api/v1/trees/:t/media': async (req, env, ctx, p, url) => {
    if (!can(ctx.member, 'edit')) return error(403, 'read_only', 'Your role can\'t add pictures');
    if (!env.FILES) return error(503, 'no_storage', 'File storage isn\'t set up (the FILES bucket)');
    const path = cleanPath(url.searchParams.get('path'));
    if (!path) return error(400, 'bad_path', 'Give the file a name');
    const thumb = url.searchParams.get('thumb') === '1';
    const type = thumb ? 'image/jpeg' : typeFor(path, (req.headers.get('content-type') || '').split(';')[0].trim());
    if (!type) return error(415, 'bad_type', 'Pictures, PDFs, sound and video only');
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_FILE) return error(413, 'too_big', 'Files can be up to 50 MB');
    const tree = ctx.tree.id;
    const existing = await env.DB.prepare('SELECT key, size FROM media WHERE tree = ? AND key = ?').bind(tree, path).first();
    // Someone whose changes wait for review may add new files but not replace existing ones.
    if (existing && !thumb && !can(ctx.member, 'publish')) return error(409, 'exists', 'A file with that name exists. Pick another name.');
    const buf = await req.arrayBuffer();
    if (buf.byteLength > MAX_FILE) return error(413, 'too_big', 'Files can be up to 50 MB');
    if (!buf.byteLength) return error(400, 'empty', 'The file is empty');
    if (thumb && !existing) return error(404, 'not_found', 'Upload the file before its preview');
    await env.FILES.put(key(tree, path, thumb), buf, { httpMetadata: { contentType: type } });
    const now = Date.now();
    if (thumb) await env.DB.prepare('UPDATE media SET thumb = 1 WHERE tree = ? AND key = ?').bind(tree, path).run();
    else {
      await env.DB.prepare(`INSERT INTO media (tree, key, path, type, size, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(tree, key) DO UPDATE SET type = excluded.type, size = excluded.size, thumb = 0, created_at = excluded.created_at, created_by = excluded.created_by`)
        .bind(tree, path, path, type, buf.byteLength, now, ctx.user.email).run();
    }
    return json({ ok: true, path, size: buf.byteLength });
  },

  // A media record's file: ?n=<which FILE, from 0>&thumb=1
  'GET /api/v1/trees/:t/media/:xref': async (req, env, ctx, p, url) => {
    if (!env.FILES) return error(404, 'not_found', 'No file');
    const tree = ctx.tree.id;
    const g = await getGraph(env, tree, ctx.tree.rev, ctx);
    if (!g.recs[p.xref] || g.recs[p.xref][0] !== 'OBJE') return error(404, 'not_found', 'No such picture');
    const v = visibility(g, ctx.member, treeSettings(ctx.tree.settings));
    if (v.vis(p.xref) !== 'full') return error(404, 'not_found', 'No such picture');
    const rec = await env.DB.prepare('SELECT gedcom FROM records WHERE tree = ? AND xref = ?').bind(tree, p.xref).first();
    if (!rec) return error(404, 'not_found', 'No such picture');
    const files = all(parse(rec.gedcom), 'FILE');
    const f = files[Number(url.searchParams.get('n')) || 0];
    const path = f ? cleanPath(f.value) : null;
    if (!path) return error(404, 'not_found', 'This media record has no file');
    const thumb = url.searchParams.get('thumb') === '1';
    let obj = await env.FILES.get(key(tree, path, thumb));
    if (!obj && thumb) obj = await env.FILES.get(key(tree, path, false));
    if (!obj) return error(404, 'missing', 'The file hasn\'t been uploaded');
    const type = (obj.httpMetadata && obj.httpMetadata.contentType) || typeFor(path) || 'application/octet-stream';
    const name = path.split('/').pop().replace(/["\r\n]/g, '');
    const headers = {
      'content-type': type,
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
      // SVGs and PDFs could carry scripts: never run them on this site.
      'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'content-disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    };
    if (obj.httpEtag) headers.etag = obj.httpEtag;
    return new Response(obj.body, { headers });
  },

  // Every stored file (managers): for the Storage page and the missing-files check.
  'GET /api/v1/trees/:t/media-files': async (req, env, ctx, p, url) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can see storage');
    const after = url.searchParams.get('after') || '';
    const { results } = await env.DB.prepare('SELECT path, type, size, thumb, created_at, created_by FROM media WHERE tree = ? AND key > ? ORDER BY key LIMIT 1000').bind(ctx.tree.id, after).all();
    return json({ files: results, next: results.length === 1000 ? results[results.length - 1].path : null });
  },

  'DELETE /api/v1/trees/:t/media-files': async (req, env, ctx, p, url) => {
    if (!can(ctx.member, 'manage')) return error(403, 'not_manager', 'Only managers can delete files');
    const path = cleanPath(url.searchParams.get('path'));
    if (!path) return error(400, 'bad_path', 'Which file?');
    await env.DB.prepare('DELETE FROM media WHERE tree = ? AND key = ?').bind(ctx.tree.id, path).run();
    if (env.FILES) await env.FILES.delete([key(ctx.tree.id, path, false), key(ctx.tree.id, path, true)]);
    return json({ ok: true });
  },
};
