// Worker "ao-gallery-upload": riceve le foto dal Comando Rapido "Pubblica in galleria",
// le salva nel bucket privato R2 (inbox/) e avvia il workflow "Foto da Lightroom" su GitHub.
//
// Richiesta: POST /upload?name=DSC01445.jpg
//   Authorization: Bearer <UPLOAD_TOKEN>
//   corpo: il file JPEG, così com'è (non Base64)
// Risposte (testo semplice, in italiano: il Comando Rapido le mostra):
//   200 foto ricevuta · 400 file non valido · 401 token errato · 413 file troppo grande · 502 foto salvata ma workflow non avviato
//
// Segreti (npx wrangler secret put …): UPLOAD_TOKEN, GITHUB_TOKEN (fine-grained, solo ao-gallery, Actions: read and write).

const MAX_BYTES = 60 * 1024 * 1024; // un JPEG a piena risoluzione della a6400 pesa 10–25 MB

const text = (status, body) => new Response(body + '\n', { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

// confronto a tempo costante, per non rivelare il token un carattere alla volta
function sameSecret(given, expected) {
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(expected);
  return expected.length > 0 && a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

// nome della foto: nome del file senza estensione, solo lettere, numeri, - e _ (come toId in scripts/add-photos.mjs)
const cleanName = (name) => name.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/upload') return text(404, 'Indirizzo non valido');
    if (request.method !== 'POST') return text(405, 'Usa POST');
    if (!sameSecret(request.headers.get('Authorization') || '', `Bearer ${env.UPLOAD_TOKEN || ''}`)) return text(401, 'Token non valido');

    const name = cleanName(url.searchParams.get('name') || '');
    if (!name) return text(400, 'Manca il nome della foto (?name=DSC01234.jpg)');
    const size = Number(request.headers.get('Content-Length') || 0);
    if (size > MAX_BYTES) return text(413, 'File troppo grande');

    const body = await request.arrayBuffer();
    if (body.byteLength > MAX_BYTES) return text(413, 'File troppo grande');
    const head = new Uint8Array(body, 0, Math.min(3, body.byteLength));
    if (head.length < 3 || head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) return text(400, `${name}: non è un JPG. Esporta come JPG.`);

    // il suffisso con data e ora rende unico il file: due invii della stessa foto non si sovrascrivono
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
    await env.ORIGINALS.put(`inbox/${name}__${stamp}.jpg`, body, { httpMetadata: { contentType: 'image/jpeg' } });

    const gh = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/ingest.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'ao-gallery-upload',
      },
      body: JSON.stringify({ ref: 'main' }),
    });
    if (!gh.ok) {
      console.error('GitHub', gh.status, await gh.text());
      return text(502, `${name} ricevuta, ma la pubblicazione non è partita (GitHub ${gh.status}). Riprova più tardi.`);
    }
    return text(200, `${name} ricevuta: online tra 2–3 minuti`);
  },
};
