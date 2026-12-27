# Pubblicare foto da Lightroom con "Condividi"

Da iPhone, iPad o Mac: in Lightroom scrivi **Titolo** e **Didascalia**, condividi la foto con il Comando Rapido
**Pubblica in galleria** e dopo 2–3 minuti la foto è online nel collage, al posto dato dalla sua data di scatto (le più recenti in alto).

## Come funziona

1. Il Comando Rapido invia il JPEG al Worker **ao-gallery-upload** di Cloudflare (`worker/`), con un token segreto.
2. Il Worker salva la foto nel bucket privato R2 **ao-gallery-originals**, cartella `inbox/`, e avvia il workflow
   **Foto da Lightroom** su GitHub.
3. Il workflow (`.github/workflows/ingest.yml` → `scripts/ingest.sh`):
   - legge **Titolo** (→ titolo della didascalia nel visore) e **Didascalia** (→ testo alternativo; se manca, si usa il titolo)
     e le **parole chiave** `galleria:<raccolta>` (→ raccolte della Galleria, vedi sotto);
   - legge i dati di scatto e il luogo (→ pulsante ⓘ del visore, vedi sotto);
   - genera AVIF e WebP a 480/960/1600/2400/3200 px, JPEG fino a 1600 px e un AVIF a piena larghezza per lo zoom
     (`scripts/add-photos.mjs`), li carica nel bucket
     pubblico **ao-gallery-photo** (servito da `https://img.albertorsini.it`) e salva l'originale in **ao-gallery-originals**;
   - aggiorna `images/manifest.json` e `content/photos.json`, legge la data di scatto, ordina le foto dalla più recente alla più
     vecchia e ricalcola la disposizione di tutto il collage secondo lo schema (coppia, coppia, singola larga, singola…);
   - rigenera `site/index.html` e le pagine delle raccolte (`site/galleria/`), esegue `npm run check`, fa il commit su `main` e avvia **Deploy to GitHub Pages**;
   - svuota `inbox/`.
4. Se una foto non va (manca il Titolo), le altre vengono pubblicate lo stesso. Il workflow finisce in errore e GitHub ti
   manda un'email con il motivo: correggi in Lightroom e condividi di nuovo. Un file che non è JPG lo rifiuta subito il Worker.

Nel repository vanno solo testi (titoli, misure delle foto, HTML): le immagini stanno su R2.

**Il nome del file decide quale foto è.** `DSC01445.jpg` diventa la foto `DSC01445`. Se ricondividi una foto con lo stesso
nome (per esempio dopo averla ritoccata), **sostituisce** quella pubblicata e mantiene la sua posizione nell'elenco.

## Preparazione (una volta sola)

### 1. Cloudflare R2 e GitHub
- Bucket **ao-gallery-photo** (pubblico, dominio `img.albertorsini.it`) e **ao-gallery-originals** (privato, nessun dominio).
- Token API di R2 con *Object Read & Write* sui due bucket.
- Su GitHub, **Settings → Secrets and variables → Actions**: segreti `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY`,
  variabile `R2_ACCOUNT_ID` (solo il codice di 32 caratteri dell'indirizzo `….r2.cloudflarestorage.com`).
- Facoltativo: variabile `CONTACT_EMAIL` (l'email del sito; senza, il workflow riusa quella già pubblicata).

### 2. Token GitHub per il Worker
GitHub → foto profilo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
- *Repository access*: **Only select repositories** → `ao-gallery`
- *Permissions → Repository permissions → Actions*: **Read and write** (nient'altro)
- *Expiration*: fino a un anno; alla scadenza ne generi uno nuovo e ripeti `secret put GITHUB_TOKEN` (punto 3).

### 3. Pubblicazione del Worker (dal Mac, nella cartella del repository)
```sh
cd worker
npx wrangler@4.173.1 login                        # si apre il browser: accedi a Cloudflare e autorizza
npx wrangler@4.173.1 secret put GITHUB_TOKEN      # incolla il token del punto 2
openssl rand -hex 32 | pbcopy                     # crea il token del Comando Rapido e lo copia negli appunti
npx wrangler@4.173.1 secret put UPLOAD_TOKEN      # incolla (⌘V) il token appena creato
npx wrangler@4.173.1 deploy                       # alla fine mostra l'indirizzo …workers.dev del Worker
```
Prima di copiare altro, incolla il token `UPLOAD_TOKEN` anche nel Comando Rapido (punto 4). Non metterlo in nessun file
del repository. Per cambiarlo: ripeti le ultime tre righe e aggiorna il Comando Rapido.

### 4. Comando Rapido "Pubblica in galleria"
Crealo nell'app **Comandi Rapidi** su iPhone: con iCloud arriva da solo anche su iPad e Mac.

Nelle impostazioni del comando (icona ⓘ):
- **Mostra nel foglio di condivisione**: attivo; tipi accettati: **Immagini** e **File**
- su Mac: **Usa come azione rapida** → **Finder**

Azioni, in ordine:

1. **Ripeti con ogni elemento** in *Input comando rapido*
2. → **Ottieni dettagli dei file**: *Nome* di *Elemento della ripetizione*
3. → **Codifica URL** di *Nome*
4. → **Ottieni contenuti dell'URL**
   - URL: `https://ao-gallery-upload.<il-tuo-sottodominio>.workers.dev/upload?name=[URL codificato].jpg`
     (l'indirizzo esatto lo stampa `wrangler deploy`)
   - Metodo: **POST**
   - Intestazioni: `Authorization` = `Bearer ` seguito dal token `UPLOAD_TOKEN` (uno spazio dopo `Bearer`)
   - Corpo della richiesta: **File** → *Elemento della ripetizione*
5. → **Mostra notifica**: *Contenuti dell'URL* (il Worker risponde, per esempio, `DSC01445 ricevuta: online tra 2–3 minuti`)
6. **Fine ripetizione**

## Uso

### iPhone e iPad (Lightroom)
1. Nel pannello **Info** della foto compila **Titolo** (breve, es. *Oltre la soglia*) e **Didascalia** (descrizione per
   chi non vede la foto, es. *Giardino con un ponte di mattoni visto attraverso porte di legno rosso*).
   Per metterla in una raccolta della **Galleria** aggiungi la parola chiave `galleria:` seguita dal nome, es. `galleria:Vietnam`
   (più raccolte: più parole chiave). Le altre parole chiave non contano.
2. Icona di condivisione → **Esporta come…**: tipo **JPG**, **dimensioni originali** (piena risoluzione), **tutti i metadati
   inclusi**, anche info fotocamera e posizione (servono Titolo, Didascalia, dati di scatto e luogo).
3. Nel foglio di condivisione scegli **Pubblica in galleria**. Puoi selezionare più foto insieme.

### Mac (Lightroom e Lightroom Classic)
Su Mac Lightroom non apre il foglio di condivisione di sistema: si esporta in una cartella e poi si usa l'azione rapida.

1. Crea una volta un **preset di esportazione "Galleria"**: JPEG, qualità 85–90, **senza ridimensionare** (piena risoluzione), sRGB, metadati
   **Tutti i metadati**, con **Rimuovi info posizione** non selezionato (altrimenti si perdono anche i nomi di luogo e città), cartella
   per esempio `~/Pictures/Galleria`.
2. Esporta le foto con quel preset, poi nel Finder seleziona i file → tasto destro → **Azioni rapide → Pubblica in galleria**.

**Invio automatico (consigliato): cartella che invia da sola.** Con una *Folder Action* di Automator ogni JPG esportato
nella cartella `Galleria` viene inviato senza passare dal Finder. Funziona con Lightroom e con Lightroom Classic.

1. **Automator → New Document → Folder Action**; in alto *Folder Action receives files and folders added to* → **Other…** →
   la cartella `Galleria`.
2. Aggiungi l'azione **Run Shell Script**, con *Shell* `/bin/zsh` e *Pass input* **as arguments**, e incolla:

   ```sh
   # Invia tutti i JPG della cartella Galleria e li sposta in Galleria/Inviate.
   # Un file non inviato resta nella cartella e riparte al prossimo export; una sola esecuzione alla volta.
   dir="$HOME/Pictures/Galleria"; lock="/tmp/pubblica-galleria.lock"
   mkdir "$lock" 2>/dev/null || exit 0
   trap 'rmdir "$lock"' EXIT
   mkdir -p "$dir/Inviate"
   sleep 8   # lascia finire a Lightroom l'esportazione
   while true; do
     files=("$dir"/*.(jpg|JPG|jpeg|JPEG)(N))
     (( ${#files} )) || break
     for f in $files; do
       sleep 2   # il file deve essere completo prima dell'invio
       shortcuts run "Pubblica in galleria" --input-path "$f" && mv -f "$f" "$dir/Inviate/"
     done
   done
   ```
3. Salva (**⌘S**) come `Invia in galleria`.

Perché è fatto così: le foto inviate vengono spostate in `Galleria/Inviate`, quindi la cartella di arrivo resta vuota, un nuovo
export non sovrascrive file già presenti (macOS non segnala i file sovrascritti) e un file non inviato riparte da solo.
Il ciclo ricontrolla la cartella finché è vuota, così le foto che Lightroom finisce di scrivere durante l'invio non si perdono.
Se cambi il percorso della cartella, aggiorna `dir` nello script. `Galleria/Inviate` si può svuotare quando vuoi.

## Da sapere
- **Dimensioni**: esporta a piena risoluzione (Sony a6400: 6000 × 4000 px). Il sito pubblica fino a 3200 px, nitidi a tutto
  schermo; l'originale resta privato in R2 e serve per rigenerare le varianti in futuro. Una foto esportata più piccola
  funziona lo stesso, ma senza le varianti più grandi (il workflow lo segnala).
- **Privacy**: le varianti pubblicate sono senza EXIF e il sito non legge mai le coordinate GPS: mostra solo i nomi scritti nei
  campi del luogo. Non scrivere lì indirizzi privati. Gli originali, GPS compreso se c'è, restano in un bucket privato.
- **Versioni vecchie**: quando sostituisci una foto, le sue varianti precedenti restano su R2 (il nome cambia a ogni versione).
  Occupano poco spazio e si possono cancellare dalla dashboard di Cloudflare.
- **Posto nel collage**: è automatico e si ricalcola a ogni invio. Lo schema (`SCHEMA` in `scripts/build-html.mjs`) è una
  sequenza fissa di posti; le foto li riempiono in ordine di data di scatto, dalla più recente. Le verticali vengono ristrette
  (al massimo 10 colonne da sole, 8 in coppia) per non diventare altissime. Le foto senza data (campo `date`
  in `content/photos.json`, formato `AAAA-MM-GGTHH:MM:SS`) vanno in fondo; per correggere una data modificala lì, poi
  `node scripts/build-html.mjs` e `npm run check`.
- **Titoli e testi alternativi**: si cambiano in `content/photos.json`, oppure ricondividendo la foto con i metadati corretti.
- **Togliere una foto**: eliminala da `content/photos.json`, poi rigenera.
- **Se qualcosa non va**: GitHub → **Actions → Foto da Lightroom** mostra il riepilogo di ogni invio. Il workflow si può anche
  rilanciare a mano (*Run workflow*).

## Informazioni di scatto (pulsante ⓘ)
Il visore mostra fotocamera, obiettivo, dimensioni, focale, tempo, diaframma, ISO e, se compilati in Lightroom, **luogo**
(*Location*), **città**, **provincia/stato** e **paese**. I campi vuoti non compaiono. I dati stanno in `info` di
`content/photos.json` e si possono correggere lì; ricondividendo la foto valgono di nuovo quelli di Lightroom, quindi
conviene correggerli anche lì.

Per aggiornarli **senza ricaricare le foto**: esporta i JPG in una cartella (anche piccoli, nomi originali, tutti i metadati), poi
`node scripts/add-info.mjs <cartella>`, `node scripts/build-html.mjs` e `npm run check`.

## Raccolte della Galleria
La parola chiave `galleria:Vietnam` mette la foto nella raccolta *vietnam* (nome in minuscolo, spazi e accenti diventano
trattini: `galleria:Città d'acqua` → `citta-d-acqua`). Una raccolta nuova compare da sola nel menu **Galleria**, con il
nome preso dal tag; nome e ordine nel menu si scelgono in `collections` di `content/photos.json`. Reinviare una foto già pubblicata aggiunge le raccolte nuove ma non toglie quelle che aveva: per
toglierla da una raccolta si modifica `tags` in `content/photos.json`.
