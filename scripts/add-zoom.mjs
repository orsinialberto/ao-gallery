// Aggiunge la variante per lo zoom (AVIF a piena larghezza, vedi zoomUrl in images-lib.mjs) alle foto pubblicate che non
// l'hanno, partendo dagli originali nel bucket privato. Aggiorna images/manifest.json; poi: node scripts/build-html.mjs.
// Uso: node scripts/add-zoom.mjs   (richiede sharp e le credenziali di R2: su GitHub, workflow "Aggiungi zoom alle foto")
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WIDTHS, makeZoomVariant } from './images-lib.mjs';
import { ORIGINALS_BUCKET, getObject, uploadVariant } from './r2.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm ci`'); process.exit(1); });
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8'));
const { photos } = JSON.parse(await readFile(join(root, 'content/photos.json'), 'utf8'));
const dir = await mkdtemp(join(tmpdir(), 'ao-gallery-zoom-'));

const todo = photos.map((p) => p.id).filter((id) => {
  const m = manifest[id];
  if (m.zoom) return false;
  if (m.width <= WIDTHS.at(-1)) { console.log(`${id}: ${m.width} px, niente zoom (serve più di ${WIDTHS.at(-1)} px)`); return false; }
  if (!m.v) { console.log(`${id}: pubblicata prima di R2, niente originale: ricondividila da Lightroom`); return false; }
  return true;
});

const failed = [];
const queue = [...todo];
await Promise.all([1, 2].map(async () => { // due foto alla volta, come add-photos.mjs
  for (let id; (id = queue.shift());) {
    const m = manifest[id], start = Date.now();
    try {
      const original = await getObject(ORIGINALS_BUCKET, `${id}.jpg`);
      // l'originale deve essere proprio la foto pubblicata: stesso codice di versione
      if (createHash('sha256').update(original).digest('hex').slice(0, 8) !== m.v) throw new Error('l\'originale su R2 non è la versione pubblicata');
      const file = await makeZoomVariant(sharp(original).rotate(), dir, id, m.width, m.v);
      await uploadVariant(file);
      m.zoom = m.width;
      console.log(`${id}: zoom a ${m.width} px (${Math.round((Date.now() - start) / 1000)} s)`);
    } catch (e) {
      failed.push(`${id}: ${e.message}`);
    }
  }
}));

await rm(dir, { recursive: true, force: true });
await writeFile(join(root, 'images/manifest.json'), JSON.stringify(manifest, null, 1));
if (failed.length) { console.error('Senza zoom:\n' + failed.map((f) => '- ' + f).join('\n')); process.exit(2); }
