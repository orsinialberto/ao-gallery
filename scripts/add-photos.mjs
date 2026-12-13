// Aggiunge (o aggiorna) una o più foto esportate da Lightroom: immagini responsive, manifest, elenco e posto nel collage.
// Uso: node scripts/add-photos.mjs [--done elenco.txt] foto1.jpg [foto2.jpg …]   (richiede sharp: npm i --no-save sharp)
// Poi: node scripts/build-html.mjs && npm run check
//
// - Nome della foto sul sito = nome del file senza estensione, ripulito (DSC01445.jpg -> DSC01445). Un eventuale suffisso
//   "__qualcosa" viene ignorato: il Comando Rapido lo aggiunge per rendere unico il file caricato (DSC01445__20261211-1030.jpg).
// - Titolo (didascalia del visore) = campo "Titolo" di Lightroom; testo alternativo = campo "Didascalia" (se manca: il titolo).
// - Le foto nuove vanno in cima al collage (la più recente per prima).
// - Se la foto c'è già, la sostituisce (stesso posto nel collage) e aggiorna titolo e testo se presenti nel file.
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

// --- posto nel collage (24 colonne) per le foto nuove: vanno IN CIMA ---------------------------------------------
// Ritmo come il collage attuale: sopra una coppia arriva una foto singola; la foto successiva diventa un'altra singola,
// e quella dopo ancora le si affianca (a sinistra/prima) formando una coppia. Le posizioni riprendono quelle usate finora.
const SINGLE = [[9, 16], [3, 8], [6, 14], [3, 9], [8, 16], [7, 13], [11, 8], [8, 15]]; // [colonna, larghezza]
const SINGLE_V = [[10, 8], [4, 7], [14, 7]]; // foto verticali
const PAIR = [ // [[colonna, larghezza, sfasamento], [colonna, larghezza, sfasamento]]
  [[5, 9, 0], [19, 6, 4]], [[2, 13, 0], [18, 6, 3]], [[14, 11, 0], [2, 7, 3]], [[3, 8, 0], [17, 6, 4]],
  [[12, 9, 0], [2, 6, 4]], [[3, 8, 0], [16, 8, 3]], [[5, 8, 0], [16, 9, 3]],
];
const vertical = (id) => manifest[id].height > manifest[id].width;
function place(id) {
  const L = data.layout, n = L.length, first = L[0], second = L[1];
  if (first && first.length === 1 && second && second.length === 1) { // due singole in cima: la prima diventa una coppia
    const [a, b] = PAIR[n % PAIR.length];
    const fit = (pid, [c, s, off]) => [pid, c, vertical(pid) ? Math.min(s, 7) : s, off];
    L[0] = [fit(id, a), fit(first[0][0], b)];
  } else {
    const [c, s] = vertical(id) ? SINGLE_V[n % SINGLE_V.length] : SINGLE[n % SINGLE.length];
    L.unshift([[id, c, s, 0]]);
  }
}

const done = [], failed = [];
for (const file of args) {
  const id = toId(file);
  try {
    if (!id) throw new Error('nome del file non valido');
    const { title, alt } = await readTitles(sharp, file);
    const known = data.photos.find((p) => p.id === id);
    if (!known && !title) throw new Error('manca il Titolo: scrivilo in Lightroom (pannello Info) ed esporta includendo i metadati');
    const old = (await readdir(out)).filter((x) => x.startsWith(id + '-'));
    await Promise.all(old.map((x) => rm(join(out, x))));
    manifest[id] = await makeVariants(sharp, file, out, id);
    if (known) {
      if (title) known.title = title;
      if (alt || title) known.alt = alt || title;
      console.log(`aggiornata ${id}: «${known.title}»`);
    } else {
      data.photos.unshift({ id, title, alt: alt || title });
      place(id);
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
  `{\n "photos": [\n${data.photos.map((p) => '  ' + j(p)).join(',\n')}\n ],\n "layout": [\n${data.layout.map((g) => '  ' + j(g)).join(',\n')}\n ]\n}\n`);
if (doneFile) await writeFile(doneFile, done.map((id) => id + '\n').join(''));
if (failed.length) { console.error('Non pubblicate:\n' + failed.map((f) => '- ' + f).join('\n')); process.exit(2); }
