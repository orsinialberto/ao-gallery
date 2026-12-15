// Check del repository (zero dipendenze): file richiesti, elenco foto coerente, link/asset locali di site/ risolvibili, JS valido,
// foto raggiungibili su R2 (PHOTOS_URL). Uso: node scripts/check.mjs [--offline]   (--offline: salta il controllo delle foto online)
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PHOTOS_URL, jpegWidths, variantUrl, zoomUrl } from './images-lib.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const errors = [];
const exists = (p) => stat(p).then(() => true, () => false);
const walk = async (d) => (await Promise.all((await readdir(d, { withFileTypes: true })).map((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]))).flat();

for (const f of ['README.md', 'CREDITS.md', 'site/tokens.css', 'mockups/stampa/DESIGN.md', 'site/index.html', 'site/404.html', 'site/sitemap.xml', 'site/robots.txt', 'site/favicon.svg', 'site/images/og.jpg'])
  if (!(await exists(join(root, f)))) errors.push(`File mancante: ${f}`);

// elenco foto (content/photos.json), manifest e pagina devono essere coerenti
const data = JSON.parse(await readFile(join(root, 'content/photos.json'), 'utf8'));
const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8'));
const ids = data.photos.map((p) => p.id);
if (new Set(ids).size !== ids.length) errors.push('content/photos.json: id ripetuti');
for (const p of data.photos) {
  if (!manifest[p.id]) errors.push(`content/photos.json: ${p.id} non è in images/manifest.json`);
  if (!p.title || !p.alt) errors.push(`content/photos.json: ${p.id} senza titolo o testo alternativo`);
  if (p.date !== undefined && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(p.date)) errors.push(`content/photos.json: data non valida per ${p.id} (AAAA-MM-GGTHH:MM:SS)`);
}
const figures = ((await readFile(join(root, 'site/index.html'), 'utf8').catch(() => '')).match(/<figure class="ph /g) || []).length;
if (figures !== ids.length) errors.push(`site/index.html ha ${figures} foto, content/photos.json ${ids.length}: esegui node scripts/build-html.mjs`);

const site = join(root, 'site');
for (const file of await walk(site)) {
  if (file.endsWith('.md')) errors.push(`File .md non ammesso in site/: ${file.replace(root, '')}`);
  if (/\.(html|css|xml|txt)$/.test(file)) {
    const hit = (await readFile(file, 'utf8')).match(/SIGN UP|Projects|progetto\.html|about\.html|Squarespace|Arthur|Unsplash/);
    if (hit) errors.push(`Residuo del mockup "${hit[0]}" in ${file.replace(root, '')}`);
  }
  if (file.endsWith('.js')) {
    try { execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }); } catch (e) { errors.push(`JS non valido: ${file}`); }
  }
  if (!file.endsWith('.html')) continue;
  const html = await readFile(file, 'utf8');
  const urls = [...html.replace(/<link rel="canonical"[^>]*>/, '').replace(/(<a\b[^>]*?)\bhref="https?:[^"]*"/g, '$1').matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  for (const [, set] of html.matchAll(/srcset="([^"]+)"/g)) urls.push(...set.split(',').map((x) => x.trim().split(/\s+/)[0]));
  for (const url of urls) {
    if (/^(mailto:|tel:|data:|#|javascript:)/.test(url)) continue;
    if (url.startsWith(PHOTOS_URL + '/')) continue; // foto su R2: controllate sotto
    if (/^https?:/.test(url)) { errors.push(`Risorsa esterna: ${url} in ${file.replace(root, '')}`); continue; }
    const clean = url.split('#')[0].split('?')[0];
    const path = clean.startsWith('/') ? join(site, clean) : resolve(dirname(file), clean);
    if (!(await exists(path))) errors.push(`Link/asset non risolvibile: ${url} in ${file.replace(root, '')}`);
  }
  if (!/<html lang="it"/.test(html)) errors.push(`lang="it" mancante in ${file.replace(root, '')}`);
  // il nome in alto porta all'hub; nella pagina con le foto c'è la freccia per tornare in cima (visibile solo con JS)
  if (!html.includes('<a class="site-name rv" href="https://albertorsini.it/"')) errors.push(`Il nome non porta all'hub in ${file.replace(root, '')}`);
  if (html.includes('id="s02-griglia"') && !/<button id="to-top"[^>]*aria-label="Torna in alto"[^>]*\shidden>/.test(html)) errors.push(`Freccia "torna in alto" mancante in ${file.replace(root, '')}`);
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g))
    if (!/ alt="[^"]+"/.test(tag) || !/ width="\d+"/.test(tag) || !/ height="\d+"/.test(tag)) errors.push(`img senza alt/width/height: ${tag.slice(0, 80)}`);
}

// ogni foto ha online la variante più grande in AVIF e in JPEG (se mancano queste, mancano anche le altre) e quella per lo zoom
if (!process.argv.includes('--offline')) {
  const urls = data.photos.filter((p) => manifest[p.id]).flatMap(({ id }) => {
    const m = manifest[id];
    return [variantUrl(id, m.widths.at(-1), 'avif', m.v), variantUrl(id, jpegWidths(m).at(-1), 'jpg', m.v), zoomUrl(id, m)].filter(Boolean);
  });
  await Promise.all(urls.map(async (url) => {
    const res = await fetch(url, { method: 'HEAD' }).catch((e) => ({ ok: false, status: e.message }));
    if (!res.ok) errors.push(`Foto non raggiungibile (${res.status}): ${url}`);
  }));
}

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log('check OK');
