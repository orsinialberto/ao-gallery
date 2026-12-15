// Rigenera le immagini responsive su R2 dagli originali in images/source/ (AVIF + WebP + JPEG, sRGB, senza EXIF).
// Strumento opzionale: richiede sharp (npm ci) e le credenziali di R2 (vedi scripts/r2.mjs; in locale: node --env-file=.env …).
// Rigenera solo le foto presenti in images/source/: le altre restano come sono, insieme alla loro voce in images/manifest.json.
// Gli originali di tutte le foto sono anche nel bucket privato ao-gallery-originals (<id>.jpg).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishPhoto } from './publish.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm ci`'); process.exit(1); });
const root = fileURLToPath(new URL('../', import.meta.url));
const src = join(root, 'images/source');
const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8').catch(() => '{}'));

for (const f of (await readdir(src)).filter((f) => /\.jpe?g$/i.test(f)).sort()) {
  const name = f.replace(/\.jpe?g$/i, '');
  manifest[name] = await publishPhoto(sharp, join(src, f), name);
  console.log(name, manifest[name].width + 'x' + manifest[name].height, manifest[name].widths.join(','));
}
await writeFile(join(root, 'images/manifest.json'), JSON.stringify(manifest, null, 1));
