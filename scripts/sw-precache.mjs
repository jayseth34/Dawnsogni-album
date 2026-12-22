// Fill the service worker's BUILD list with every built file (app code, styles, fonts, icons)
// so the whole app is saved on a visitor's first visit and opens with no internet.
// usage: node scripts/sw-precache.mjs dist/dawnsogni/browser
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const dir = process.argv[2] || 'dist/dawnsogni/browser';
const keep = (f) => /^(main|chunk|polyfills|styles)-[A-Z0-9]{8}\.(js|css)$/.test(f) || /^assets\/(fonts\/.+\.woff2|.+\.(png|svg|jpg|webp|ico))$/.test(f);
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [relative(dir, p).split('\\').join('/')]; });
const files = walk(dir).filter(keep).filter((f) => !/^assets\/og\./.test(f)).sort();
const version = createHash('sha1').update(files.join('|')).digest('hex').slice(0, 10);
const sw = join(dir, 'sw.js');
let src = readFileSync(sw, 'utf8');
src = src.replace(/const BUILD = \[[^\]]*\]; \/\* @build \*\//, `const BUILD = ${JSON.stringify(files)}; /* @build */`)
         .replace(/const VERSION = '[^']*'; \/\* @version \*\//, `const VERSION = '${version}'; /* @version */`);
if (!src.includes(version)) throw new Error('sw.js placeholders not found');
writeFileSync(sw, src);
console.log(`sw.js: ${files.length} files precached, version ${version}`);
