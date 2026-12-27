// Genera site/index.html, le pagine delle raccolte della galleria (site/galleria/<tag>/) e le regole di posizionamento del collage (blocco GRID in
// site/style.css per la home, <style> nella pagina per ogni raccolta) da content/photos.json e images/manifest.json.
// Uso: node scripts/build-html.mjs (dopo build-images.mjs); richiede la variabile d'ambiente CONTACT_EMAIL
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { jpegWidths, variantUrl, zoomUrl } from './images-lib.mjs';

const EMAIL = process.env.CONTACT_EMAIL; // indirizzo dell'icona "Scrivimi una email"
if (!EMAIL) { // ci si ferma prima di scrivere qualsiasi file, per non pubblicare un link vuoto
  console.error('Manca la variabile d’ambiente CONTACT_EMAIL (indirizzo per l’icona email del sito).');
  process.exit(1);
}

const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(root + 'images/manifest.json', 'utf8'));
// anteprima social: site/images/og.jpg è un'immagine fissa (ritaglio di "Tramonto a Tam Coc"), con il suo testo alternativo
const OG_ALT = 'Barche ormeggiate al tramonto, con il sole sopra le montagne';
const SITE = 'https://gallery.albertorsini.it'; // dominio di pubblicazione (sitemap, canonical, Open Graph)

// Elenco foto: content/photos.json (aggiornato anche in automatico da scripts/add-photos.mjs) · alt · titolo (didascalia
// del visore; il numero viene dall'ordine) · date (data di scatto, dai metadati) · tags (raccolte della galleria, facoltativo)
// · info (dati di scatto e luogo per il pulsante ⓘ del visore, facoltativo; vedi readInfo in images-lib.mjs).
// Ordine del board: dalla data di scatto più recente alla più vecchia; le foto senza data vanno dopo, nell'ordine del file.
const data = JSON.parse(await readFile(root + 'content/photos.json', 'utf8'));
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const byDate = [...data.photos].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

// Schema del collage desktop (24 colonne): sequenza fissa di gruppi di MASSIMO 2 foto, uno sotto l'altro, sfalsati,
// con il ritmo della preview: coppia, coppia, singola larga, singola…  Ogni posto è [colonna iniziale, colonne occupate,
// sfasamento in righe dall'inizio del gruppo]. A ogni build le foto riempiono i posti nell'ordine dell'elenco, quindi
// lo schema è sempre rispettato anche quando si aggiungono foto in cima; finiti i posti, lo schema riparte dall'inizio.
const SCHEMA = [
  [[5, 9, 0], [19, 6, 4]], [[2, 13, 0], [18, 6, 3]], [[9, 16, 0]], [[3, 8, 0]], [[14, 11, 0], [2, 7, 3]],
  [[3, 8, 0], [17, 6, 4]], [[6, 14, 0]], [[3, 9, 0]], [[12, 9, 0], [2, 6, 4]], [[8, 16, 0]],
  [[3, 8, 0], [16, 8, 3]], [[7, 13, 0]], [[3, 7, 0], [18, 6, 3]], [[9, 12, 0]], [[5, 8, 0], [16, 9, 3]],
  [[3, 7, 0], [13, 11, 4]], [[6, 14, 0]], [[11, 8, 0]], [[14, 10, 0], [3, 7, 3]], [[10, 10, 0]], [[8, 15, 0]],
  [[4, 13, 0], [19, 5, 3]], [[3, 9, 0], [14, 9, 4]]
];
// Le foto verticali non superano 10 colonne da sole e 8 in coppia (altrimenti diventerebbero altissime): una singola
// resta centrata sul suo posto, in una coppia resta fermo il lato esterno (quello lontano dall'altra foto).
const V_MAX = [10, 8];
const D_GAP = 3; // righe vuote tra un gruppo e il successivo (preview: 2–4)
const M_GAP = 2; // come la preview mobile
// px di riferimento: desktop 1440 (colonna 45,28, riga 28,8) · mobile 390 (colonna 33,375, riga 24); gap 11
const rowsFor = (aspect, span, colw, row) => Math.max(3, Math.round(((span * colw + (span - 1) * 11) / aspect + 11) / (row + 11)));

// <picture> responsive (AVIF, WebP, JPEG) di una foto
const picture = (id, alt, sizes, attrs) => {
  const m = manifest[id];
  const set = (ext) => (ext === 'jpg' ? jpegWidths(m) : m.widths).map((w) => `${variantUrl(id, w, ext, m.v)} ${w}w`).join(', ');
  const big = variantUrl(id, jpegWidths(m).at(-1), 'jpg', m.v);
  return `<picture><source type="image/avif" srcset="${set('avif')}" sizes="${sizes}"><source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">` +
    `<img src="${big}" srcset="${set('jpg')}" sizes="${sizes}" width="${m.width}" height="${m.height}" alt="${alt}"${attrs}></picture>`;
};

// Collage di un elenco di foto (già in ordine): figure per #s02-griglia e regole di posizionamento (desktop e mobile)
function collage(photos) {
  const P = photos.map(({ id, alt, title, info }) => [id, esc(alt), esc(title), info ? ` data-info="${esc(JSON.stringify(info))}"` : '']);
  const GROUPS = [];
  for (let n = 1, k = 0; n <= P.length; k++) {
    const slots = SCHEMA[k % SCHEMA.length].slice(0, P.length - n + 1);
    GROUPS.push(slots.map(([c, s, off], j) => {
      const m = manifest[P[n - 1 + j][0]], max = V_MAX[slots.length - 1];
      if (m.height > m.width && s > max) {
        const left = slots.length === 1 ? c + Math.floor((s - max) / 2) : (c < slots[1 - j][0] ? c : c + s - max);
        [c, s] = [left, max];
      }
      return [n + j, c, s, off];
    }));
    n += slots.length;
  }
  // Mobile: una foto per volta, a zig-zag: [colonne occupate, sinistra|destra]
  // larghezza mobile (colonne su 8): orizzontali grandi (7–8), verticali un po' più strette (6), con zig-zag leggero
  const M_SPAN = P.map(([id], i) => { const m = manifest[id]; return m.height > m.width ? 6 : (i % 2 ? 8 : 7); });

  const place = {}; let dr = 1;
  for (const g of GROUPS) {
    let h = 0;
    for (const [n, c, s, off] of g) {
      const m = manifest[P[n - 1][0]], r = rowsFor(m.width / m.height, s, 45.28, 28.8);
      place[n] = { d: [c, c + s, dr + off, dr + off + r] }; h = Math.max(h, off + r);
    }
    dr += h + D_GAP;
  }
  const dRows = Math.max(1, dr - D_GAP); // +1 riga: su schermi larghi le foto (che seguono le proporzioni) superano un po' le righe calcolate
  let mr = 1;
  P.forEach(([id], i) => {
    const m = manifest[id], s = M_SPAN[i], r = rowsFor(m.width / m.height, s, 33.375, 24);
    const c = i % 2 ? 9 - s : 1;
    place[i + 1].m = [c, c + s, mr, mr + r]; mr += r + M_GAP;
  });

  let html = '', desk = '', mob = '';
  P.forEach(([id, alt], i) => {
    const m = manifest[id], n = i + 1, { d: [c1, c2, r1, r2], m: [m1, m2, mr1, mr2] } = place[n];
    const big = variantUrl(id, jpegWidths(m).at(-1), 'jpg', m.v);
    const sizes = `(max-width:767px) ${Math.round(((m2 - m1) / 8) * 100)}vw, ${Math.round(((c2 - c1) / 24) * 100)}vw`;
    const eager = i < 4 || id === 'DSC00497';
    html += `  <figure class="ph p${n} rv" style="--d:${(0.288 + i * 0.024).toFixed(3)}s;--ar:${m.width}/${m.height}" data-title="${P[i][2]}"${P[i][3]}${m.zoom ? ` data-zoom="${zoomUrl(id, m)}"` : ''}><a href="${big}" aria-label="Ingrandisci: ${alt}">` +
      `${picture(id, alt, sizes, `${eager ? (i === 0 ? ' fetchpriority="high"' : '') : ' loading="lazy"'} decoding="async"`)}</a></figure>\n`;
    desk += `.p${n}{grid-column:${c1}/${c2};grid-row:${r1}/${r2}}\n`;
    mob += `  .p${n}{grid-column:${m1}/${m2};grid-row:${mr1}/${mr2}}\n`;
  });
  const mTotal = Math.max(1, mr - M_GAP - 1);
  const css = `#s02-griglia{grid-template-rows:repeat(${dRows},var(--row))}\n${desk}@media (max-width:767px){\n  #s02-griglia{grid-template-rows:repeat(${mTotal},var(--row))}\n${mob}}\n`;
  return { html, css };
}

// Raccolte della galleria: una per ogni tag usato dalle foto. In "collections" di content/photos.json, facoltativi, nome
// (title) e ordine nel menu; un tag senza voce prende il nome dal tag e va in fondo, in ordine alfabetico.
const known = data.collections || [];
const tags = [...new Set(byDate.flatMap((p) => p.tags || []))];
const order = [...known.map((c) => c.id).filter((id) => tags.includes(id)), ...tags.filter((t) => !known.some((c) => c.id === t)).sort()];
const collections = order.map((id) => ({
  id, title: known.find((x) => x.id === id)?.title || id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' '),
  photos: byDate.filter((p) => (p.tags || []).includes(id))
}));

const title = 'Alberto Orsini — Fotografia';
const desc = 'Portfolio fotografico di Alberto Orsini.';
// abs: percorsi dalla radice del sito (pagine in sottocartelle e 404); la home usa quelli relativi
const head = (t, d, abs, extra = '') => `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<link rel="icon" href="${abs ? '/' : ''}favicon-32.png" sizes="32x32" type="image/png">
<link rel="icon" href="${abs ? '/' : ''}favicon.svg" sizes="any" type="image/svg+xml">
<link rel="apple-touch-icon" href="${abs ? '/' : ''}apple-touch-icon.png">
<link rel="preload" href="${abs ? '/' : ''}fonts/Karla-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${abs ? '/' : ''}style.css">
${extra}</head>`;
// canonical e Open Graph della pagina all'indirizzo path; splash d'ingresso nelle pagine con il collage
const og = (path, t, d, splash) => `<link rel="canonical" href="${SITE}${path}">
<meta property="og:type" content="website"><meta property="og:locale" content="it_IT"><meta property="og:site_name" content="Alberto Orsini">
<meta property="og:title" content="${t}"><meta property="og:description" content="${d}">
<meta property="og:url" content="${SITE}${path}"><meta property="og:image" content="${SITE}/images/og.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${OG_ALT}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F6F4EF">
${splash ? `<script>try{if(!matchMedia('(prefers-reduced-motion:reduce)').matches){var h=document.documentElement;h.classList.add('splash');setTimeout(function(){h.classList.add('loaded','finished','settled')},7000)}}catch(e){}</script>\n` : ''}`;
// header con il nome (porta all'hub) e la navigazione: menu a tendina Galleria con "Tutte" (la home) e le raccolte
// (aria-current sulla pagina aperta; <details>: funziona anche senza JS, script.js lo chiude al clic fuori e con Esc), Instagram, email
const galleryMenu = (current) => collections.length ? `
    <li class="rv" style="--d:.048s"><details class="gal"><summary class="nav-txt">Galleria<svg class="chev" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4"/></svg></summary>
      <ul class="gal-menu"><li><a href="/"${current ? '' : ' aria-current="page"'}>Tutte</a></li>${collections.map((c) => `<li><a href="/galleria/${c.id}/"${c.id === current ? ' aria-current="page"' : ''}>${esc(c.title)}</a></li>`).join('')}</ul></details></li>` : '';
const header = (current) => `<!-- 01 · Header -->
<header id="s01-header">
  <a class="site-name rv" href="https://albertorsini.it/" style="--d:0s">Alberto Orsini</a>
  <nav aria-label="Galleria e contatti"><ul class="nav">${galleryMenu(current)}
    <li class="rv" style="--d:.072s"><a href="https://www.instagram.com/albertorsini/" target="_blank" rel="noopener noreferrer" aria-label="Instagram (si apre in una nuova scheda)"><svg viewBox="0 0 17 17" aria-hidden="true"><rect x="1.5" y="1.5" width="14" height="14" rx="4"/><circle cx="8.5" cy="8.5" r="3.3"/><circle cx="12.4" cy="4.6" r=".6"/></svg></a></li>
    <li class="rv" style="--d:.096s"><a href="mailto:${EMAIL}" aria-label="Scrivimi una email"><svg viewBox="0 0 17 17" aria-hidden="true"><rect x="1.5" y="3.5" width="14" height="10" rx="1"/><path d="M2 4.5l6.5 5 6.5-5"/></svg></a></li>
  </ul></nav>
</header>`;
const footer = `<!-- 03 · Footer -->
<footer id="s03-footer">
  <p class="credit rv" style="--d:.432s">© 2026 Alberto Orsini</p>
</footer>`;
// pagina con un collage (home e raccolte, identiche tranne le foto): visore, freccia "torna in alto", script.
// c: raccolta mostrata (assente nella home)
const collagePage = (top, h1, c, grid) => `${top}
<body>
<a class="skip" href="#s02-griglia">Salta al contenuto</a>
${header(c?.id)}
<main>
${h1}
<!-- 02 · Griglia collage -->
<section id="s02-griglia" class="fluid" aria-label="Fotografie${c ? `: ${esc(c.title)}` : ''}">
${grid.html}</section>
</main>
${footer}
<button id="to-top" class="to-top" type="button" aria-label="Torna in alto" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
<script src="${c ? '/' : ''}script.js" defer></script>
</body>
</html>
`;

// Home: collage con tutte le foto
const home = collage(byDate);
await writeFile(root + 'site/index.html', collagePage(head(title, desc, false, og('/', title, desc, true)), '<h1 class="sr">Alberto Orsini — Fotografia</h1>', null, home));
const css = await readFile(root + 'site/style.css', 'utf8');
await writeFile(root + 'site/style.css', css.replace(/\/\*GRID\*\/[\s\S]*?\/\*END\*\//, `/*GRID*/\n${home.css}/*END*/`));

// Galleria: una pagina per raccolta (site/galleria/<tag>/index.html), come la home ma con le sole foto della raccolta.
// La cartella si rigenera da zero, così una raccolta senza più foto sparisce.
await rm(root + 'site/galleria', { recursive: true, force: true });
for (const c of collections) {
  const t = `${esc(c.title)} — Alberto Orsini`, d = `${esc(c.title)}: fotografie di Alberto Orsini.`, grid = collage(c.photos);
  await mkdir(root + `site/galleria/${c.id}`, { recursive: true });
  await writeFile(root + `site/galleria/${c.id}/index.html`, collagePage(head(t, d, true, og(`/galleria/${c.id}/`, t, d, true) + `<style>\n${grid.css}</style>\n`),
    `<h1 class="sr">Alberto Orsini — ${esc(c.title)}</h1>`, c, grid));
}

const notFound = `${head('Pagina non trovata — Alberto Orsini', 'Pagina non trovata.', true)}
<body>
<header id="s01-header">
  <a class="site-name rv" href="https://albertorsini.it/" style="--d:0s">Alberto Orsini</a>
</header>
<main class="nf">
  <h1 class="rv" style="--d:.2s">Pagina non trovata</h1>
  <p class="rv" style="--d:.3s"><a href="/">Torna alla home</a></p>
</main>
</body>
</html>
`;
await writeFile(root + 'site/404.html', notFound.replace('<meta name="description" content="Pagina non trovata.">', '<meta name="description" content="Pagina non trovata."><meta name="robots" content="noindex">'));

const urls = ['/', ...collections.map((c) => `/galleria/${c.id}/`)];
await writeFile(root + 'site/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>\n`).join('')}</urlset>\n`);
await writeFile(root + 'site/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
