// Aggiorna le informazioni di scatto e di luogo ("info" in content/photos.json) da una cartella di JPG esportati da Lightroom
// con tutti i metadati, senza ricaricare le foto: conta solo il nome del file (DSC01445.jpg -> foto DSC01445), la misura no.
// Uso: node scripts/add-info.mjs <cartella>   (richiede sharp: npm ci). Poi: node scripts/build-html.mjs && npm run check
// I dati presenti nel file sostituiscono quelli salvati (anche se corretti a mano); quelli assenti restano com'erano.
import { access, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { photosJson, readInfo } from './images-lib.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm ci`'); process.exit(1); });
const dir = process.argv[2];
if (!dir) { console.error('Uso: node scripts/add-info.mjs <cartella>'); process.exit(1); }
const path = join(fileURLToPath(new URL('../', import.meta.url)), 'content/photos.json');
const data = JSON.parse(await readFile(path, 'utf8'));

let done = 0;
for (const p of data.photos) {
  const file = join(dir, `${p.id}.jpg`);
  if (!(await access(file).then(() => true, () => false))) { console.log(`${p.id}: nessun file, resta com'è`); continue; }
  const info = await readInfo(sharp, file);
  if (!Object.keys(info).length) { console.log(`${p.id}: il file non ha metadati`); continue; }
  p.info = { ...p.info, ...info }; done++;
}
await writeFile(path, photosJson(data));
console.log(`Informazioni aggiornate per ${done} foto su ${data.photos.length}`);
