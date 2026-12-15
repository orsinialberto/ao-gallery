// Pubblica una foto su Cloudflare R2: crea le varianti in una cartella temporanea, le carica nel bucket pubblico
// e salva l'originale nel bucket privato. Restituisce la voce del manifest.
// Usato da add-photos.mjs e build-images.mjs. Richiede sharp (npm ci) e le credenziali di R2 (vedi r2.mjs).
// Le varianti della versione precedente restano su R2: il sito pubblicato le usa finché il nuovo HTML non è online.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeVariants } from './images-lib.mjs';
import { uploadOriginal, uploadVariant } from './r2.mjs';

export async function publishPhoto(sharp, file, id) {
  const dir = await mkdtemp(join(tmpdir(), 'ao-gallery-'));
  try {
    const { entry, files } = await makeVariants(sharp, file, dir, id);
    await Promise.all(files.map(uploadVariant));
    await uploadOriginal(file, id);
    return entry;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
