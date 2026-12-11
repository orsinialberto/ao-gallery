// Genera le immagini responsive di site/images/photos/ da images/source/ (AVIF + WebP + JPEG, sRGB, senza EXIF).
// Strumento di build opzionale: richiede `sharp` fuori dal repo -> `npm i --no-save sharp` (node_modules è ignorato da git).
// Rigenera solo le foto presenti in images/source/: quelle arrivate da Lightroom con "Condividi" (che non hanno l'originale
// in locale) restano come sono, insieme alla loro voce in images/manifest.json.
import { readdir, readFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeVariants } from './images-lib.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm i --no-save sharp`'); process.exit(1); });
const root = fileURLToPath(new URL('../', import.meta.url));
const src = join(root, 'images/source'), out = join(root, 'site/images/photos');
await mkdir(out, { recursive: true });
const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8').catch(() => '{}'));
const existing = await readdir(out);

for (const f of (await readdir(src)).filter((f) => /\.jpe?g$/i.test(f)).sort()) {
  const name = f.replace(/\.jpe?g$/i, '');
  await Promise.all(existing.filter((x) => x.startsWith(name + '-')).map((x) => rm(join(out, x))));
  manifest[name] = await makeVariants(sharp, join(src, f), out, name);
  console.log(name, manifest[name].width + 'x' + manifest[name].height, manifest[name].widths.join(','));
}
await writeFile(join(root, 'images/manifest.json'), JSON.stringify(manifest, null, 1));
