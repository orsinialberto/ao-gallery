/* Splash d'ingresso: foto impilate al centro → una alla volta in ordine casuale → esplosione ai loro posti
   Solo le foto visibili nella prima schermata volano al loro posto; le altre escono dallo schermo a raggiera e restano ferme sotto.
   Tempi: attesa min. 300 ms + load, esplosione 1 s dopo l'ultima comparsa, durata 1,6–2,4 s. */
(() => {
  const root = document.documentElement;
  if (!root.classList.contains('splash')) return;
  const figs = [...document.querySelectorAll('#s02-griglia .ph')], N = figs.length;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  scrollTo(0, 0);
  const vw = innerWidth, vh = innerHeight;
  // le foto visibili nella prima schermata sono le "protagoniste": volano al loro posto; le altre svaniscono dalla pila
  const rects = figs.map((f) => f.getBoundingClientRect());
  const hero = rects.map((r) => (Math.min(r.bottom, vh) - Math.max(r.top, 0)) >= 0.1 * r.height);
  const H = hero.filter(Boolean).length, K = Math.max(9, H + 3); // K = ultima foto che compare prima dell'esplosione
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
  // ordine di comparsa: le protagoniste per ultime (in cima alla pila), così all'esplosione sono sopra tutte
  const zHero = shuffle(Array.from({ length: H }, (_, i) => K - H + 1 + i));
  const zRest = shuffle([...Array.from({ length: K - H }, (_, i) => i + 1), ...Array.from({ length: N - K }, (_, i) => K + 1 + i)]);
  // le foto della pila che non sono protagoniste escono dallo schermo in direzioni diverse, a raggiera dal centro
  const outCount = K - H, ang = shuffle(Array.from({ length: outCount }, (_, i) => ((i + 0.5) / outCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.5));
  let hi = 0, ri = 0, oi = 0;
  figs.forEach((f, i) => { // le coordinate si misurano prima che le variabili spostino le foto
    const r = rects[i], z = hero[i] ? zHero[hi++] : zRest[ri++], out = !hero[i] && z <= K;
    if (hero[i] || out) { // le altre restano al loro posto (nascoste): così le foto lazy sotto la piega non si scaricano all'avvio
      f.style.setProperty('--tx', `${vw / 2 - (r.left + r.width / 2)}px`);
      f.style.setProperty('--ty', `${vh / 2 - (r.top + r.height / 2)}px`);
    }
    f.style.setProperty('--z', z);
    f.style.setProperty('--dl', Math.floor(Math.random() * 12)); // ritardo casuale 0–0,12 s
    f.style.setProperty('--du', `${(0.8 * Math.random() + 1.6).toFixed(2)}s`); // durata 1,6–2,4 s
    f.classList.toggle('hero', hero[i]);
    f.classList.toggle('out', out);
    if (out) { // distanza sufficiente a uscire del tutto dallo schermo, qualunque sia la direzione
      const d = 0.5 * Math.hypot(vw, vh) + 0.5 * Math.hypot(r.width, r.height) + 40, a = ang[oi++];
      f.style.setProperty('--ox', `${(Math.cos(a) * d).toFixed(1)}px`);
      f.style.setProperty('--oy', `${(Math.sin(a) * d).toFixed(1)}px`);
    }
  });
  let ready = document.readyState === 'complete', min = false, started = false;
  const go = () => {
    if (started || !ready || !min) return;
    started = true; root.classList.add('loaded');
    setTimeout(() => { root.classList.add('finished'); setTimeout(() => root.classList.add('settled'), 2800); }, 1000);
  };
  setTimeout(() => { min = true; go(); }, 300);
  if (!ready) addEventListener('load', () => { ready = true; go(); });
  else go();
  setTimeout(() => { if (!started) { started = true; root.classList.add('loaded', 'finished', 'settled'); } }, 5000);
})();

/* Stampa — script.js · visore "focus" (comportamento della pagina focus di gregorcollienne.com):
   foto grande al centro, colonna di miniature a sinistra; la rotella scorre colonna e foto insieme.
   Scorrimento ammorbidito, miniatura più vicina al centro = foto attiva, onda quadratica sulle miniature vicine,
   ingresso a cascata. Mobile: fila di miniature in basso, swipe orizzontale. Esc o X per chiudere.
   Pulsante sopra la foto, nell'angolo in basso a destra (o tasto F): la foto occupa tutta la finestra del browser, su fondo scuro, senza miniature,
   didascalia né X; lo stesso pulsante (o Esc) per uscire. Clic e tocco sulla foto non aprono né chiudono il tutto schermo.
   Pulsante ⓘ accanto (o tasto I): riquadro con dati di scatto e luogo (data-info); resta aperto cambiando foto, Esc lo chiude.
   Zoom, solo a tutto schermo (fino a 4×): pizzico (touch e trackpad), Ctrl + rotella, doppio tocco, tasti + − 0.
   Foto ingrandita: dito, trascinamento o scorrimento la spostano (non cambiano foto); clic o doppio tocco tornano a 1×.
   Ingrandendo arriva la variante a piena larghezza (data-zoom), se il browser legge l'AVIF. */
(() => {
  const figs = [...document.querySelectorAll('#s02-griglia .ph')];
  if (!figs.length) return;
  const mq = matchMedia('(max-width:768px)'), rm = matchMedia('(prefers-reduced-motion:reduce)');
  const N = figs.length;
  let lb, thumbs, focus, cap, items = [], slides = [], pos = [], mid = [], built = false, measured = '';
  let cur = 0, target = 0, min = 0, max = 0, active = -1, raf = 0, last = 0, fast = false, opener = null, introT = 0;
  let fsBtn, infoBtn, info; // pulsanti del tutto schermo e delle informazioni, riquadro delle informazioni
  let z = 1, px = 0, py = 0; // zoom della foto attiva: scala e spostamento (px) rispetto al centro
  const ZMAX = 4;

  const build = () => {
    built = true;
    lb = document.createElement('div');
    lb.className = 'lb'; lb.tabIndex = -1; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Fotografie');
    lb.innerHTML = '<button class="lb-x" type="button" aria-label="Chiudi"><i></i><i></i></button><div class="lb-focus"></div>'
      + '<button class="lb-btn lb-i" type="button" aria-label="Informazioni sullo scatto" aria-expanded="false" aria-controls="lb-info"><svg viewBox="0 0 17 17" aria-hidden="true">'
      + '<circle cx="8.5" cy="8.5" r="7.2"/><path d="M8.5 7.6v4.6M8.5 4.6v1.5"/></svg></button>'
      + '<button class="lb-btn lb-fs" type="button" aria-label="Tutto schermo" aria-pressed="false"><svg viewBox="0 0 17 17" aria-hidden="true">'
      + '<path class="lb-fs-on" d="M1.5 6V1.5H6M11 1.5h4.5V6M15.5 11v4.5H11M6 15.5H1.5V11"/>'
      + '<path class="lb-fs-off" d="M6 1.5V6H1.5M15.5 6H11V1.5M11 15.5V11h4.5M1.5 11H6v4.5"/></svg></button>'
      + '<div class="lb-info" id="lb-info" role="region" aria-label="Informazioni sullo scatto"></div><p class="lb-cap"></p><div class="lb-thumbs"></div>'; // i pulsanti vengono dopo la foto: il CSS li mostra al passaggio su di lei
    focus = lb.querySelector('.lb-focus'); thumbs = lb.querySelector('.lb-thumbs'); cap = lb.querySelector('.lb-cap');
    figs.forEach((f, n) => {
      const src = f.querySelector('picture'), img = src.querySelector('img');
      const s = document.createElement('div'); s.className = 'lb-slide'; focus.append(s); slides.push(s);
      const t = document.createElement('button'); t.type = 'button'; t.className = 'lb-thumb'; t.setAttribute('aria-label', `Foto ${n + 1} di ${N}, ${f.dataset.title}: ${img.alt}`);
      t.style.aspectRatio = `${img.getAttribute('width')} / ${img.getAttribute('height')}`;
      const m = document.createElement('span'); m.className = 'lb-m';
      const p = src.cloneNode(true);
      p.querySelectorAll('[sizes]').forEach((e) => e.setAttribute('sizes', '104px'));
      const i = p.querySelector('img'); i.removeAttribute('loading'); i.removeAttribute('fetchpriority'); i.draggable = false;
      m.append(p); t.append(m); thumbs.append(t); items.push(t); pos.push(0);
      t.addEventListener('click', () => goTo(n));
    });
    document.body.append(lb);
    lb.querySelector('.lb-x').addEventListener('click', close);
    fsBtn = lb.querySelector('.lb-fs');
    fsBtn.addEventListener('click', () => setFull(!isFull()));
    infoBtn = lb.querySelector('.lb-i'); info = lb.querySelector('.lb-info');
    infoBtn.addEventListener('click', () => setInfo(!isInfo()));
    focus.addEventListener('click', onFocusClick);
    focus.addEventListener('pointerdown', onPointerDown);
    // Safari su Mac: il pizzico del trackpad arriva come "gesture" (non come Ctrl + rotella). Su iPhone e iPad lo gestiscono
    // i tocchi: qui si blocca solo lo zoom della pagina.
    lb.addEventListener('gesturestart', onGesture);
    lb.addEventListener('gesturechange', onGesture);
    lb.addEventListener('gestureend', onGesture);
    lb.addEventListener('wheel', onWheel, { passive: false });
    lb.addEventListener('touchstart', onTouchStart, { passive: true });
    lb.addEventListener('touchmove', onTouchMove, { passive: false });
    lb.addEventListener('touchend', onTouchEnd, { passive: true });
    addEventListener('resize', () => { if (lb.classList.contains('open')) { measure(); if (active >= 0) cur = target = centerOf(active); placeCap(); } }); // anche entrando/uscendo dal tutto schermo: resta la stessa foto
    addEventListener('keydown', onKey);
  };

  const fill = (n) => { // la foto grande si carica solo quando serve (attiva e vicine)
    const k = (n + N) % N, s = slides[k];
    if (s.firstChild) return;
    const pic = figs[k].querySelector('picture').cloneNode(true);
    pic.querySelectorAll('[sizes]').forEach((e) => e.setAttribute('sizes', '100vw')); // anche a tutto schermo
    const img = pic.querySelector('img'); img.removeAttribute('loading'); img.removeAttribute('fetchpriority'); img.draggable = false;
    s.append(pic);
  };
  const setActive = (n) => {
    resetZoom();
    if (active >= 0) { slides[active].classList.remove('on'); items[active].classList.remove('is-active'); }
    active = n; slides[n].classList.add('on'); items[n].classList.add('is-active');
    cap.textContent = `${String(n + 1).padStart(2, '0')} — ${figs[n].dataset.title}`;
    fillInfo(n);
    [n - 1, n, n + 1].forEach(fill);
    placeCap();
  };
  // informazioni della foto n: tre gruppi (attrezzatura, esposizione, luogo) con i soli dati presenti
  const fillInfo = (n) => {
    const d = JSON.parse(figs[n].dataset.info || 'null');
    infoBtn.hidden = !d; info.replaceChildren();
    if (!d) return;
    const img = figs[n].querySelector('img');
    const el = (tag, text) => { const e = document.createElement(tag); e.textContent = text; return e; };
    const group = (tag, nodes) => { if (nodes.length) { const g = document.createElement(tag); g.append(...nodes); info.append(g); } };
    group('div', [d.camera, d.lens, `${img.getAttribute('width')} × ${img.getAttribute('height')}`].filter(Boolean).map((t) => el('p', t)));
    const list = (rows) => group('dl', rows.filter(([, v]) => v).flatMap(([k, v]) => [el('dt', k), el('dd', v)]));
    list([['Focale', d.focal && `${d.focal} mm`], ['Tempo', d.shutter && `${d.shutter} s`], ['Diaframma', d.aperture && `f/${d.aperture}`], ['ISO', d.iso]]);
    // un nome ripetuto si scrive una volta sola: come City se è uguale a Location, altrimenti alla prima voce
    list([['Location', d.location !== d.city && d.location], ['City', d.city],
      ['Province', d.state !== d.city && d.state !== d.location && d.state], ['Country', d.country]]);
  };
  // la foto (contain) è centrata nella sua area: la didascalia sale fino al suo bordo inferiore (mobile, iPad e desktop)
  // e il pulsante del tutto schermo si posa sul suo angolo in basso a destra
  const placeCap = () => {
    if (active < 0) return;
    const img = figs[active].querySelector('img'), fw = focus.clientWidth, fh = focus.clientHeight;
    const ratio = img.getAttribute('height') / img.getAttribute('width'), h = Math.min(fh, fw * ratio), w = h / ratio;
    cap.style.transform = '';
    const fr = focus.getBoundingClientRect(), photoBottom = fr.top + (fh + h) / 2;
    cap.style.transform = `translateY(${Math.min(0, photoBottom - cap.getBoundingClientRect().top)}px)`;
    // pulsante del tutto schermo: sopra la foto, a 12 px dal suo angolo in basso a destra
    lb.style.setProperty('--fs-x', `${fr.left + (fw + w) / 2 - fsBtn.offsetWidth - 12}px`);
    lb.style.setProperty('--fs-y', `${photoBottom - fsBtn.offsetHeight - 12}px`);
  };

  // misure: centro di ogni miniatura lungo l'asse di scorrimento (colonna su desktop, fila su mobile)
  const measure = () => {
    const v = !mq.matches, first = items[0], lastI = items[N - 1];
    thumbs.style.setProperty('--first', (v ? first.offsetHeight : first.offsetWidth) + 'px');
    thumbs.style.setProperty('--last', (v ? lastI.offsetHeight : lastI.offsetWidth) + 'px');
    mid = items.map((e) => (v ? e.offsetTop + e.offsetHeight / 2 : e.offsetLeft + e.offsetWidth / 2));
    const half = (v ? innerHeight : innerWidth) / 2;
    min = mid[0] - half; max = mid[N - 1] - half;
    measured = innerWidth + 'x' + innerHeight;
    target = Math.min(max, Math.max(min, target)); cur = Math.min(max, Math.max(min, cur));
  };
  const centerOf = (n) => mid[n] - (mq.matches ? innerWidth : innerHeight) / 2;
  const goTo = (n) => { target = Math.min(max, Math.max(min, centerOf(Math.min(N - 1, Math.max(0, n))))); fast = true; };

  const frame = (t) => {
    const dt = Math.min(64, t - last || 16.7); last = t;
    // la finestra ha cambiato misura (barra del browser, rotazione) prima dell'evento resize: misure nuove, stessa foto
    if (measured !== innerWidth + 'x' + innerHeight) { measure(); if (active >= 0) cur = target = centerOf(active); }
    const r = rm.matches, k = r ? 1 : (fast || touching) ? 0.12 : 0.03, f = dt / 16.667;
    cur += (target - cur) * (1 - Math.pow(1 - k, f));
    if (Math.abs(target - cur) < 0.05) { cur = target; fast = false; }
    const v = !mq.matches, half = (v ? innerHeight : innerWidth) / 2, range = v ? 220 : 170, amp = v ? 52 : 20; // onda: raggio e spostamento max (px), in scala con le miniature
    const lk = r ? 1 : 1 - Math.pow(1 - 0.08, f);
    thumbs.style.transform = v ? `translate3d(0,${-cur}px,0)` : `translate3d(${-cur}px,0,0)`;
    let best = Infinity, bi = 0;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(mid[i] - cur - half), u = d < range ? (1 - d / range) ** 2 * amp : 0;
      pos[i] += (u - pos[i]) * lk;
      items[i].style.transform = v ? `translateX(${pos[i].toFixed(2)}px)` : `translateY(${(-pos[i]).toFixed(2)}px)`;
      if (d < best) { best = d; bi = i; }
    }
    if (bi !== active) setActive(bi);
    raf = requestAnimationFrame(frame);
  };

  const open = (n, from) => {
    if (!built) build();
    opener = from; clearTimeout(introT);
    lb.classList.remove('in'); lb.classList.add('open'); document.documentElement.style.overflow = 'hidden';
    resetZoom(); pos.fill(0); active = -1; slides.forEach((s) => s.classList.remove('on')); items.forEach((e) => e.classList.remove('is-active'));
    measure(); cur = target = centerOf(n); fast = false;
    items.forEach((e, i) => e.style.setProperty('--sd', Math.abs(i - n)));
    setActive(n);
    last = 0; cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
    requestAnimationFrame(() => requestAnimationFrame(() => lb.classList.add('in'))); // ingresso a cascata
    lb.focus({ preventScroll: true }); // niente anello sulla X all'apertura
  };
  const close = () => {
    setInfo(false); setFull(false);
    lb.classList.remove('open'); document.documentElement.style.overflow = '';
    introT = setTimeout(() => { cancelAnimationFrame(raf); lb.classList.remove('in'); }, 500);
    if (opener) opener.focus({ preventScroll: true });
  };

  // tutto schermo nella finestra del browser: la classe "full" nasconde miniature, didascalia e X, allarga la foto e scurisce
  // lo sfondo. Il visore si ferma sulla foto attiva: un'inerzia residua della rotella non deve portare alla foto successiva.
  const theme = document.querySelector('meta[name="theme-color"]'), themeLight = theme && theme.content;
  const isInfo = () => lb.classList.contains('info');
  const setInfo = (on) => { lb.classList.toggle('info', on); infoBtn.setAttribute('aria-expanded', on); };
  const isFull = () => lb.classList.contains('full');
  const setFull = (on) => {
    if (!lb || isFull() === on) return;
    resetZoom();
    if (active >= 0) { cur = target = centerOf(active); fast = false; }
    lb.classList.toggle('full', on);
    fsBtn.setAttribute('aria-pressed', on); fsBtn.setAttribute('aria-label', on ? 'Esci dal tutto schermo' : 'Tutto schermo');
    if (theme) theme.content = on ? '#141311' : themeLight; // barra di Safari e Chrome mobile dello stesso colore dello sfondo
  };

  // --- zoom ---------------------------------------------------------------------------------------------------------
  // misure della foto (contain) dentro la finestra: lo spostamento non lascia vuoti oltre i bordi della foto ingrandita
  const box = () => {
    const img = figs[active].querySelector('img'), r = focus.getBoundingClientRect();
    const a = img.getAttribute('width') / img.getAttribute('height'), w = Math.min(r.width, r.height * a);
    return { r, w, h: w / a };
  };
  const applyZoom = (anim) => {
    if (active < 0) return;
    const { r, w, h } = box(), mx = Math.max(0, (w * z - r.width) / 2), my = Math.max(0, (h * z - r.height) / 2);
    px = Math.min(mx, Math.max(-mx, px)); py = Math.min(my, Math.max(-my, py));
    const s = slides[active];
    s.classList.toggle('lb-anim', !!anim && !rm.matches);
    s.style.transform = z === 1 ? '' : `translate3d(${px}px,${py}px,0) scale(${z})`;
    lb.classList.toggle('zoomed', z > 1);
    if (z > 1.3) loadHi(active);
  };
  // zoom verso un punto dello schermo (x, y): quel punto della foto resta sotto il dito o il puntatore
  const zoomAt = (z2, x, y, anim) => {
    const { r } = box(), cx = x - (r.left + r.width / 2), cy = y - (r.top + r.height / 2);
    z2 = Math.min(ZMAX, Math.max(1, z2));
    px = cx - (cx - px) * (z2 / z); py = cy - (cy - py) * (z2 / z); z = z2;
    if (z === 1) px = py = 0;
    applyZoom(anim);
  };
  const panBy = (dx, dy) => { px += dx; py += dy; applyZoom(); };
  function resetZoom() {
    if (active >= 0 && slides[active]) { slides[active].style.transform = ''; slides[active].classList.remove('lb-anim'); }
    z = 1; px = py = 0;
    if (lb) lb.classList.remove('zoomed', 'dragging');
  }
  // variante a piena larghezza, sopra la foto normale: si mostra quando è pronta
  const loadHi = (n) => {
    const s = slides[n], url = figs[n].dataset.zoom, img = s.querySelector('picture img');
    if (!url || s.querySelector('.lb-hi') || !img || !/\.avif$/.test(img.currentSrc)) return;
    const hi = new Image(); hi.className = 'lb-hi'; hi.alt = ''; hi.draggable = false; hi.decoding = 'async';
    hi.onload = () => hi.classList.add('ready'); hi.src = url; s.append(hi);
  };
  let quiet = 0; // ultimo evento di zoom: l'inerzia che segue non cambia foto
  function onFocusClick(e) {
    if (Date.now() - lastTouchEnd < 800) return; // tocchi: li gestisce onTouchEnd
    if (dragged) { dragged = false; return; }   // fine di un trascinamento, non un clic
    if (isFull() && z > 1) zoomAt(1, e.clientX, e.clientY, true); // foto ingrandita: torna a 1×; altrimenti il clic non fa nulla
  }
  let dragged = false;
  function onPointerDown(e) {
    if (e.pointerType !== 'mouse' || e.button || !isFull() || z === 1) return;
    let x = e.clientX, y = e.clientY, moved = 0;
    lb.classList.add('dragging');
    const move = (ev) => { moved += Math.abs(ev.clientX - x) + Math.abs(ev.clientY - y); panBy(ev.clientX - x, ev.clientY - y); x = ev.clientX; y = ev.clientY; };
    const up = () => { lb.classList.remove('dragging'); dragged = moved > 4; removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  let g0 = 0;
  function onGesture(e) {
    e.preventDefault();
    if (touching || !isFull()) return;
    if (e.type === 'gesturestart') g0 = z;
    else if (e.type === 'gesturechange' && g0) zoomAt(g0 * e.scale, e.clientX, e.clientY);
    else g0 = 0;
    quiet = Date.now();
  }

  const clamp = (v) => Math.min(max, Math.max(min, v));
  function onWheel(e) {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : 1, full = isFull();
    if (e.ctrlKey) { // pizzico del trackpad (Chrome, Firefox) o Ctrl + rotella: zoom, solo a tutto schermo
      if (full) zoomAt(z * Math.exp(-e.deltaY * k * 0.01), e.clientX, e.clientY);
      quiet = Date.now(); return;
    }
    if (full && z > 1) { panBy(-e.deltaX * k, -e.deltaY * k); quiet = Date.now(); return; } // foto ingrandita: la sposta
    if (Date.now() - quiet < 400) { quiet = Date.now(); return; } // coda d'inerzia dopo lo zoom o dopo un cambio foto
    let d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * k;
    if (full) { // a tutto schermo: un gesto = una foto (l'inerzia che segue non ne fa scorrere altre)
      if (Date.now() - wheelT > 400) acc = 0;
      wheelT = Date.now(); acc += d;
      if (Math.abs(acc) > 50) { goTo(active + Math.sign(acc)); acc = 0; quiet = Date.now(); }
      return;
    }
    target = clamp(target + d); fast = false;
  }
  let acc = 0, wheelT = 0;
  // Tocchi. Un dito: swipe (cambia foto; a tutto schermo una foto per swipe) o, con la foto ingrandita, spostamento. Due dita (a tutto schermo): pizzico.
  // Dopo un pizzico il dito rimasto non fa niente fino al rilascio. Un tocco quasi fermo (< 10 px) è un tocco, non uno swipe:
  // a tutto schermo un doppio tocco ingrandisce o torna a 1×; il tocco singolo non fa nulla (si entra e si esce dal pulsante).
  let tx = 0, ty = 0, sx = 0, sy = 0, px0 = 0, py0 = 0, vel = 0, mom = 0, touching = false, moved = false, t0 = 0, multi = false, pinch = null;
  let lastTouchEnd = 0, lastTap = 0, tapX = 0, tapY = 0;
  const GAIN = 2.2; // scorrimento da touch: la fila si muove più del dito (più veloce)
  const two = (e) => { const [a, b] = e.touches; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; };
  function onTouchStart(e) {
    touching = true; cancelAnimationFrame(mom); vel = 0;
    if (e.touches.length > 1) {
      multi = true;
      if (e.touches.length === 2 && isFull()) { const g = two(e); pinch = { ...g, z: z, px, py }; }
      return;
    }
    multi = false; moved = false; t0 = Date.now();
    tx = sx = px0 = e.touches[0].clientX; ty = sy = py0 = e.touches[0].clientY;
  }
  function onTouchMove(e) {
    e.preventDefault();
    if (pinch && e.touches.length === 2) { // il punto della foto sotto le dita segue le dita
      const g = two(e), { r } = box(), z2 = Math.min(ZMAX, Math.max(1, pinch.z * g.d / pinch.d));
      const ox = pinch.x - (r.left + r.width / 2), oy = pinch.y - (r.top + r.height / 2);
      px = g.x - (r.left + r.width / 2) - (ox - pinch.px) * (z2 / pinch.z);
      py = g.y - (r.top + r.height / 2) - (oy - pinch.py) * (z2 / pinch.z);
      z = z2; if (z === 1) px = py = 0;
      applyZoom(); return;
    }
    if (multi) return;
    const x = e.touches[0].clientX, y = e.touches[0].clientY;
    if (Math.hypot(x - sx, y - sy) > 10) moved = true;
    if (isFull() && z > 1) { panBy(x - tx, y - ty); tx = x; ty = y; return; }
    tx = x; ty = y;
    if (!moved || isFull()) return; // ancora un tocco; a tutto schermo lo swipe si valuta al rilascio (una foto)
    const d = mq.matches ? x - px0 : y - py0;
    target = clamp(target - d * GAIN); vel = -d * GAIN; fast = false; px0 = x; py0 = y;
  }
  function onTouchEnd(e) {
    if (e.touches.length) { if (e.touches.length < 2) pinch = null; return; } // altre dita ancora giù
    touching = false; lastTouchEnd = Date.now();
    if (pinch || multi) { pinch = null; multi = false; return; }
    if (!moved && Date.now() - t0 < 400) { if (focus.contains(e.target)) tap(sx, sy); return; }
    if (isFull() && z > 1) return; // fine di uno spostamento: niente inerzia
    if (isFull()) { // swipe a tutto schermo: una foto avanti (verso sinistra o verso l'alto) o indietro
      const dx = tx - sx, dy = ty - sy, d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
      if (Math.abs(d) > 50) goTo(active + (d < 0 ? 1 : -1));
      return;
    }
    if (Math.abs(vel) < 1) return;
    touching = true;
    const step = () => { if (Math.abs(vel) < 0.5) { touching = false; return; } target = clamp(target + vel); vel *= 0.96; mom = requestAnimationFrame(step); };
    mom = requestAnimationFrame(step);
  }
  function tap(x, y) {
    if (!isFull()) return;
    const now = Date.now();
    if (now - lastTap < 300 && Math.hypot(x - tapX, y - tapY) < 40) { // doppio tocco
      lastTap = 0;
      zoomAt(z > 1 ? 1 : 2.5, x, y, true); return;
    }
    lastTap = now; tapX = x; tapY = y;
  }
  function onKey(e) {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') { if (isInfo() && !infoBtn.hidden) setInfo(false); else if (z > 1) zoomAt(1, 0, 0, true); else if (isFull()) setFull(false); else close(); }
    else if (e.key === 'f' || e.key === 'F') setFull(!isFull());
    else if ((e.key === 'i' || e.key === 'I') && !e.metaKey && !e.ctrlKey && !e.altKey) { if (!infoBtn.hidden) setInfo(!isInfo()); }
    else if (isFull() && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
      e.preventDefault();
      const { r } = box(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      zoomAt(e.key === '0' ? 1 : e.key === '-' ? z / 1.5 : z * 1.5, cx, cy, true);
    }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); goTo(active + 1); }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); goTo(active - 1); }
    else if (e.key === 'Tab') { // il focus resta dentro la finestra
      const f = [...lb.querySelectorAll('button')].filter((b) => !b.hidden && getComputedStyle(b).visibility !== 'hidden'), a = document.activeElement; // a tutto schermo X e miniature sono nascoste
      if (e.shiftKey && a === f[0]) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && a === f.at(-1)) { e.preventDefault(); f[0].focus(); }
    }
  }

  figs.forEach((f, n) => f.querySelector('a').addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // nuova scheda: comportamento normale
    e.preventDefault(); open(n, e.currentTarget);
  }));
})();

/* Torna in alto: la freccia compare oltre poco più di metà della prima schermata. */
(() => {
  const button = document.getElementById('to-top');
  if (!button) return;
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const sync = () => button.classList.toggle('show', scrollY > innerHeight * 0.6);
  button.hidden = false;
  addEventListener('scroll', sync, { passive: true });
  addEventListener('resize', sync);
  button.addEventListener('click', (e) => {
    scrollTo({ top: 0, behavior: calm.matches ? 'instant' : 'smooth' });
    // da tastiera il focus torna in cima, invece di perdersi quando la freccia sparisce
    if (e.detail === 0) document.querySelector('.site-name').focus({ preventScroll: true });
  });
  sync();
})();

/* Reveal allo scroll: le foto sotto lo schermo compaiono, una sola volta, quando ci si arriva e l'immagine è pronta. */
(() => {
  const figs = [...document.querySelectorAll('#s02-griglia .ph')];
  if (!figs.length || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const arm = () => {
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      const f = e.target, img = f.querySelector('img');
      io.unobserve(f);
      img.loading = 'eager';
      // se l'immagine fallisce o resta appesa (oltre 2,5 s), il riquadro si mostra comunque
      Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 2500))])
        .then(() => f.classList.replace('reveal-wait', 'reveal-in'));
    }), { rootMargin: '0px 0px -12% 0px' });
    figs.filter((f) => f.getBoundingClientRect().top >= innerHeight).forEach((f) => { f.classList.add('reveal-wait'); io.observe(f); });
  };
  // con lo splash si aspetta la fine: prima, nascondere le foto cancellerebbe quelle che volano fuori schermo
  const root = document.documentElement, busy = () => root.classList.contains('splash') && !root.classList.contains('settled');
  if (!busy()) return arm();
  const mo = new MutationObserver(() => { if (!busy()) { mo.disconnect(); arm(); } });
  mo.observe(root, { attributes: true, attributeFilter: ['class'] });
})();

/* Menu "Galleria" (<details> nell'header): si chiude con un clic fuori, con Esc (il focus torna sulla voce) o quando
   il focus da tastiera esce dal menu */
(() => {
  const gal = document.querySelector('.gal');
  if (!gal) return;
  document.addEventListener('click', (e) => { if (gal.open && !gal.contains(e.target)) gal.open = false; });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && gal.open) { gal.open = false; gal.querySelector('summary').focus(); }
  });
  gal.addEventListener('focusout', (e) => { if (gal.open && e.relatedTarget && !gal.contains(e.relatedTarget)) gal.open = false; });
})();
