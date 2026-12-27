# Informazioni di scatto nel visore

Approvato il 2026-12-27.

## Scopo
Mostrare, a richiesta, come e dove è stata scattata ogni foto, senza competere con la foto.

## Obiettivi e limiti
- Pulsante ⓘ a sinistra del tutto schermo, stesso stile; anche a tutto schermo e su telefono.
- Riquadro scuro sopra la foto, chiuso all'inizio. ⓘ o tasto `I` aprono e chiudono, `Esc` chiude. Cambiando foto resta aperto e si aggiorna.
- Fotocamera, obiettivo, dimensioni; focale, tempo, diaframma, ISO; luogo, città, provincia/stato, paese.
- I campi vuoti non compaiono; un nome di luogo ripetuto si scrive una volta sola.
- Il luogo ha le etichette Location, City, Province, Country (richiesta del 2026-12-27).
- Mai coordinate GPS, né peso e formato del RAW (al sito arriva solo il JPEG).
- Le foto pubblicate restano senza EXIF e non si ricaricano. Nessuna dipendenza nuova.

## Approcci
- **Dati come testo in `content/photos.json` (scelto):** correggibili a mano, letti una volta sola dai file esportati.
- **EXIF nelle immagini pubblicate (scartato):** richiede di ricaricare tutto e di leggere i metadati nel browser.
- **Elenco dei luoghi scritto a mano (scartato):** i file esportati contengono già tutto.

## Progetto
- `scripts/images-lib.mjs`: `readInfo` legge EXIF e XMP e restituisce `info`.
- `scripts/add-info.mjs`: aggiorna `info` in `content/photos.json` da una cartella di JPG, senza toccare R2.
- `scripts/add-photos.mjs`: salva `info` per le foto inviate da Lightroom; un campo assente nel file non cancella quello già salvato.
- `scripts/build-html.mjs`: `data-info` su ogni foto; `site/script.js` e `site/style.css`: pulsante e riquadro.
- Guida e README: esportare con tutti i metadati, togliendo solo il GPS dalle foto.

## Correzioni ai luoghi
Ho Chi Min City → Ho Chi Minh City (DSC01879) · Hue → Huế (DSC01418) · 500 hundred steps → 500 steps (DSC01186, DSC01176) · Lago delle Malghette (DSC00374) · luogo «Casa» tolto (DSC00204).
