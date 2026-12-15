// Accesso ai bucket Cloudflare R2 (API compatibile S3, firmata con aws4fetch).
// Credenziali dalle variabili d'ambiente R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY
// (su GitHub: variabile e segreti del repository; in locale: file .env, mai nel repository).
//
// Uso da riga di comando:
//   node scripts/r2.mjs upload-dir <cartella>             carica tutti i file della cartella nel bucket delle foto
//   node scripts/r2.mjs pull-inbox <cartella>             scarica le foto in arrivo (inbox/) e stampa le loro chiavi
//   node scripts/r2.mjs delete-inbox <elenco-chiavi.txt>  cancella dal bucket privato le chiavi elencate (una per riga)
//   node scripts/r2.mjs prune [--yes]                    elenca (con --yes cancella) le varianti che il sito non usa più
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AwsClient } from 'aws4fetch';
import { jpegWidths, variantName } from './images-lib.mjs';

export const PHOTO_BUCKET = 'ao-gallery-photo'; // pubblico, servito da https://img.albertorsini.it
export const ORIGINALS_BUCKET = 'ao-gallery-originals'; // privato: originali (<id>.jpg) e foto in arrivo (inbox/)
export const INBOX_PREFIX = 'inbox/';

const TYPES = { '.avif': 'image/avif', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' };
// i nomi delle varianti cambiano quando cambia la foto: il browser può tenerle in cache per sempre
const IMMUTABLE = 'public, max-age=31536000, immutable';

let client, endpoint;
function connect() {
  if (client) return;
  const { R2_ACCOUNT_ID: account, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!account || !accessKeyId || !secretAccessKey) {
    throw new Error('Mancano le credenziali di R2: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY');
  }
  client = new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' });
  endpoint = `https://${account}.r2.cloudflarestorage.com`;
}

const objectUrl = (bucket, key) => {
  connect();
  return `${endpoint}/${bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
};

async function call(method, url, init = {}) {
  const res = await client.fetch(url, { method, ...init });
  if (!res.ok) throw new Error(`R2 ${method} ${url.replace(endpoint, '')}: ${res.status} ${await res.text()}`);
  return res;
}

export async function putObject(bucket, key, body, { contentType, cacheControl } = {}) {
  const headers = { 'Content-Type': contentType || TYPES[extname(key).toLowerCase()] || 'application/octet-stream' };
  if (cacheControl) headers['Cache-Control'] = cacheControl;
  await call('PUT', objectUrl(bucket, key), { body, headers });
}

export async function getObject(bucket, key) {
  return Buffer.from(await (await call('GET', objectUrl(bucket, key))).arrayBuffer());
}

export async function deleteObject(bucket, key) {
  await call('DELETE', objectUrl(bucket, key));
}

const unescapeXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export async function listKeys(bucket, prefix = '') {
  connect();
  const keys = [];
  let token;
  do {
    const url = new URL(`${endpoint}/${bucket}`);
    url.searchParams.set('list-type', '2');
    url.searchParams.set('prefix', prefix);
    if (token) url.searchParams.set('continuation-token', token);
    const xml = await (await call('GET', url.toString())).text();
    for (const [, key] of xml.matchAll(/<Key>([\s\S]*?)<\/Key>/g)) keys.push(unescapeXml(key));
    token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? unescapeXml(xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/)[1]) : undefined;
  } while (token);
  return keys;
}

// Variante pubblica di una foto (AVIF, WebP o JPEG), con cache lunga
export async function uploadVariant(file) {
  await putObject(PHOTO_BUCKET, basename(file), await readFile(file), { cacheControl: IMMUTABLE });
}

// Originale di una foto, nel bucket privato: serve per rigenerare le varianti in futuro
export async function uploadOriginal(file, id) {
  await putObject(ORIGINALS_BUCKET, `${id}.jpg`, await readFile(file), { contentType: 'image/jpeg' });
}

// Nomi delle varianti usate dal sito: tutte le foto di content/photos.json, con le misure di images/manifest.json
async function usedVariants() {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8'));
  const { photos } = JSON.parse(await readFile(join(root, 'content/photos.json'), 'utf8'));
  const used = new Set();
  for (const { id } of photos) {
    const m = manifest[id];
    if (!m) throw new Error(`${id} non è in images/manifest.json`);
    for (const w of m.widths) ['avif', 'webp'].forEach((ext) => used.add(variantName(id, w, ext, m.v)));
    for (const w of jpegWidths(m)) used.add(variantName(id, w, 'jpg', m.v));
    if (m.zoom) used.add(variantName(id, m.zoom, 'avif', m.v));
  }
  return used;
}

// Esecuzione da riga di comando
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, arg] = process.argv.slice(2);
  try {
    if (command === 'upload-dir' && arg) {
      const files = (await readdir(arg)).filter((f) => TYPES[extname(f).toLowerCase()]).sort();
      for (const f of files) await uploadVariant(join(arg, f));
      console.log(`Caricati ${files.length} file in ${PHOTO_BUCKET}`);
    } else if (command === 'pull-inbox' && arg) {
      const keys = (await listKeys(ORIGINALS_BUCKET, INBOX_PREFIX)).filter((k) => k !== INBOX_PREFIX);
      for (const key of keys) {
        await writeFile(join(arg, basename(key)), await getObject(ORIGINALS_BUCKET, key));
        console.log(key); // stdout: le chiavi scaricate, una per riga (servono a delete-inbox)
      }
    } else if (command === 'delete-inbox' && arg) {
      const keys = (await readFile(arg, 'utf8')).split('\n').filter((k) => k.startsWith(INBOX_PREFIX));
      for (const key of keys) await deleteObject(ORIGINALS_BUCKET, key);
      console.error(`Cancellate ${keys.length} foto da ${INBOX_PREFIX}`);
    } else if (command === 'prune') {
      const used = await usedVariants();
      const keys = await listKeys(PHOTO_BUCKET);
      const missing = [...used].filter((k) => !keys.includes(k));
      if (missing.length) throw new Error(`Mancano su R2 ${missing.length} varianti usate dal sito (es. ${missing[0]}): non cancello niente`);
      const unused = keys.filter((k) => !used.has(k));
      console.log(`${keys.length} file su R2, ${used.size} usati dal sito, ${unused.length} non usati`);
      for (const key of unused) {
        if (arg === '--yes') await deleteObject(PHOTO_BUCKET, key);
        console.log(`${arg === '--yes' ? 'cancellato' : 'da cancellare'}: ${key}`);
      }
      if (arg !== '--yes' && unused.length) console.log('Nessun file cancellato: per cancellarli ripeti con --yes');
      // bucket privato: solo un riepilogo, non cancella niente
      const { photos } = JSON.parse(await readFile(fileURLToPath(new URL('../content/photos.json', import.meta.url)), 'utf8'));
      const ids = new Set(photos.map((x) => x.id)), orig = await listKeys(ORIGINALS_BUCKET);
      const inbox = orig.filter((k) => k.startsWith(INBOX_PREFIX)), other = orig.filter((k) => !k.startsWith(INBOX_PREFIX));
      const extra = other.filter((k) => !ids.has(k.replace(/\.jpg$/, '')));
      console.log(`${ORIGINALS_BUCKET}: ${orig.length} file, ${other.length - extra.length} originali di foto del sito, ${inbox.length} in ${INBOX_PREFIX}, ${extra.length} altri`);
      for (const k of [...inbox, ...extra]) console.log(`  ${k}`);
    } else {
      console.error('Uso: node scripts/r2.mjs upload-dir <cartella> | pull-inbox <cartella> | delete-inbox <elenco.txt> | prune [--yes]');
      process.exit(1);
    }
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
