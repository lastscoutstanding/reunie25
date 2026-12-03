// Speurtocht: shared by the Kampvuur (naming faces) and Beheer (dossiers and circles).
//   Speur.kijker(doos, opties): a group photo you can zoom (two fingers, Ctrl + scroll wheel,
//     double click) and move, with a layer on top in image pixels for the circles.
//   Speur.zoek(tekst, kandidaten): candidates whose name fits what is typed, best first.
//   Speur.lijktOp(a, b): two names that are probably the same person (for duplicates).
//   Speur.verklein(bestand, max): the photo as JPEG, at most max px and under 1 MB.
//   Speur.miniaturen(d) / Speur.miniatuur(d, urls): the thumbnail of a dossier.
const Speur = (() => {
  // ---- thumbnails -----------------------------------------------------------

  // A replaced image (sharper, or someone made unrecognisable) lives at speurtocht/<dossier>-…
  // with its own -klein.jpg; versions from before 3 December 2026 have none, so then the
  // replaced image itself. Otherwise the original thumbnail (also for the photo's own -groot).
  const vervangen = d => !!d.beeld && d.beeld.startsWith(`speurtocht/${d.id}-`);
  const miniaturen = d => vervangen(d) ? [d.beeld + '-klein.jpg', d.beeld + '.jpg'] : [d.pad + '-klein.jpg'];
  const miniatuur = (d, urls) => miniaturen(d).map(p => urls[p]).find(Boolean) || '';

  // ---- names --------------------------------------------------------------

  // Spelling-tolerant form of a name: no accents, case or punctuation, and common
  // Dutch spelling variants made equal (Janssen = Jansen, Rijken = Ryken, Carla = Karla, Ralph = Ralf).
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[“”"'’`.,()\-]/g, ' ').replace(/ij/g, 'y').replace(/ph/g, 'f').replace(/c(?=[kaou])/g, 'k')
    .replace(/ck/g, 'k').replace(/dt\b/g, 't').replace(/([a-z])\1+/g, '$1').replace(/\s+/g, ' ').trim();
  const woorden = p => norm([p.voornaam, p.bijnaam, p.achternaam].filter(Boolean).join(' ')).split(' ').filter(Boolean);

  // Every typed word must be the start of a word in the name (in that spelling-tolerant
  // form). Starts of the first name and exact words score higher.
  function zoek(tekst, kandidaten, max = 8) {
    const q = norm(tekst).split(' ').filter(Boolean);
    if (!q.length) return [];
    return kandidaten.map(k => {
      const w = woorden(k);
      let score = 0;
      for (const t of q) {
        const i = w.findIndex(x => x.startsWith(t));
        if (i < 0) return null;
        score += (w[i] === t ? 3 : 1) + (i === 0 ? 1 : 0);
      }
      return { k, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, max).map(x => x.k);
  }

  // Edit distance, for "Willemsen" against "Willemse".
  function afstand(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // Same first name (spelling-tolerant) and the same or nearly the same last name. Without a
  // last name on one side only when streng is off (two persons in the Speurtocht).
  function lijktOp(a, b, { streng = false } = {}) {
    if (norm(a.voornaam) !== norm(b.voornaam) || !norm(a.voornaam)) return false;
    const x = norm(a.achternaam), y = norm(b.achternaam);
    if (!x || !y) return !streng && !(x && y);
    return x === y || afstand(x, y) <= 1;
  }

  // ---- photo ----------------------------------------------------------------

  // Resize in the browser (also drops location and other hidden data): JPEG under 1 MB.
  async function verklein(bestand, max) {
    const url = URL.createObjectURL(bestand);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      let f = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), blob, w, h;
      for (;;) {
        w = Math.round(img.naturalWidth * f); h = Math.round(img.naturalHeight * f);
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        let q = 0.85;
        do { blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', q)); q -= 0.08; } while (blob && blob.size > 980e3 && q > 0.5);
        if (!blob) throw new Error('Deze foto kon niet worden ingelezen.');
        if (blob.size <= 980e3 || w < 800) return { blob, w, h };
        f *= 0.85;                    // still too big: a bit smaller
      }
    } finally { URL.revokeObjectURL(url); }
  }

  // A photo of w × h pixels in doos, as an SVG whose viewBox is the visible part. Zoom with
  // two fingers, Ctrl/Cmd + scroll wheel (also a trackpad pinch) or a double click; move by
  // dragging when zoomed in. One finger on the full photo scrolls the page as usual.
  // onTik(punt, target, event): a click or tap that did not move. Elements with data-sleep are
  // left to the page (dragging circles in the editor).
  // pad: the file (e.g. '<pad>.jpg'); if the photo does not load (an expired or missing link),
  // the viewer asks for a fresh link, at most twice, and calls onSrc(url) so a page can follow.
  function kijker(doos, { src, w, h, pad = null, onTik = () => {}, onZoom = () => {}, onSrc = () => {}, maxZoom = 8 }) {
    doos.innerHTML = `<svg class="speur-foto" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" style="aspect-ratio:${w}/${h}">
      <image href="${src}" width="${w}" height="${h}" preserveAspectRatio="none"/><g class="laag"></g></svg>`;
    const svg = doos.firstElementChild, laag = svg.querySelector('.laag');
    if (pad) {
      const beeld = svg.querySelector('image');
      let pogingen = 0;
      const herstel = async () => {
        if (pogingen++ >= 2) return;
        const url = (await Data.fotoUrls([pad], { vers: true }).catch(() => ({})))[pad];
        if (url) { beeld.setAttribute('href', url); onSrc(url); }
      };
      beeld.addEventListener('error', herstel);
      if (!src) herstel();
    }
    let vb = [0, 0, w, h];
    const ingezoomd = () => vb[2] < w - 0.5;
    function zet() {
      svg.setAttribute('viewBox', vb.join(' '));
      svg.style.touchAction = ingezoomd() ? 'none' : 'pan-y';
      svg.classList.toggle('in', ingezoomd());
      onZoom();
    }
    function klem() {
      vb[2] = Math.min(w, Math.max(w / maxZoom, vb[2])); vb[3] = vb[2] * h / w;
      vb[0] = Math.min(w - vb[2], Math.max(0, vb[0])); vb[1] = Math.min(h - vb[3], Math.max(0, vb[1]));
    }
    function zoom(f, cx = vb[0] + vb[2] / 2, cy = vb[1] + vb[3] / 2) {
      const nw = Math.min(w, Math.max(w / maxZoom, vb[2] * f)), k = nw / vb[2];
      vb = [cx - (cx - vb[0]) * k, cy - (cy - vb[1]) * k, nw, nw * h / w];
      klem(); zet();
    }
    const punt = e => {
      const p = svg.createSVGPoint();
      p.x = e.clientX; p.y = e.clientY;
      return p.matrixTransform(svg.getScreenCTM().inverse());
    };
    const perPixel = () => vb[2] / (svg.clientWidth || w);    // image pixels per screen pixel

    // Pointers: one = drag (when zoomed in) or tap, two = pinch.
    const wijzers = new Map();
    let begin = null, bewogen = false;
    svg.addEventListener('pointerdown', e => {
      if (e.button > 0 || e.target.closest('[data-sleep]')) return;
      wijzers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (wijzers.size === 1) bewogen = false;
      begin = { vb: [...vb], punten: new Map([...wijzers].map(([k, v]) => [k, { ...v }])) };
      if (ingezoomd() || wijzers.size > 1) try { svg.setPointerCapture(e.pointerId); } catch {}
    });
    svg.addEventListener('pointermove', e => {
      if (!wijzers.has(e.pointerId)) return;
      wijzers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = svg.getBoundingClientRect(), s = begin.vb[2] / r.width;
      const nu = [...wijzers.values()], toen = [...begin.punten.values()];
      if (nu.length >= 2 && toen.length >= 2) {
        const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
        const k = d(toen[0], toen[1]) / d(nu[0], nu[1]), m0 = mid(toen[0], toen[1]), m1 = mid(nu[0], nu[1]);
        const cx = begin.vb[0] + (m0.x - r.left) * s, cy = begin.vb[1] + (m0.y - r.top) * s;
        const nw = Math.min(w, Math.max(w / maxZoom, begin.vb[2] * k)), ns = nw / r.width;
        vb = [cx - (m1.x - r.left) * ns, cy - (m1.y - r.top) * ns, nw, nw * h / w];
        bewogen = true;
        klem(); zet();
      } else if (nu.length === 1 && toen.length === 1) {
        const dx = nu[0].x - toen[0].x, dy = nu[0].y - toen[0].y;
        if (Math.hypot(dx, dy) > 6) bewogen = true;
        if (bewogen && ingezoomd()) { vb = [begin.vb[0] - dx * s, begin.vb[1] - dy * s, begin.vb[2], begin.vb[3]]; klem(); zet(); }
      }
    });
    const los = e => {
      if (!wijzers.has(e.pointerId)) return;
      const enkel = wijzers.size === 1;
      wijzers.delete(e.pointerId);
      if (e.type === 'pointerup' && enkel && !bewogen) onTik(punt(e), e.target, e);
      begin = { vb: [...vb], punten: new Map([...wijzers].map(([k, v]) => [k, { ...v }])) };
    };
    svg.addEventListener('pointerup', los);
    svg.addEventListener('pointercancel', los);
    svg.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;          // plain scrolling scrolls the page
      e.preventDefault();
      const p = punt(e);
      zoom(Math.exp(e.deltaY * 0.01), p.x, p.y);
    }, { passive: false });
    svg.addEventListener('dblclick', e => {
      if (e.target.closest('[data-sleep]')) return;
      const p = punt(e);
      if (vb[2] < w / 2) heel(); else zoom(0.35, p.x, p.y);
    });

    function heel() { vb = [0, 0, w, h]; zet(); }
    // Show the area around a circle (x, y, r in image pixels), about six circles wide.
    function zoomNaar(x, y, r) { const nw = Math.min(w, Math.max(r * 7, w / maxZoom)); vb = [x - nw / 2, y - nw * h / w / 2, nw, nw * h / w]; klem(); zet(); }
    zet();
    return { svg, laag, punt, zoom, heel, zoomNaar, perPixel, ingezoomd, w, h };
  }

  // Circle of a dossier in image pixels.
  const px = (c, d) => ({ x: c.x * d.breedte, y: c.y * d.hoogte, r: c.r * d.breedte });
  // Radius of a number badge in image pixels: 11 screen pixels, smaller when the faces are
  // small on screen (a phone, zoomed out), so the badges do not cover each other.
  const badge = (r, perPixel) => Math.max(6, Math.min(11, r / perPixel * 0.55)) * perPixel;

  return { norm, zoek, lijktOp, verklein, kijker, px, badge, miniaturen, miniatuur };
})();
