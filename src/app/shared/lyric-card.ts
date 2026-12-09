import { rawUrl } from '../core/content.service';

/** A 1080×1920 story image for a few lyric lines: blurred song art behind, the cover, the lines, title and logo. */
export interface LyricCardInput { lines: string[]; title: string; artist: string; art: string; link: string; }

const W = 1080, H = 1920, PAD = 110;
const CREAM = '#F2EFEB', RED = '#B32626';

function loadImg(src: string): Promise<HTMLImageElement | null> {
  const one = (u: string) => new Promise<HTMLImageElement | null>((ok) => {
    const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async';
    i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u;
  });
  if (!src) return Promise.resolve(null);
  const abs = new URL(src, location.href).href;
  return one(abs).then((i) => i || (rawUrl(abs) ? one(rawUrl(abs)!) : null));
}

/** Draw img to cover the box (like object-fit: cover). */
function cover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.width, h / img.height), iw = img.width * k, ih = img.height * k;
  ctx.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

/** Word-wrap text into lines no wider than max. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width <= max || !line) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

export async function renderLyricCard(p: LyricCardInput): Promise<Blob> {
  await Promise.all(['800 60px Syne', '700 60px Outfit', '500 30px Outfit'].map((f) => document.fonts.load(f).catch(() => null)));
  const [art, logo] = await Promise.all([loadImg(p.art), loadImg('assets/ds-logo-dark.png')]);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;

  // Background: the art blurred (drawn tiny then stretched — works in every browser), darkened, with a red glow.
  ctx.fillStyle = '#080808'; ctx.fillRect(0, 0, W, H);
  if (art) {
    const s = document.createElement('canvas'); s.width = 27; s.height = 48;
    const sx = s.getContext('2d')!; cover(sx, art, 0, 0, 27, 48);
    ctx.save(); ctx.globalAlpha = 0.6; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(s, 0, 0, W, H); ctx.restore();
  }
  let g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(8,8,8,0.35)'); g.addColorStop(0.45, 'rgba(8,8,8,0.7)'); g.addColorStop(1, 'rgba(8,8,8,0.95)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  g = ctx.createRadialGradient(W * 0.9, H * 0.05, 0, W * 0.9, H * 0.05, W);
  g.addColorStop(0, 'rgba(179,38,38,0.45)'); g.addColorStop(1, 'rgba(179,38,38,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  // Cover
  const A = 560, ax = PAD, ay = 190;
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.85)'; ctx.shadowBlur = 80; ctx.shadowOffsetY = 30;
  roundRect(ctx, ax, ay, A, A, 28); ctx.fillStyle = '#151515'; ctx.fill(); ctx.restore();
  if (art) { ctx.save(); roundRect(ctx, ax, ay, A, A, 28); ctx.clip(); cover(ctx, art, ax, ay, A, A); ctx.restore(); }

  // Lyric lines: biggest size that fits in the space
  const top = ay + A + 150, bottom = H - 470, maxW = W - PAD * 2 - 10;
  const text = p.lines.map((l) => l.trim()).filter(Boolean).join('\n');
  let size = 84, rows: string[] = [];
  for (; size >= 40; size -= 4) {
    ctx.font = `700 ${size}px Outfit, system-ui, sans-serif`;
    rows = wrap(ctx, text, maxW);
    if (rows.length * size * 1.22 <= bottom - top) break;
  }
  ctx.fillStyle = RED; ctx.font = '800 170px Syne, system-ui, sans-serif'; ctx.fillText('“', PAD - 6, top - 10);
  ctx.fillStyle = CREAM; ctx.font = `700 ${size}px Outfit, system-ui, sans-serif`; ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(179,38,38,0.45)'; ctx.shadowBlur = 30;
  rows.forEach((r, i) => ctx.fillText(r, PAD, top + i * size * 1.22));
  ctx.shadowBlur = 0;

  // Song title + artist
  const ty = Math.min(bottom, top + rows.length * size * 1.22) + 60;
  ctx.fillStyle = RED; ctx.fillRect(PAD, ty, 70, 6);
  ctx.fillStyle = CREAM; ctx.font = '800 46px Syne, system-ui, sans-serif';
  const t = p.title.toUpperCase(); let tt = t;
  while (ctx.measureText(tt).width > maxW && tt.length > 4) tt = tt.slice(0, -2);
  ctx.fillText(tt === t ? t : tt.trimEnd() + '…', PAD, ty + 34);
  ctx.fillStyle = 'rgba(242,239,235,0.65)'; ctx.font = '500 32px Outfit, system-ui, sans-serif';
  ctx.fillText(p.artist, PAD, ty + 96);

  // Logo + where to listen
  if (logo) { const lw = 300, lh = logo.height * lw / logo.width; ctx.drawImage(logo, (W - lw) / 2, H - 250, lw, lh); }
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(242,239,235,0.55)'; ctx.font = '500 28px Outfit, system-ui, sans-serif';
  ctx.fillText(p.link, W / 2, H - 120);

  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not create the image'))), 'image/jpeg', 0.92));
}
