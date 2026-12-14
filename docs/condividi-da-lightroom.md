# Pubblicare foto da Lightroom con "Condividi"

Da iPhone, iPad o Mac: in Lightroom scrivi **Titolo** e **Didascalia**, condividi la foto con il Comando Rapido
**Pubblica in galleria** e dopo 2–3 minuti la foto è online nel collage, al posto dato dalla sua data di scatto (le più recenti in alto).

## Come funziona

1. Il Comando Rapido carica il JPEG nella cartella `inbox/` del branch **`inbox`** del repository (API di GitHub, con un token personale).
2. Il workflow **Foto da Lightroom** (`.github/workflows/ingest.yml` → `scripts/ingest.sh`) parte da solo e:
   - legge **Titolo** (→ titolo della didascalia nel visore) e **Didascalia** (→ testo alternativo; se manca, si usa il titolo);
   - genera AVIF/WebP/JPEG a 480/960/1600 px (`scripts/add-photos.mjs`), aggiorna `images/manifest.json` e `content/photos.json`;
   - legge la data di scatto, ordina le foto dalla più recente alla più vecchia e ricalcola la disposizione di tutto il collage secondo lo schema (coppia, coppia, singola larga, singola…);
   - rigenera `site/index.html`, esegue `npm run check`, fa il commit su `main` e avvia **Deploy to GitHub Pages**;
   - svuota `inbox/`.
3. Se una foto non va (manca il Titolo, oppure il formato non è JPG), le altre vengono pubblicate lo stesso. Il workflow
   finisce in errore e GitHub ti manda un'email con il motivo: correggi in Lightroom e condividi di nuovo.

**Il nome del file decide quale foto è.** `DSC01445.jpg` diventa la foto `DSC01445`. Se ricondividi una foto con lo stesso
nome (per esempio dopo averla ritoccata), **sostituisce** quella pubblicata e mantiene la sua posizione nell'elenco.

## Preparazione (una volta sola)

### 1. Branch `inbox`
Dopo che queste modifiche sono su `main`: su GitHub, nella pagina del repository, apri **Branches → New branch**,
scrivi `inbox` e crealo da `main`.

### 2. Email del sito (facoltativo)
Il workflow riusa l'indirizzo già presente sul sito. Per cambiarlo: **Settings → Secrets and variables → Actions →
Variables → New repository variable**, nome `CONTACT_EMAIL`.

### 3. Token per il Comando Rapido
GitHub → foto profilo → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
- *Repository access*: **Only select repositories** → `ao-gallery`
- *Permissions → Repository permissions → Contents*: **Read and write** (nient'altro)
- *Expiration*: fino a un anno; alla scadenza ne generi uno nuovo e lo sostituisci nel Comando Rapido.

Copia il token (inizia con `github_pat_`): serve al punto successivo. Non metterlo in nessun file del repository.

### 4. Comando Rapido "Pubblica in galleria"
Crealo nell'app **Comandi Rapidi** su iPhone: con iCloud arriva da solo anche su iPad e Mac.

Nelle impostazioni del comando (icona ⓘ):
- **Mostra nel foglio di condivisione**: attivo; tipi accettati: **Immagini** e **File**
- su Mac: **Usa come azione rapida** → **Finder**

Azioni, in ordine:

1. **Ripeti con ogni elemento** in *Input comando rapido*
2. → **Ottieni dettagli dei file**: *Nome* di *Elemento della ripetizione*
3. → **Data corrente**, poi **Formatta data**: formato *Personalizzato* `yyyyMMdd-HHmmss`
4. → **Testo**: `[Nome]__[Data formattata].jpg` (due trattini bassi: rendono unico il file caricato, il sito li ignora)
5. → **Codifica URL** del testo del punto 4
6. → **Codifica in Base64** di *Elemento della ripetizione*, *Interruzioni di riga*: **Nessuna**
7. → **Ottieni contenuti dell'URL**
   - URL: `https://api.github.com/repos/orsinialberto/ao-gallery/contents/inbox/[URL codificato]`
   - Metodo: **PUT**
   - Intestazioni: `Authorization` = `Bearer github_pat_…` (il tuo token) · `Accept` = `application/vnd.github+json`
   - Corpo della richiesta: **JSON** con tre campi di tipo Testo:
     `message` = `Foto da Lightroom` · `content` = *Testo codificato in Base64* · `branch` = `inbox`
8. **Fine ripetizione**
9. **Mostra notifica**: `Foto inviate: online tra 2–3 minuti`

## Uso

### iPhone e iPad (Lightroom)
1. Nel pannello **Info** della foto compila **Titolo** (breve, es. *Oltre la soglia*) e **Didascalia** (descrizione per
   chi non vede la foto, es. *Giardino con un ponte di mattoni visto attraverso porte di legno rosso*).
2. Icona di condivisione → **Esporta come…**: tipo **JPG**, lato lungo circa **2560 px**, metadati inclusi
   (servono Titolo e Didascalia), **senza informazioni sulla posizione**.
3. Nel foglio di condivisione scegli **Pubblica in galleria**. Puoi selezionare più foto insieme.

### Mac (Lightroom e Lightroom Classic)
Su Mac Lightroom non apre il foglio di condivisione di sistema: si esporta in una cartella e poi si usa l'azione rapida.

1. Crea una volta un **preset di esportazione "Galleria"**: JPEG, qualità 85–90, lato lungo **2560 px**, sRGB, metadati
   *Tutto tranne info fotocamera, Camera Raw e posizione* (così include Titolo e Didascalia ma non il GPS), cartella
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
- **Dimensioni**: il sito usa al massimo 1600 px. Inviare circa 2560 px basta e avanza, e tiene leggero il branch `inbox`,
  la cui cronologia conserva i file caricati. Se un giorno vuoi ripulirlo: cancella il branch `inbox` e ricrealo da `main`.
- **Privacy**: il repository è pubblico e i file caricati restano nella cronologia del branch `inbox`, quindi
  esporta senza la posizione GPS. Le immagini pubblicate sul sito sono comunque prive di EXIF.
- **Posto nel collage**: è automatico e si ricalcola a ogni invio. Lo schema (`SCHEMA` in `scripts/build-html.mjs`) è una
  sequenza fissa di posti; le foto li riempiono in ordine di data di scatto, dalla più recente. Le verticali vengono ristrette
  (al massimo 10 colonne da sole, 8 in coppia) per non diventare altissime. Le foto senza data (campo `date`
  in `content/photos.json`, formato `AAAA-MM-GGTHH:MM:SS`) vanno in fondo; per correggere una data modificala lì, poi
  `node scripts/build-html.mjs` e `npm run check`.
- **Titoli e testi alternativi**: si cambiano in `content/photos.json`, oppure ricondividendo la foto con i metadati corretti.
- **Togliere una foto**: eliminala da `content/photos.json`, poi rigenera.
- **Se qualcosa non va**: GitHub → **Actions → Foto da Lightroom** mostra il riepilogo di ogni invio. Il workflow si può anche
  rilanciare a mano (*Run workflow*).
