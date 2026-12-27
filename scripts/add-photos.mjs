// Aggiunge (o aggiorna) una o più foto esportate da Lightroom: immagini responsive su R2, manifest ed elenco delle foto.
// Uso: node scripts/add-photos.mjs [--done elenco.txt] foto1.jpg [foto2.jpg …]
// Richiede sharp (npm ci) e le credenziali di R2 (vedi scripts/r2.mjs; in locale: node --env-file=.env …)
// Poi: node scripts/build-html.mjs && npm run check
//
// - Nome della foto sul sito = nome del file senza estensione, ripulito (DSC01445.jpg -> DSC01445). Un eventuale suffisso
//   "__qualcosa" viene ignorato: il Comando Rapido lo aggiunge per rendere unico il file caricato (DSC01445__20261211-1030.jpg).
// - Titolo (didascalia del visore) = campo "Titolo" di Lightroom; testo alternativo = campo "Didascalia" (se manca: il titolo).
// - Data di scatto letta dai metadati e salvata in "date": il sito ordina le foto dalla più recente (build-html.mjs).
// - Raccolte della galleria dalle parole chiave di Lightroom "galleria:<nome>" (es. galleria:Vietnam -> tag "vietnam"),
//   salvate in "tags"; per una foto già presente si aggiungono a quelle che aveva (togliere un tag: a mano nel file).
// - Informazioni di scatto (fotocamera, obiettivo, esposizione, luogo) salvate in "info" per il pulsante ⓘ del visore.
// - Le foto nuove vanno in cima all'elenco; il posto nel collage lo calcola build-html.mjs
//   dallo schema, ricalcolando a ogni build la disposizione di tutte le foto.
// - Se la foto c'è già, la sostituisce e aggiorna titolo, testo alternativo e data solo se presenti nel file.
// - Una foto nuova senza titolo non viene pubblicata: lo script lo segnala ed esce con codice 2.
// - Con --done, scrive nel file indicato i nomi delle foto pubblicate (uno per riga), per il messaggio di commit.
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { photosJson, readInfo, readTitles } from './images-lib.mjs';
import { publishPhoto } from './publish.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm ci`'); process.exit(1); });
const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
let doneFile;
if (args[0] === '--done') { doneFile = args[1]; args.splice(0, 2); }
if (!args.length) { console.error('Uso: node scripts/add-photos.mjs [--done elenco.txt] foto.jpg …'); process.exit(1); }

const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8'));
const data = JSON.parse(await readFile(join(root, 'content/photos.json'), 'utf8'));

const toId = (file) => basename(file).replace(/\.jpe?g$/i, '').replace(/__.*$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

// Stessa foto inviata più volte nello stesso giro: vale l'ultimo invio (il suffisso "__data" del Comando Rapido è in ordine)
const latest = new Map();
for (const file of [...args].sort()) latest.set(toId(file) || file, file);
const PARALLEL = 2; // foto elaborate insieme: ognuna usa già più core, oltre 2 non si guadagna

// 1) elaborazione e caricamento su R2, PARALLEL foto alla volta
const results = [];
const queue = [...latest.entries()];
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let next; (next = queue.shift());) {
    const [id, file] = next, start = Date.now();
    try {
      if (!toId(file)) throw new Error('nome del file non valido');
      const meta = { ...await readTitles(sharp, file), info: await readInfo(sharp, file) };
      if (!data.photos.some((p) => p.id === id) && !meta.title) throw new Error('manca il Titolo: scrivilo in Lightroom (pannello Info) ed esporta includendo i metadati');
      const entry = await publishPhoto(sharp, file, id);
      results.push({ id, file, meta, entry, seconds: Math.round((Date.now() - start) / 1000) });
    } catch (e) {
      results.push({ id, file, error: e.message });
    }
  }
}));

// 2) aggiornamento di manifest ed elenco, nell'ordine dei file
const done = [], failed = [];
for (const [id] of latest) {
  const r = results.find((x) => x.id === id);
  if (r.error) { failed.push(`${basename(r.file)}: ${r.error}`); continue; }
  const { title, alt, date, tags = [], info } = r.meta, hasInfo = Object.keys(info).length > 0;
  manifest[id] = r.entry;
  const known = data.photos.find((p) => p.id === id);
  if (known) {
    if (title) known.title = title;
    if (alt) known.alt = alt; // senza Didascalia resta il testo alternativo che c'era
    if (date) known.date = date;
    if (hasInfo) known.info = { ...known.info, ...info }; // un dato assente nel file resta com'era
    if (tags.length) known.tags = [...new Set([...(known.tags || []), ...tags])];
    console.log(`aggiornata ${id}: «${known.title}» (${r.seconds} s)`);
  } else {
    data.photos.unshift({ id, title, alt: alt || title, ...(date && { date }), ...(tags.length && { tags }), ...(hasInfo && { info }) });
    console.log(`aggiunta ${id}: «${title}» (${r.seconds} s)`);
  }
  done.push(id);
}

await writeFile(join(root, 'images/manifest.json'), JSON.stringify(manifest, null, 1));
await writeFile(join(root, 'content/photos.json'), photosJson(data));
if (doneFile) await writeFile(doneFile, done.map((id) => id + '\n').join(''));
if (failed.length) { console.error('Non pubblicate:\n' + failed.map((f) => '- ' + f).join('\n')); process.exit(2); }
