// Funzioni comuni a build-images.mjs, add-photos.mjs (creazione delle varianti), build-html.mjs e check.mjs (indirizzi).
// Le funzioni con le immagini richiedono `sharp` (npm ci), passato come argomento.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Larghezze delle varianti. 3200 px: foto nitida a tutto schermo anche su schermi grandi ad alta densità.
export const WIDTHS = [480, 960, 1600, 2400, 3200];
// Il JPEG serve solo ai browser senza AVIF e WebP: basta fino a 1600 px
export const JPEG_MAX = 1600;
// Variante per lo zoom: AVIF alla larghezza piena dell'originale, se è più largo di WIDTHS. Non è nel srcset:
// il visore la scarica solo quando si ingrandisce la foto. Nel manifest: "zoom" = la sua larghezza.
export const zoomUrl = (id, entry) => (entry.zoom ? variantUrl(id, entry.zoom, 'avif', entry.v) : undefined);

// Indirizzo delle foto: bucket Cloudflare R2 "ao-gallery-photo" (vedi scripts/r2.mjs)
export const PHOTOS_URL = 'https://img.albertorsini.it';
// Nome del file di una variante: <id>-<v>-<larghezza>.<formato> (es. DSC01445-3fa2c9d1-960.avif).
// <v> cambia quando cambia la foto, così il browser non mostra una versione vecchia dalla cache.
// Le foto copiate da GitHub prima di R2 non hanno <v>: <id>-<larghezza>.<formato>.
export const variantName = (id, width, ext, v) => `${id}${v ? '-' + v : ''}-${width}.${ext}`;
export const variantUrl = (id, width, ext, v) => `${PHOTOS_URL}/${variantName(id, width, ext, v)}`;
// Larghezze disponibili in JPEG per una voce del manifest
export const jpegWidths = (entry) => entry.widths.filter((w) => w <= JPEG_MAX);

// Genera AVIF + WebP (tutte le larghezze WIDTHS) e JPEG (fino a JPEG_MAX), sRGB, senza EXIF, nella cartella outDir.
// Restituisce la voce del manifest e l'elenco dei file creati.
export async function makeVariants(sharp, file, outDir, name) {
  const v = createHash('sha256').update(await readFile(file)).digest('hex').slice(0, 8);
  const img = sharp(file).rotate();
  const { width, height } = await img.metadata();
  const [w0, h0] = (await sharp(await img.clone().toBuffer()).metadata()).orientation > 4 ? [height, width] : [width, height];
  const ws = WIDTHS.filter((w) => w < w0);
  if (!ws.length) throw new Error(`${name}: immagine troppo piccola (${w0} px di larghezza, servono più di ${WIDTHS[0]} px)`);
  if (ws.length < WIDTHS.length) console.warn(`${name}: ${w0} px di larghezza, niente varianti oltre ${ws.at(-1)} px (esporta a piena risoluzione)`);
  const files = [];
  for (const w of ws) {
    const r = img.clone().resize({ width: w, withoutEnlargement: true }).toColourspace('srgb').withIccProfile('srgb');
    const out = (ext) => { const f = join(outDir, variantName(name, w, ext, v)); files.push(f); return f; };
    await Promise.all([
      r.clone().avif({ quality: 50, effort: 4 }) /* effort 4: 2–3 volte più veloce di 5, stesso peso */.toFile(out('avif')),
      r.clone().webp({ quality: 76, effort: 5 }).toFile(out('webp')),
      ...(w <= JPEG_MAX ? [r.clone().jpeg({ quality: 78, mozjpeg: true }).toFile(out('jpg'))] : []),
    ]);
  }
  const entry = { width: w0, height: h0, widths: ws, v };
  if (w0 > WIDTHS.at(-1)) { files.push(await makeZoomVariant(img, outDir, name, w0, v)); entry.zoom = w0; }
  return { entry, files };
}

// Variante per lo zoom (vedi zoomUrl): img è l'immagine sharp già ruotata, w0 la sua larghezza
export async function makeZoomVariant(img, outDir, name, w0, v) {
  const f = join(outDir, variantName(name, w0, 'avif', v));
  // effort 3: a 6000 px è 3–5 volte più veloce di 4, con un file più pesante solo dell'1–12%
  await img.clone().toColourspace('srgb').withIccProfile('srgb').avif({ quality: 50, effort: 3 }).toFile(f);
  return f;
}

// Titolo e didascalia scritti in Lightroom (XMP dc:title e dc:description, inclusi nell'esportazione con i metadati),
// raccolte della galleria dalle parole chiave "galleria:<nome>" (XMP dc:subject; "galleria:Vietnam" -> tag "vietnam")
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
    return xmpText(m[1]) || undefined;
  };
  const bag = x.match(/<dc:subject\b[^>]*>([\s\S]*?)<\/dc:subject>/)?.[1] || '';
  const tags = [...bag.matchAll(/<rdf:li\b[^>]*>([\s\S]*?)<\/rdf:li>/g)].map((m) => m[1].trim().match(/^galleria\s*:\s*(.+)$/i)?.[1]).filter(Boolean)
    .map((t) => t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')).filter(Boolean);
  return { title: pick('title'), alt: pick('description'), date, tags: [...new Set(tags)] };
}

// Testo di un campo XMP: entità decodificate, spazi semplici, apostrofo tipografico
const xmpText = (t) => t.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim().replace(/'/g, '’').normalize('NFC');

// Informazioni di scatto mostrate nel visore (campo "info" di content/photos.json), solo quelle presenti nel file:
// fotocamera, obiettivo, focale (mm), tempo (s), diaframma, ISO dall'EXIF; luogo, città, provincia/stato, paese dall'XMP.
// Le coordinate GPS non si leggono mai.
export const INFO_KEYS = ['camera', 'lens', 'focal', 'shutter', 'aperture', 'iso', 'location', 'city', 'state', 'country'];
export async function readInfo(sharp, file) {
  const { xmp, exif } = await sharp(file).metadata();
  const x = xmp ? xmp.toString('utf8') : '', e = readExif(exif);
  const field = (tag) => { const m = x.match(new RegExp(`\\b${tag}(?:="([^"]*)"|>([^<]*)<)`)); return m ? xmpText(m[1] ?? m[2]) : undefined; };
  const round = (n) => (n > 0 && Number.isFinite(n) ? Math.round(n * 10) / 10 : undefined);
  const info = {
    camera: cameraName(e[0x010f], e[0x0110]), lens: e[0xa434] || field('aux:Lens'),
    focal: round(e[0x920a]), shutter: shutterText(e[0x829a]), aperture: round(e[0x829d]), iso: e[0x8827] || undefined,
    location: field('Iptc4xmpCore:Location'), city: field('photoshop:City'), state: field('photoshop:State'), country: field('photoshop:Country')
  };
  return Object.fromEntries(INFO_KEYS.filter((k) => info[k]).map((k) => [k, info[k]]));
}

// "SONY" + "ILCE-6400A" -> "Sony ILCE-6400A"; la marca non si ripete se il modello la contiene già
function cameraName(make = '', model = '') {
  const brand = make.split(' ')[0], name = brand.length > 3 && brand === brand.toUpperCase() ? brand[0] + brand.slice(1).toLowerCase() : brand;
  const rest = brand && model.toLowerCase().startsWith(brand.toLowerCase() + ' ') ? model.slice(brand.length + 1) : model;
  return `${name} ${rest}`.trim();
}

// Tempo in secondi -> "1/160", "0.4", "2"
function shutterText(s) {
  if (!(s > 0) || !Number.isFinite(s)) return undefined;
  const d = 1 / s;
  return s < 1 && (d >= 10 || Math.abs(d - Math.round(d)) < 0.05) ? `1/${Math.round(d)}` : String(Math.round(s * 10) / 10);
}

// Campi EXIF { numero del tag: valore } dell'immagine e dello scatto (IFD0 ed ExifIFD); i dati illeggibili si saltano
function readExif(b) {
  const out = {};
  if (!b) return out;
  const o = b.toString('latin1', 0, 4) === 'Exif' ? 6 : 0, le = b.toString('latin1', o, o + 2) === 'II';
  const u16 = (p) => (le ? b.readUInt16LE(p) : b.readUInt16BE(p)), u32 = (p) => (le ? b.readUInt32LE(p) : b.readUInt32BE(p));
  const readIfd = (p) => {
    for (let i = 0, n = u16(p); i < n; i++) {
      const q = p + 2 + i * 12, type = u16(q + 2), count = u32(q + 4), at = () => o + u32(q + 8);
      try {
        if (type === 2) { const s = count > 4 ? at() : q + 8; out[u16(q)] = b.toString('utf8', s, s + count).replace(/\0[\s\S]*$/, '').trim(); }
        else if (type === 3) out[u16(q)] = u16(q + 8);
        else if (type === 4) out[u16(q)] = u32(q + 8);
        else if (type === 5) out[u16(q)] = u32(at()) / u32(at() + 4);
      } catch { /* campo fuori dal blocco: si salta */ }
    }
  };
  try { readIfd(o + u32(o + 4)); if (out[0x8769]) readIfd(o + out[0x8769]); } catch { /* EXIF troncato */ }
  return out;
}

// Testo di content/photos.json: una foto (o raccolta) per riga
export const photosJson = (data) => {
  const list = (a) => a.map((x) => '  ' + JSON.stringify(x)).join(',\n');
  return `{\n${data.collections ? ` "collections": [\n${list(data.collections)}\n ],\n` : ''} "photos": [\n${list(data.photos)}\n ]\n}\n`;
};

function readDate(x, exif) {
  for (const tag of ['photoshop:DateCreated', 'exif:DateTimeOriginal', 'xmp:CreateDate']) {
    const m = x.match(new RegExp(`${tag}(?:="|>)(\\d{4}-\\d\\d-\\d\\d)(?:T(\\d\\d:\\d\\d)(:\\d\\d)?)?`));
    if (m) return `${m[1]}T${m[2] || '00:00'}${m[3] || ':00'}`;
  }
  // EXIF senza XMP: tra le date presenti (scatto, digitalizzazione, modifica) la più vecchia è quella di scatto
  const d = exif ? (exif.toString('latin1').match(/\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/g) || []).sort()[0] : undefined;
  return d ? d.replace(/^(\d{4}):(\d\d):(\d\d) /, '$1-$2-$3T') : undefined;
}
