/* Link-preview pages: one small HTML file per album and per song, under s/, carrying the
   Open Graph tags that WhatsApp / Instagram / iMessage / X read (they don't run the app or see #/ routes),
   then sending the visitor straight on to the real page in the app.
   Used by the admin (on Publish) and by scripts/deploy.sh — keep it dependency-free. */

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const esc = (s) => clean(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Path of the preview page for an album or a song (relative to the site root). */
export const sharePath = (kind, id) => `s/${kind === 'album' ? 'a' : 't'}-${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}.html`;

function page({ title, description, image, url, target, type }) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="${type}">
<meta property="og:site_name" content="Dawn Sogni">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#080808">
<link rel="canonical" href="${esc(target)}">
<meta http-equiv="refresh" content="0; url=${esc(target)}">
<script>location.replace(${JSON.stringify(target)});</script>
<style>body{margin:0;background:#080808;color:#F2EFEB;font:16px system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}a{color:#F2EFEB}</style>
</head><body><a href="${esc(target)}">Open ${esc(title)}</a></body></html>
`;
}

/**
 * Build every preview page for the site's content.
 * @param content  the site's content.json
 * @param base     the site's public address, ending in "/" (e.g. https://user.github.io/repo/)
 * @returns        [{ path, html }]
 */
export function buildSharePages(content, base) {
  const abs = (p) => (!p ? base + 'assets/og.jpg' : /^https?:/i.test(p) ? p : base + p.replace(/^\.?\//, ''));
  const artist = content?.artist?.name || 'Dawn Sogni';
  const out = [];
  for (const r of content?.releases || []) {
    if (!r.published) continue;
    const teaser = r.status === 'teaser';
    const rTitle = teaser ? 'Something is coming' : r.title;
    const rCover = teaser ? r.teaserArt : r.cover || r.teaserArt;
    const n = (r.tracks || []).length;
    out.push({ path: sharePath('album', r.id), html: page({
      title: `${rTitle} — ${artist}`,
      description: teaser ? (r.teaserText || 'New music from ' + artist) : (r.description || `${r.type}${n ? ` · ${n} ${n === 1 ? 'track' : 'tracks'}` : ''} · Listen now`),
      image: abs(rCover), url: base + sharePath('album', r.id), target: `${base}#/album/${encodeURIComponent(r.id)}`, type: 'music.album' }) });
    if (teaser) continue;
    for (const t of r.tracks || []) {
      out.push({ path: sharePath('track', t.id), html: page({
        title: `${t.title || r.title} — ${artist}`,
        description: `From ${clean(r.title)} · Listen now`,
        image: abs(t.cover || rCover), url: base + sharePath('track', t.id), target: `${base}#/track/${encodeURIComponent(t.id)}`, type: 'music.song' }) });
    }
  }
  return out;
}
