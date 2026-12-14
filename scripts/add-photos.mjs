// Aggiunge (o aggiorna) una o più foto esportate da Lightroom: immagini responsive, manifest ed elenco delle foto.
// Uso: node scripts/add-photos.mjs [--done elenco.txt] foto1.jpg [foto2.jpg …]   (richiede sharp: npm i --no-save sharp)
// Poi: node scripts/build-html.mjs && npm run check
//
// - Nome della foto sul sito = nome del file senza estensione, ripulito (DSC01445.jpg -> DSC01445). Un eventuale suffisso
//   "__qualcosa" viene ignorato: il Comando Rapido lo aggiunge per rendere unico il file caricato (DSC01445__20261211-1030.jpg).
// - Titolo (didascalia del visore) = campo "Titolo" di Lightroom; testo alternativo = campo "Didascalia" (se manca: il titolo).
// - Data di scatto letta dai metadati e salvata in "date": il sito ordina le foto dalla più recente (build-html.mjs).
// - Le foto nuove vanno in cima all'elenco; il posto nel collage lo calcola build-html.mjs
//   dallo schema, ricalcolando a ogni build la disposizione di tutte le foto.
// - Se la foto c'è già, la sostituisce e aggiorna titolo, testo alternativo e data solo se presenti nel file.
// - Una foto nuova senza titolo non viene pubblicata: lo script lo segnala ed esce con codice 2.
// - Con --done, scrive nel file indicato i nomi delle foto pubblicate (uno per riga), per il messaggio di commit.
import { readFile, readdir, writeFile, rm, mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeVariants, readTitles } from './images-lib.mjs';

const { default: sharp } = await import('sharp').catch(() => { console.error('Manca sharp: esegui `npm i --no-save sharp`'); process.exit(1); });
const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'site/images/photos');
const args = process.argv.slice(2);
let doneFile;
if (args[0] === '--done') { doneFile = args[1]; args.splice(0, 2); }
if (!args.length) { console.error('Uso: node scripts/add-photos.mjs [--done elenco.txt] foto.jpg …'); process.exit(1); }

const manifest = JSON.parse(await readFile(join(root, 'images/manifest.json'), 'utf8'));
const data = JSON.parse(await readFile(join(root, 'content/photos.json'), 'utf8'));
await mkdir(out, { recursive: true });

const toId = (file) => basename(file).replace(/\.jpe?g$/i, '').replace(/__.*$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

const done = [], failed = [];
for (const file of args) {
  const id = toId(file);
  try {
    if (!id) throw new Error('nome del file non valido');
    const { title, alt, date } = await readTitles(sharp, file);
    const known = data.photos.find((p) => p.id === id);
    if (!known && !title) throw new Error('manca il Titolo: scrivilo in Lightroom (pannello Info) ed esporta includendo i metadati');
    const old = (await readdir(out)).filter((x) => x.startsWith(id + '-'));
    await Promise.all(old.map((x) => rm(join(out, x))));
    manifest[id] = await makeVariants(sharp, file, out, id);
    if (known) {
      if (title) known.title = title;
      if (alt) known.alt = alt; // senza Didascalia resta il testo alternativo che c'era
      if (date) known.date = date;
      console.log(`aggiornata ${id}: «${known.title}»`);
    } else {
      data.photos.unshift({ id, title, alt: alt || title, ...(date && { date }) });
      console.log(`aggiunta ${id}: «${title}»`);
    }
    done.push(id);
  } catch (e) {
    failed.push(`${basename(file)}: ${e.message}`);
  }
}

const j = (x) => JSON.stringify(x);
await writeFile(join(root, 'images/manifest.json'), JSON.stringify(manifest, null, 1));
await writeFile(join(root, 'content/photos.json'),
  `{\n "photos": [\n${data.photos.map((p) => '  ' + j(p)).join(',\n')}\n ]\n}\n`);
if (doneFile) await writeFile(doneFile, done.map((id) => id + '\n').join(''));
if (failed.length) { console.error('Non pubblicate:\n' + failed.map((f) => '- ' + f).join('\n')); process.exit(2); }
