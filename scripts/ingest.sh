#!/usr/bin/env bash
# Usato da .github/workflows/ingest.yml (gira su GitHub, non in locale).
# Prende le foto caricate dal Comando Rapido "Pubblica in galleria" (Worker in worker/ -> bucket privato R2, cartella inbox/),
# le pubblica su R2 (scripts/add-photos.mjs), fa il commit su main, avvia il deploy e svuota inbox/.
set -euo pipefail

work="${RUNNER_TEMP:-/tmp}/inbox"; rm -rf "$work"; mkdir -p "$work/in"

npm ci --no-audit --no-fund --loglevel=error
node scripts/r2.mjs pull-inbox "$work/in" > "$work/keys"
if [ ! -s "$work/keys" ]; then echo "Nessuna foto in arrivo."; exit 0; fi

jpgs=("$work"/in/*)
status=0
node scripts/add-photos.mjs --done "$work/done" "${jpgs[@]}" 2>&1 | tee "$work/log" || status=${PIPESTATUS[0]}
# 2 = alcune foto scartate (es. senza titolo); ogni altro errore ferma tutto e lascia le foto in arrivo dove sono
if [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then exit "$status"; fi

# l'indirizzo email del sito: variabile del repository CONTACT_EMAIL, altrimenti quello già pubblicato
export CONTACT_EMAIL="${CONTACT_EMAIL:-$(grep -o 'mailto:[^"]*' site/index.html | head -1 | cut -c8-)}"
node scripts/build-html.mjs
npm run check

git add site content images/manifest.json
if ! git diff --cached --quiet; then
  ids=$(paste -sd, - < "$work/done" | sed 's/,/, /g')
  git commit -q -m "feat: foto da Lightroom ($ids)"
  for i in 1 2 3 4 5; do
    git push -q origin HEAD:main && break
    [ "$i" -eq 5 ] && { echo "::error::Push su main non riuscito"; exit 1; }
    sleep $((i * 3)); git pull -q --rebase origin main
  done
  gh api -X POST "repos/$GITHUB_REPOSITORY/actions/workflows/deploy.yml/dispatches" -f ref=main
fi

# svuota inbox/ (anche le foto scartate: si correggono in Lightroom e si ricondividono).
# Si cancellano solo le foto elaborate qui: quelle arrivate nel frattempo restano per il prossimo giro.
node scripts/r2.mjs delete-inbox "$work/keys"

{
  echo "## Foto da Lightroom"; echo
  [ -f "$work/log" ] && sed 's/^/    /' "$work/log"
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

if [ "$status" -ne 0 ]; then
  echo "::error::Alcune foto non sono state pubblicate (vedi sopra): correggile in Lightroom e condividile di nuovo."
  exit 1
fi
