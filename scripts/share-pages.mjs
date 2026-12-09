// Write the link-preview pages (s/*.html) for a content.json.  Usage: node scripts/share-pages.mjs <site dir> <site url>
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildSharePages } from '../src/app/core/share-pages.mjs';
const [dir, base] = process.argv.slice(2);
const file = join(dir, 'content.json');
if (!existsSync(file)) { console.log('share pages: no content.json, skipped'); process.exit(0); }
const pages = buildSharePages(JSON.parse(readFileSync(file, 'utf8')), base.endsWith('/') ? base : base + '/');
rmSync(join(dir, 's'), { recursive: true, force: true }); mkdirSync(join(dir, 's'), { recursive: true });
for (const p of pages) writeFileSync(join(dir, p.path), p.html);
console.log(`share pages: wrote ${pages.length}`);
