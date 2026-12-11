#!/usr/bin/env bash
# Usato da .github/workflows/ingest.yml (gira su GitHub, non in locale).
# Prende le foto caricate dal Comando Rapido "Pubblica in galleria" nella cartella inbox/ del branch "inbox",
# le aggiunge al sito (scripts/add-photos.mjs), fa il commit su main, avvia il deploy e svuota la cartella di arrivo.
set -euo pipefail

git fetch -q origin inbox
work="${RUNNER_TEMP:-/tmp}/inbox"; rm -rf "$work"; mkdir -p "$work/in"

paths=(); jpgs=(); bad=()
while IFS= read -r -d '' p; do
  paths+=("$p")
  if [[ "$p" =~ \.[jJ][pP][eE]?[gG]$ ]]; then
    dest="$work/in/$(basename "$p")"
    git show "origin/inbox:$p" > "$dest"
    jpgs+=("$dest")
  else
    bad+=("$(basename "$p"): formato non supportato, condividi come JPG")
  fi
done < <(git ls-tree -r -z --name-only origin/inbox -- inbox/)

if [ ${#paths[@]} -eq 0 ]; then echo "Nessuna foto in arrivo."; exit 0; fi

status=0
if [ ${#jpgs[@]} -gt 0 ]; then
  npm i --no-save --no-audit --no-fund --loglevel=error sharp
  node scripts/add-photos.mjs --done "$work/done" "${jpgs[@]}" 2>&1 | tee "$work/log" || status=${PIPESTATUS[0]}
  # 2 = alcune foto scartate (es. senza titolo); ogni altro errore ferma tutto e lascia le foto in arrivo dove sono
  if [ "$status" -ne 0 ] && [ "$status" -ne 2 ]; then exit "$status"; fi
fi
[ ${#bad[@]} -gt 0 ] && status=2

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

# svuota inbox/ (anche le foto scartate: si correggono in Lightroom e si ricondividono)
git worktree add -q --detach "$work/branch" origin/inbox
git -C "$work/branch" rm -q -- "${paths[@]}"
git -C "$work/branch" commit -q -m "chore: foto in arrivo elaborate"
for i in 1 2 3 4 5; do
  git -C "$work/branch" push -q origin HEAD:inbox && break
  [ "$i" -eq 5 ] && { echo "::warning::Non sono riuscito a svuotare inbox/: le foto verranno rielaborate al prossimo invio"; break; }
  sleep $((i * 3)); git -C "$work/branch" fetch -q origin inbox; git -C "$work/branch" rebase -q FETCH_HEAD
done

{
  echo "## Foto da Lightroom"; echo
  [ -f "$work/log" ] && sed 's/^/    /' "$work/log"
  for b in "${bad[@]}"; do echo "    - $b"; done
} >> "${GITHUB_STEP_SUMMARY:-/dev/null}"

if [ "$status" -ne 0 ]; then
  echo "::error::Alcune foto non sono state pubblicate (vedi sopra): correggile in Lightroom e condividile di nuovo."
  exit 1
fi
