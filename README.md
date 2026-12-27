# ao-gallery

Sito fotografico personale di Alberto Orsini: italiano, galleria, stile **Stampa** (dalla style library). Online su https://gallery.albertorsini.it
(repository https://github.com/orsinialberto/ao-gallery, pubblicato con GitHub Pages).

## Struttura
- `brief/` brief e materiali ricevuti · `audit/` audit · `content/photos.json` elenco e ordine delle foto (titolo, testo alternativo, raccolte) e raccolte della Galleria
- `images/source/` foto originali (DSC*.jpg e IMG_*.jpg/jpeg, non rinominate). **Solo locale: ignorata da git, non è nel repository**. Le foto arrivate da Lightroom con "Condividi" non hanno l'originale qui
- `images/generated/` immagini generate + `prompts.md`
- `mockups/stampa/` DESIGN.md e preview originali dello stile (riferimento)
- `site/` sito di produzione (è la cartella pubblicata): `index.html` (collage), `galleria/<raccolta>/` (una pagina per raccolta), `404.html`, `style.css`, `tokens.css`, `script.js` (splash d'ingresso e visore), `sitemap.xml`, `robots.txt`, `CNAME`, favicon, font, `images/og.jpg`
- **Foto**: su Cloudflare R2, non nel repository. Bucket pubblico `ao-gallery-photo` (servito da `https://img.albertorsini.it`: AVIF/WebP fino a 3200 px, JPEG fino a 1600 px, e un AVIF a piena larghezza per lo zoom, scaricato solo quando si ingrandisce) e bucket privato `ao-gallery-originals` (originali `<id>.jpg` e foto in arrivo in `inbox/`). Indirizzo e misure in `scripts/images-lib.mjs`, accesso in `scripts/r2.mjs`
- `worker/` Worker Cloudflare che riceve le foto dal Comando Rapido
- `scripts/` build, check e anteprima
- `.github/workflows/deploy.yml` deploy · `.github/workflows/ingest.yml` foto condivise da Lightroom (avviato dal Worker)

## Comandi (Node >= 20; il sito non ha dipendenze, gli script delle immagini usano `sharp`)
- `npm run preview` serve `site/` su http://127.0.0.1:4173/ (`npm run preview -- 8080` per altra porta)
- `npm test` prova la lettura dei metadati delle foto (richiede `npm ci`)
- `npm run check` verifica file richiesti, coerenza di `content/photos.json` con manifest e pagina, link/asset locali, sintassi JS e che ogni foto sia online su R2 (`node scripts/check.mjs --offline` salta quest'ultimo controllo)

## Come si modifica il sito
`site/index.html`, la cartella `site/galleria/` e il blocco `/*GRID*/…/*END*/` di `site/style.css` sono **generati** da `scripts/build-html.mjs`: non modificarli a mano.
Elenco delle foto, testi alternativi, titoli delle didascalie del visore, date di scatto (`date`) e informazioni del pulsante ⓘ (`info`: dati di scatto e luogo) stanno in `content/photos.json`.

**Galleria**: ogni foto può avere `"tags": ["vietnam"]`; per ogni tag lo script genera `site/galleria/<tag>/index.html`, identica
alla home (splash, collage con lo stesso schema, visore) ma con le sole foto con quel tag. Le raccolte sono nel menu a tendina
**Galleria** dell'header, dopo la voce **Tutte** che riporta alla home. In `"collections"` (in cima al file) si scelgono nome (`title`) e ordine nel menu; un tag senza voce usa
il nome del tag. La home resta il collage di tutte le foto. Con "Condividi da Lightroom" il tag arriva dalla parola chiave `galleria:<nome>`. Il collage mostra le foto dalla data di scatto più recente alla più vecchia; quelle senza data vanno in fondo, nell'ordine del file. Lo schema del collage desktop (`SCHEMA`: sequenza fissa di posti, coppia, coppia, singola larga, singola…) sta nello script: a ogni build le foto riempiono i posti in quest'ordine, quindi a ogni foto aggiunta tutta la disposizione si ricalcola e lo schema resta rispettato. Nello script anche layout mobile (`M_SPAN`), dominio (`SITE`), meta tag, 404, sitemap e robots.
L'indirizzo dell'icona email non è scritto nello script: arriva dalla variabile d'ambiente `CONTACT_EMAIL`, da impostare sul proprio computer (senza, lo script si ferma senza scrivere nulla).
Dopo ogni modifica: `node scripts/build-html.mjs` poi `npm run check`. Stile, splash e visore si modificano direttamente in `site/style.css` e `site/script.js`.

## Aggiungere o cambiare foto
**Il modo semplice: "Condividi" da Lightroom** (iPhone, iPad, Mac). Si scrivono Titolo e Didascalia in Lightroom e si condivide con il Comando Rapido "Pubblica in galleria": GitHub fa tutto il resto e pubblica. Preparazione e uso: [`docs/condividi-da-lightroom.md`](docs/condividi-da-lightroom.md).

In locale, con lo stesso risultato (servono le chiavi di R2 in un file `.env`, ignorato da git: `R2_ACCOUNT_ID=…`, `R2_ACCESS_KEY_ID=…`, `R2_SECRET_ACCESS_KEY=…`):
1. `npm ci` (installa `sharp` e `aws4fetch`, alle versioni bloccate in `package-lock.json`).
2. `node --env-file=.env scripts/add-photos.mjs percorso/DSC01234.jpg …`: genera le immagini, le carica su R2 con l'originale, aggiorna `images/manifest.json` e aggiunge la foto a `content/photos.json` (titolo, testo alternativo e data di scatto dai metadati). Se la foto c'è già, la sostituisce.
3. Eventuali ritocchi a titoli, testi o date in `content/photos.json` → `node scripts/build-html.mjs` → `npm run check` → commit di `site/`, `content/` e `images/manifest.json`.

Per aggiornare solo dati di scatto e luogo, senza ricaricare le foto: `node scripts/add-info.mjs <cartella di JPG>`, poi il punto 3.

Per rigenerare le immagini dagli originali in `images/source/`: `node --env-file=.env scripts/build-images.mjs` (lascia com'è il resto).
**La CI di deploy non genera immagini**: pubblica `site/` com'è committato, dopo aver controllato che le foto siano online su R2.

## Pubblicazione
- Ogni **push su `main`** (e ogni invio da Lightroom, tramite `ingest.yml`) avvia `.github/workflows/deploy.yml`: esegue `npm run check` e, se passa, pubblica `site/` su GitHub Pages. Se il check fallisce il sito online non cambia. Gli altri branch non avviano nulla; il workflow si può rilanciare a mano da Actions (`workflow_dispatch`).
- Dominio `gallery.albertorsini.it`: file `site/CNAME`; record DNS `CNAME gallery` → `orsinialberto.github.io`; in Settings → Pages: Source "GitHub Actions", custom domain ed Enforce HTTPS. Se cambia il dominio: aggiorna `SITE` in `scripts/build-html.mjs`, `site/CNAME` e rigenera.
- Cronologia: `main` è stato ricreato con un solo commit per non caricare gli originali (391 MB). La cronologia completa è nei branch **locali** `archivio-sviluppo` e `archivio-main`; non vanno pubblicati.

## Note
- Stack: sito statico HTML/CSS/JS, nessun framework, nessun tracking, font self-hosted. L'unica risorsa esterna sono le foto su `img.albertorsini.it` (R2, dominio proprio); il `check` rifiuta tutte le altre (i soli link cliccabili esterni sono ammessi).
- Il check non include validazione HTML né Lighthouse.
- Splash d'ingresso e visore a miniature sono ispirati al comportamento di gregorcollienne.com (solo il comportamento, nessun codice o asset copiato); tempi e curve in `site/script.js` e `site/style.css`.
