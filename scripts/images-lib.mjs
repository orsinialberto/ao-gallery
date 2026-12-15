// Funzioni comuni a build-images.mjs (tutte le foto) e add-photos.mjs (una o più foto nuove).
// Le funzioni con le immagini richiedono `sharp` (npm ci), passato come argomento.
import { join } from 'node:path';

export const WIDTHS = [480, 960, 1600];

// Dove sono le immagini responsive: cartella locale (rispetto alla radice del repository) e indirizzo usato dal sito.
// Per spostare le foto su un altro server basta cambiare PHOTOS_URL.
export const PHOTOS_DIR = 'site/images/photos';
export const PHOTOS_URL = 'images/photos';
// Nome del file di una variante: <id>-<larghezza>.<formato> (es. DSC01445-960.avif)
export const variantName = (id, width, ext) => `${id}-${width}.${ext}`;
export const variantUrl = (id, width, ext) => `${PHOTOS_URL}/${variantName(id, width, ext)}`;

// Genera AVIF + WebP + JPEG (sRGB, senza EXIF) alle larghezze WIDTHS e restituisce la voce del manifest.
export async function makeVariants(sharp, file, outDir, name) {
  const img = sharp(file).rotate();
  const { width, height } = await img.metadata();
  const [w0, h0] = (await sharp(await img.clone().toBuffer()).metadata()).orientation > 4 ? [height, width] : [width, height];
  const ws = [...new Set(WIDTHS.filter((w) => w < w0))].sort((a, b) => a - b);
  if (!ws.length) throw new Error(`${name}: immagine troppo piccola (${w0} px di larghezza, servono più di ${WIDTHS[0]} px)`);
  for (const w of ws) {
    const r = img.clone().resize({ width: w, withoutEnlargement: true }).toColourspace('srgb').withIccProfile('srgb');
    await Promise.all([
      r.clone().avif({ quality: 50, effort: 5 }).toFile(join(outDir, variantName(name, w, 'avif'))),
      r.clone().webp({ quality: 76, effort: 5 }).toFile(join(outDir, variantName(name, w, 'webp'))),
      r.clone().jpeg({ quality: 78, mozjpeg: true }).toFile(join(outDir, variantName(name, w, 'jpg'))),
    ]);
  }
  return { width: w0, height: h0, widths: ws, h: ws.map((w) => Math.round((w * h0) / w0)) };
}

// Titolo e didascalia scritti in Lightroom (XMP dc:title e dc:description, inclusi nell'esportazione con i metadati)
// e data di scatto (XMP photoshop:DateCreated / exif:DateTimeOriginal / xmp:CreateDate, altrimenti EXIF), come
// "AAAA-MM-GGTHH:MM:SS" nell'ora locale dello scatto.
export async function readTitles(sharp, file) {
  const { xmp, exif } = await sharp(file).metadata();
  const x = xmp ? xmp.toString('utf8') : '';
  const date = readDate(x, exif);
  if (!x) return { date };
  const pick = (tag) => {
    const m = x.match(new RegExp(`<dc:${tag}\\b[^>]*>[\\s\\S]*?<rdf:li\\b[^>]*>([\\s\\S]*?)</rdf:li>`));
    if (!m) return undefined;
    const t = m[1].replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim().replace(/'/g, '’');
    return t || undefined;
  };
  return { title: pick('title'), alt: pick('description'), date };
}

function readDate(x, exif) {
  for (const tag of ['photoshop:DateCreated', 'exif:DateTimeOriginal', 'xmp:CreateDate']) {
    const m = x.match(new RegExp(`${tag}(?:="|>)(\\d{4}-\\d\\d-\\d\\d)(?:T(\\d\\d:\\d\\d)(:\\d\\d)?)?`));
    if (m) return `${m[1]}T${m[2] || '00:00'}${m[3] || ':00'}`;
  }
  // EXIF senza XMP: tra le date presenti (scatto, digitalizzazione, modifica) la più vecchia è quella di scatto
  const d = exif ? (exif.toString('latin1').match(/\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/g) || []).sort()[0] : undefined;
  return d ? d.replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T') : undefined;
}
