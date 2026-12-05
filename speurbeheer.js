// Beheer > Speurtocht: dossiers (group photos), the circles on them, and (further down) the
// persons found and what the comité decides. Load after reunie.js, data.js and speurtocht.js;
// beheer.html calls SpeurBeheer.laad() at the start (for the count on the tab) and when the tab opens.
const SpeurBeheer = (() => {
  const E = Reunie.esc;
  let data = null, urls = {}, gekozen = null, bezig = false;
  let comite = false, hoofd = false, inschrijvingen = [];

  const datum = t => t ? new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const dossierNaam = d => d.titel || 'Dossier zonder titel';
  const wat = d => [d.speltak, d.jaar].filter(Boolean).join(' · ');

  async function laad() {
    if (bezig) return;
    bezig = true;
    try {
      comite = await Data.beheerder();
      hoofd = comite && (await Data.rol().catch(() => null)) === 'hoofdbeheerder';
      [data, inschrijvingen] = await Promise.all([Data.speurBeheer(), comite ? Data.inschrijvingen().catch(() => []) : []]);
      const paden = [...data.dossiers.flatMap(d => [...Speur.miniaturen(d), (d.beeld || d.pad) + '.jpg']),
                     ...(data.fotovoorstellen || []).map(f => f.pad + '-klein.jpg')];   // Data keeps links for 50 minutes
      if (paden.length) urls = { ...urls, ...await Data.fotoUrls(paden) };
      maakMiniaturen();
      if (gekozen && !data.dossiers.some(d => d.id === gekozen)) gekozen = null;
      toonDossiers();
      if (gekozen && !editor) openEditor(gekozen);
      toonBeslissen();
      toonPersonen();
    } catch (e) { $('sp-dossiers').innerHTML = `<p class="err">${E(e.message)}</p>`; }
    bezig = false;
  }

  // Images replaced before 3 December 2026 have no thumbnail of their own (and the copy at
  // Herinneringen needs one): make it here from the big image, once, quietly in the background.
  const geprobeerd = new Set();
  async function maakMiniaturen() {
    for (const d of data.dossiers) {
      const [klein, groot] = Speur.miniaturen(d);
      if (!groot || urls[klein] || !urls[groot] || geprobeerd.has(klein)) continue;
      geprobeerd.add(klein);
      try {
        const blob = await (await fetch(urls[groot])).blob();
        const k = await Speur.verklein(blob, 600);
        await Data.speurMiniatuur(d.beeld, k.blob);
        urls = { ...urls, ...await Data.fotoUrls([klein]) };
        toonDossiers();
      } catch {}
    }
  }

  // ---- dossiers ----------------------------------------------------------------

  function toonDossiers() {
    const benoemd = d => d.cirkels.filter(c => c.wie && !c.gemeld).length;
    $('sp-dossiers').innerHTML = data.dossiers.map(d => `<button type="button" class="sp-dossier${d.id === gekozen ? ' on' : ''}" data-dossier="${E(d.id)}">
        <img src="${E(Speur.miniatuur(d, urls))}" alt="" loading="lazy">
        <span class="t">${E(dossierNaam(d))}</span>
        <span class="muted">${E(wat(d)) || '&nbsp;'}</span>
        <span>${d.status === 'zichtbaar' ? '<span class="pill ok">zichtbaar</span>' : '<span class="pill wacht">concept</span>'}
          <small class="muted">${benoemd(d)} van ${d.cirkels.length} herkend</small></span>
      </button>`).join('')
      + `<label class="sp-dossier nieuw"><input type="file" accept="image/*" id="sp-bestand" hidden><span>+ Nieuw dossier</span><small class="muted">groepsfoto uploaden</small></label>`;
  }

  $('sp-dossiers').addEventListener('click', e => {
    const b = e.target.closest('button[data-dossier]');
    if (!b) return;
    if (gekozen === b.dataset.dossier && editor) return sluitEditor();
    openEditor(b.dataset.dossier);
  });
  $('sp-dossiers').addEventListener('change', async e => {
    if (e.target.id !== 'sp-bestand' || !e.target.files[0]) return;
    nieuwDossier(e.target.files[0]);
    e.target.value = '';
  });

  const speltakOpties = gekozen => '<option value="">Geen speltak</option>'
    + Reunie.takken().map(t => `<option${t.naam === gekozen ? ' selected' : ''}>${E(t.naam)}</option>`).join('');
  const gegevensVelden = (d = {}) => `<div class="sp-velden">
      <label>Titel<input name="titel" maxlength="80" value="${E(d.titel || '')}" placeholder="bijv. Zomerkamp" autocomplete="off"></label>
      <label>Speltak<select name="speltak">${speltakOpties(d.speltak)}</select></label>
      <label>Jaar<input name="jaar" type="number" min="1930" max="2030" inputmode="numeric" value="${E(d.jaar || '')}" placeholder="bijv. 2008"></label>
    </div>`;
  const leesVelden = f => ({ titel: f.titel.value.trim(), speltak: f.speltak.value || null, jaar: +f.jaar.value || null });

  // Upload: the big photo (max 3000 px, for zooming in on faces) and a thumbnail, as concept.
  async function nieuwDossier(bestand) {
    sluitEditor();
    const el = $('sp-editor');
    el.hidden = false;
    el.innerHTML = `<h3 style="margin:0 0 8px">Nieuw dossier</h3><p class="muted" id="sp-n-status">Foto inlezen…</p>`;
    let groot, klein;
    try { [groot, klein] = await Promise.all([Speur.verklein(bestand, 3000), Speur.verklein(bestand, 600)]); }
    catch (err) { $('sp-n-status').textContent = err.message; return; }
    const voorbeeld = URL.createObjectURL(klein.blob);
    el.innerHTML = `<h3 style="margin:0 0 8px">Nieuw dossier</h3>
      <form id="sp-n-form" class="sp-nieuw">
        <img src="${voorbeeld}" alt="">
        <div>${gegevensVelden()}
          <p class="muted" style="font-size:14px;margin:8px 0 0">${groot.w} × ${groot.h} pixels, ${Math.round(groot.blob.size / 1000)} kB. Het dossier begint als concept: alleen het comité ziet het, tot je het zichtbaar maakt.</p>
          <p class="err" id="sp-n-fout" hidden></p>
          <div class="acties" style="justify-content:flex-start"><button class="btn" type="submit">Uploaden en cirkels zetten</button><button class="btn ghost" type="button" id="sp-n-terug">Annuleren</button></div>
        </div>
      </form>`;
    $('sp-n-terug').onclick = () => { URL.revokeObjectURL(voorbeeld); el.hidden = true; el.innerHTML = ''; };
    $('sp-n-form').onsubmit = async e => {
      e.preventDefault();
      const knop = e.submitter;
      knop.disabled = true; knop.textContent = 'Bezig met uploaden…'; $('sp-n-fout').hidden = true;
      try {
        const id = await Data.speurNieuwDossier({ ...leesVelden(e.target), groot: groot.blob, klein: klein.blob, breedte: groot.w, hoogte: groot.h });
        URL.revokeObjectURL(voorbeeld);
        gekozen = id;
        el.hidden = true; el.innerHTML = '';
        await laad();
        openEditor(id);
      } catch (err) {
        $('sp-n-fout').textContent = err.message; $('sp-n-fout').hidden = false;
        knop.disabled = false; knop.textContent = 'Uploaden en cirkels zetten';
      }
    };
  }

  // ---- editor: circles on a dossier --------------------------------------------
  // Tap on the photo = new circle; drag a circle to move it, its edge handle to resize it.
  // Every change is saved by itself (after a short pause).

  let editor = null;        // { d, k (kijker), cirkels: [{ id?, x, y, r, wie }] in pixels, sel }
  let bewaarTimer = null;

  function sluitEditor() {
    if (bewaarTimer) bewaarNu();
    editor = null; gekozen = null;
    $('sp-editor').hidden = true; $('sp-editor').innerHTML = '';
    if (data) toonDossiers();
  }

  function openEditor(id) {
    if (bewaarTimer) bewaarNu();
    const d = data.dossiers.find(x => x.id === id);
    if (!d) return;
    gekozen = id;
    toonDossiers();
    const el = $('sp-editor');
    el.hidden = false;
    el.innerHTML = `<div class="sp-kop">
        <div><h3 style="margin:0">${E(dossierNaam(d))} ${d.status === 'zichtbaar' ? '<span class="pill ok">zichtbaar</span>' : '<span class="pill wacht">concept</span>'}</h3>
          <small class="muted">${E(wat(d))}${wat(d) ? ' · ' : ''}${d.foto ? 'dossier gemaakt' : 'geüpload'} ${datum(d.aangemaakt)}${d.door ? ' door ' + E(d.door) : ''}</small>
          <div class="sp-album">${d.foto
            ? `📷 Ook bij Herinneringen, gedeeld door ${E(d.deler || 'iemand')}${d.foto_status && d.foto_status !== 'geplaatst' ? ' · <span style="color:var(--red)">de foto is nu niet zichtbaar (gemeld of afgewezen), het dossier dus ook niet</span>' : ''}`
            : `<label class="check"><input type="checkbox" id="sp-album"${d.album ? ' checked' : ''}> Ook bij Herinneringen tonen <span class="muted">(gedeeld door het comité)</span></label>`}
            · <label class="linkbtn" style="font-weight:400" title="Een scherpere versie, of een die je zelf hebt bewerkt. Dezelfde foto, dezelfde uitsnede.">Foto vervangen…<input type="file" accept="image/*" id="sp-beeld" hidden></label>${Speur.miniaturen(d).length > 1
            ? ` · <span class="muted">vervangen versie</span>${hoofd ? ' · <button class="linkbtn" type="button" id="sp-origineel" style="font-weight:400">Terug naar het origineel…</button>' : ''}` : ''}</div></div>
        <div class="acties" style="margin:0">
          <button class="btn ghost" type="button" id="sp-gegevens">Titel, speltak, jaar</button>
          <button class="btn${d.status === 'zichtbaar' ? ' ghost' : ''}" type="button" id="sp-status">${d.status === 'zichtbaar' ? 'Terug naar concept' : 'Zichtbaar maken'}</button>
          <button class="btn danger" type="button" id="sp-weg">Verwijderen…</button>
          <button class="btn ghost" type="button" id="sp-sluit" aria-label="Sluiten">Sluiten</button>
        </div>
      </div>
      <form id="sp-g-form" hidden>${gegevensVelden(d)}<div class="acties" style="justify-content:flex-start"><button class="btn" type="submit">Opslaan</button><button class="btn ghost" type="button" id="sp-g-terug">Annuleren</button></div></form>
      <p class="muted sp-uitleg">Tik op een gezicht voor een nieuwe cirkel. Sleep een cirkel om hem te verplaatsen, en het bolletje op de rand om hem groter of kleiner te maken. Inzoomen: twee vingers, Ctrl + scrollwiel of dubbelklik. Alles wordt vanzelf opgeslagen.</p>
      <div id="sp-foto" class="sp-foto"></div>
      <div class="sp-balk" id="sp-balk"></div>`;
    editor = { d, cirkels: d.cirkels.map(c => ({ id: c.id, wie: c.wie, ...Speur.px(c, d) })), sel: null };
    const pad = (d.beeld || d.pad) + '.jpg';
    editor.k = Speur.kijker($('sp-foto'), { src: urls[pad] || '', pad, w: d.breedte, h: d.hoogte, onTik: nieuweCirkel, onZoom: () => editor?.k && teken(),
      onSrc: url => { urls[pad] = url; } });
    teken();
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function nieuweCirkel(p, target) {
    if (!editor) return;
    if (target.closest?.('[data-cirkel]')) return;
    const laatste = editor.cirkels[editor.sel ?? editor.cirkels.length - 1];
    const r = laatste?.r || editor.d.breedte * 0.035;
    editor.cirkels.push({ x: p.x, y: p.y, r, wie: null });
    editor.sel = editor.cirkels.length - 1;
    teken(); bewaar();
  }

  function naamVan(wie) {
    if (!wie) return null;
    const p = wie.startsWith('p:') ? data.personen.find(x => x.id === wie) : data.deelnemers.find(x => x.id === wie);
    return p ? Reunie.naam(p) || 'iemand die meedoet' : null;
  }

  function teken() {
    const { k, cirkels, sel } = editor, s = k.perPixel();
    k.laag.innerHTML = cirkels.map((c, i) => {
      const b = Speur.badge(c.r, s), bx = c.x + c.r * 0.72, by = c.y - c.r * 0.72;
      return `<g data-cirkel="${i}" data-sleep class="sp-c${i === sel ? ' sel' : ''}${c.wie ? ' benoemd' : ''}">
        <circle class="ring" cx="${c.x}" cy="${c.y}" r="${c.r}" vector-effect="non-scaling-stroke"><title>${E(naamVan(c.wie) || 'nog geen naam')}</title></circle>
        <circle class="nr" cx="${bx}" cy="${by}" r="${b}" vector-effect="non-scaling-stroke"/>
        <text x="${bx}" y="${by + b * 0.36}" text-anchor="middle" style="font-size:${b * 1.05}px">${i + 1}</text>
        ${i === sel ? `<circle class="rand" data-rand cx="${c.x + c.r}" cy="${c.y}" r="${8 * s}" vector-effect="non-scaling-stroke"/>` : ''}
      </g>`;
    }).join('');
    const c = cirkels[sel];
    $('sp-balk').innerHTML = (c
      ? `<span class="vlag" style="margin:0">${sel + 1}</span> <span>${E(naamVan(c.wie) || 'nog geen naam')}</span>
         <label class="sp-grootte">Grootte <input type="range" id="sp-r" min="${Math.round(editor.d.breedte * 0.008)}" max="${Math.round(editor.d.breedte * 0.15)}" step="1" value="${Math.round(c.r)}"></label>
         <button class="btn ghost" type="button" id="sp-c-weg">Weghalen</button>
         <button class="btn ghost" type="button" id="sp-c-verberg">🙈 Verberg dit gezicht…</button>
         <button class="linkbtn" type="button" id="sp-c-klaar">Klaar</button>`
      : `<span class="muted">${cirkels.length} ${cirkels.length === 1 ? 'cirkel' : 'cirkels'}${cirkels.filter(x => x.wie).length ? `, ${cirkels.filter(x => x.wie).length} met een naam` : ''}.</span>
         ${cirkels.length > 1 ? '<button class="linkbtn" type="button" id="sp-volgorde">Nummers op volgorde zetten (rij voor rij, van links naar rechts)</button>' : ''}`)
      + `<span class="muted sp-opgeslagen" id="sp-opgeslagen">${bewaarTimer ? 'Opslaan…' : ''}</span>`;
  }

  // Dragging circles and the size handle (the kijker leaves elements with data-sleep to us).
  let sleep = null;
  $('sp-editor').addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-cirkel]');
    if (!editor || !g) return;
    const i = +g.dataset.cirkel, c = editor.cirkels[i], p = editor.k.punt(e);
    sleep = { i, rand: !!e.target.closest('[data-rand]'), dx: p.x - c.x, dy: p.y - c.y, id: e.pointerId };
    if (editor.sel !== i) { editor.sel = i; teken(); }
    try { editor.k.svg.setPointerCapture(e.pointerId); } catch {}
    e.preventDefault();
  });
  $('sp-editor').addEventListener('pointermove', e => {
    if (!sleep || e.pointerId !== sleep.id) return;
    const c = editor.cirkels[sleep.i], p = editor.k.punt(e), { w, h } = editor.k;
    if (sleep.rand) c.r = Math.max(w * 0.004, Math.min(w * 0.3, Math.hypot(p.x - c.x, p.y - c.y)));
    else { c.x = Math.max(0, Math.min(w, p.x - sleep.dx)); c.y = Math.max(0, Math.min(h, p.y - sleep.dy)); }
    teken();
  });
  const loslaten = e => { if (sleep && e.pointerId === sleep.id) { sleep = null; bewaar(); } };
  $('sp-editor').addEventListener('pointerup', loslaten);
  $('sp-editor').addEventListener('pointercancel', loslaten);

  $('sp-editor').addEventListener('input', e => {
    if (e.target.id !== 'sp-r' || !editor) return;
    editor.cirkels[editor.sel].r = +e.target.value;
    const k = editor.k, c = editor.cirkels[editor.sel];
    // Redraw only the selected circle, so the slider keeps its grip.
    const g = k.laag.querySelector(`[data-cirkel="${editor.sel}"]`), s = k.perPixel(), b = Speur.badge(c.r, s);
    g.querySelector('.ring').setAttribute('r', c.r);
    g.querySelector('.nr').setAttribute('cx', c.x + c.r * 0.72); g.querySelector('.nr').setAttribute('cy', c.y - c.r * 0.72);
    g.querySelector('text').setAttribute('x', c.x + c.r * 0.72); g.querySelector('text').setAttribute('y', c.y - c.r * 0.72 + b * 0.36);
    g.querySelector('.rand')?.setAttribute('cx', c.x + c.r);
    bewaar();
  });

  $('sp-editor').addEventListener('click', async e => {
    const id = e.target.id;
    if (!editor) return;
    const d = editor.d;
    if (id === 'sp-sluit') return sluitEditor();
    if (id === 'sp-c-klaar') { editor.sel = null; return teken(); }
    if (id === 'sp-c-weg') return weghalen();
    if (id === 'sp-c-verberg') return verbergVenster();
    if (id === 'sp-origineel') {
      if (!confirm('De oorspronkelijke foto terugzetten? Deelnemers zien dan weer het origineel, ook alle gezichten die verborgen waren'
        + (d.album ? ', en ook bij Herinneringen' : '') + '. Cirkels en namen die bij het verbergen weggingen, komen niet terug. De vervangen versie wordt gewist.')) return;
      e.target.disabled = true;
      await bewaarNu();
      try { await Data.speurOrigineel(d.id); } catch (err) { alert('Dat lukte niet: ' + err.message); }
      editor = null; await laad(); return openEditor(d.id);
    }
    if (id === 'sp-volgorde') {
      // Rows: faces whose centres are within about one circle height of each other.
      const rij = Math.max(...editor.cirkels.map(c => c.r)) * 1.2;
      const op = editor.cirkels.slice().sort((a, b) => a.y - b.y);
      let y0 = null, n = -1;
      for (const c of op) { if (y0 === null || c.y - y0 > rij) { n++; y0 = c.y; } c.rij = n; }
      editor.cirkels.sort((a, b) => a.rij - b.rij || a.x - b.x);
      editor.cirkels.forEach(c => delete c.rij);
      editor.sel = null;
      teken(); return bewaar();
    }
    if (id === 'sp-gegevens' || id === 'sp-g-terug') { $('sp-g-form').hidden = id === 'sp-g-terug'; return; }
    if (id === 'sp-status') {
      const zichtbaar = d.status !== 'zichtbaar';
      if (zichtbaar && !editor.cirkels.length && !confirm('Er staan nog geen cirkels op deze foto. Toch zichtbaar maken?')) return;
      e.target.disabled = true;
      await bewaarNu();
      try { await Data.speurBewerkDossier(d.id, { titel: d.titel, speltak: d.speltak, jaar: d.jaar, status: zichtbaar ? 'zichtbaar' : 'concept' }); }
      catch (err) { alert('Dat lukte niet: ' + err.message); }
      editor = null; await laad(); return openEditor(d.id);
    }
    if (id === 'sp-weg') {
      const n = editor.cirkels.filter(c => c.wie).length;
      if (!confirm(`"${dossierNaam(d)}" verwijderen, met ${editor.cirkels.length} cirkels${n ? ` (waarvan ${n} met een naam)` : ''}? De personen zelf blijven in de lijst staan.${d.foto ? ' De foto zelf blijft bij Herinneringen.' : d.album ? ' De foto gaat ook weg bij Herinneringen.' : ''} Dit kan niet ongedaan worden gemaakt.`)) return;
      clearTimeout(bewaarTimer); bewaarTimer = null;
      try { await Data.speurVerwijderDossier(d.id, d.beeld); } catch (err) { return alert('Dat lukte niet: ' + err.message); }
      sluitEditor(); return laad();
    }
  });
  $('sp-editor').addEventListener('submit', async e => {
    if (e.target.id !== 'sp-g-form') return;
    e.preventDefault();
    const d = editor.d;
    try { await Data.speurBewerkDossier(d.id, { ...leesVelden(e.target), status: d.status }); }
    catch (err) { return alert('Dat lukte niet: ' + err.message); }
    await bewaarNu();
    editor = null; await laad(); openEditor(d.id);
  });

  // "Ook bij Herinneringen tonen" and "Foto vervangen…".
  $('sp-editor').addEventListener('change', async e => {
    if (!editor) return;
    const d = editor.d;
    if (e.target.id === 'sp-album') {
      e.target.disabled = true;
      await bewaarNu();
      try { await Data.speurAlbum(d.id, e.target.checked); } catch (err) { alert('Dat lukte niet: ' + err.message); }
      editor = null; await laad(); return openEditor(d.id);
    }
    if (e.target.id === 'sp-beeld' && e.target.files[0]) {
      const bestand = e.target.files[0];
      e.target.value = '';
      try {
        const [g, klein] = await Promise.all([Speur.verklein(bestand, 3000), Speur.verklein(bestand, 600)]);
        // Circles are stored as a share of width and height, so the photo must not be cropped differently.
        if (Math.abs(g.w / g.h - d.breedte / d.hoogte) / (d.breedte / d.hoogte) > 0.02) {
          return alert('Deze foto heeft een andere verhouding dan de huidige (anders bijgesneden?). Dan kloppen de cirkels niet meer. Kies dezelfde foto, alleen scherper.');
        }
        await bewaarNu();
        $('sp-opgeslagen') && ($('sp-opgeslagen').textContent = 'Foto uploaden…');
        await Data.speurNieuwBeeld(d.id, g.blob, d.beeld, klein.blob);
      } catch (err) { return alert('Dat lukte niet: ' + err.message); }
      editor = null; await laad(); openEditor(d.id);
    }
  });

  // ---- hide a face: a new version of the photo with that face as blocks or a plain patch ----
  // Same route as "Foto vervangen…" (participants then only get the new version); afterwards the
  // circle goes, with its name, so nobody can name the hidden face.

  const GRIJS = '#8a8f99';
  let verberg = null;       // { img (the big image), schaal (image px per dossier px), c (circle) }

  function verbergDialoog() {
    let dlg = $('sp-verberg');
    if (dlg) return dlg;
    document.body.insertAdjacentHTML('beforeend', `<dialog id="sp-verberg" class="card dialoog" aria-label="Gezicht verbergen">
      <h3 style="margin:0 0 10px" id="sv-kop">Gezicht verbergen</h3>
      <div class="sv-voorna"><div><canvas id="sv-voor"></canvas><small class="muted">nu</small></div><div><canvas id="sv-na"></canvas><small class="muted">straks</small></div></div>
      <div class="row" style="gap:10px;align-items:center;flex-wrap:wrap;margin:10px 0">
        <span class="seg" id="sv-soort"><button type="button" data-soort="blok" class="on">Blokjes</button><button type="button" data-soort="vlak">Effen vlak</button></span>
        <label class="sp-grootte" style="font-weight:400;font-size:14px">Iets ruimer <input type="range" id="sv-ruim" min="1" max="2" step="0.05" value="1.3"></label>
      </div>
      <p class="note" style="margin:0" id="sv-noot"></p>
      <p class="err" id="sv-fout" hidden></p>
      <div class="acties"><button class="btn ghost" type="button" id="sv-terug">Annuleren</button><button class="btn" type="button" id="sv-ok">Verbergen</button></div>
    </dialog>`);
    dlg = $('sp-verberg');
    $('sv-soort').addEventListener('click', e => {
      const b = e.target.closest('[data-soort]');
      if (!b) return;
      $('sv-soort').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
      voorbeeld();
    });
    $('sv-ruim').addEventListener('input', voorbeeld);
    $('sv-terug').addEventListener('click', () => dlg.close());
    $('sv-ok').addEventListener('click', verbergNu);
    dlg.addEventListener('close', () => { verberg = null; });
    return dlg;
  }

  // The square to hide, in image pixels (centre on the circle, a bit roomier than the circle).
  function vak(c, schaal, ruim) {
    const half = c.r * ruim * schaal;
    return { x: c.x * schaal - half, y: c.y * schaal - half, z: half * 2 };
  }
  // Draw the hidden face onto ctx (a canvas of the whole image, or a crop with offset ox, oy).
  function verbergOp(ctx, bron, v, soort, ox = 0, oy = 0) {
    if (soort === 'vlak') {
      ctx.fillStyle = GRIJS;
      ctx.beginPath(); ctx.roundRect(v.x - ox, v.y - oy, v.z, v.z, v.z * 0.12); ctx.fill();
      return;
    }
    // Blocks: about 6 across, each the average colour of what is under it. Coarse enough not to be undone.
    const n = 6, b = v.z / n;
    const sx = Math.max(0, Math.floor(v.x)), sy = Math.max(0, Math.floor(v.y));
    const sw = Math.max(1, Math.min(bron.width - sx, Math.ceil(v.z))), sh = Math.max(1, Math.min(bron.height - sy, Math.ceil(v.z)));
    const px = bron.getContext('2d').getImageData(sx, sy, sw, sh).data;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x0 = Math.floor(v.x + i * b) - sx, y0 = Math.floor(v.y + j * b) - sy;
      let r = 0, g = 0, bl = 0, t = 0;
      for (let y = Math.max(0, y0); y < Math.min(sh, y0 + b); y += 2) for (let x = Math.max(0, x0); x < Math.min(sw, x0 + b); x += 2) {
        const k = (y * sw + x) * 4; r += px[k]; g += px[k + 1]; bl += px[k + 2]; t++;
      }
      if (!t) continue;
      ctx.fillStyle = `rgb(${r / t | 0},${g / t | 0},${bl / t | 0})`;
      ctx.fillRect(Math.floor(v.x + i * b) - ox, Math.floor(v.y + j * b) - oy, Math.ceil(b) + 1, Math.ceil(b) + 1);
    }
  }
  const soortNu = () => $('sv-soort').querySelector('.on').dataset.soort;

  function voorbeeld() {
    if (!verberg) return;
    const { bron, schaal, c } = verberg, v = vak(c, schaal, +$('sv-ruim').value);
    const marge = v.z * 0.35, ox = v.x - marge, oy = v.y - marge, z = v.z + marge * 2;
    for (const id of ['sv-voor', 'sv-na']) {
      const cv = $(id); cv.width = cv.height = 240;
      const ctx = cv.getContext('2d');
      ctx.setTransform(240 / z, 0, 0, 240 / z, 0, 0);
      ctx.fillStyle = '#ccc'; ctx.fillRect(0, 0, z, z);
      ctx.drawImage(bron, -ox, -oy);
      if (id === 'sv-na') verbergOp(ctx, bron, v, soortNu(), ox, oy);
    }
  }

  async function verbergVenster() {
    if (!editor || editor.sel == null) return;
    const d = editor.d, c = editor.cirkels[editor.sel];
    if (!c) return;
    const dlg = verbergDialoog();
    $('sv-kop').textContent = `Gezicht ${editor.sel + 1} verbergen`;
    $('sv-noot').textContent = 'Er komt een nieuwe versie van de foto. Deelnemers zien daarna alleen die versie'
      + (d.album ? ', ook bij Herinneringen' : '') + '. '
      + (d.foto ? `Let op: bij Herinneringen blijft de oorspronkelijke foto van ${d.deler || 'de deler'} staan. ` : '')
      + `De cirkel gaat weg${c.wie ? `, met de naam ${naamVan(c.wie) || ''}` : ''}, zodat niemand er een naam bij kan zetten. De persoon blijft in de lijst.`;
    $('sv-fout').hidden = true; $('sv-ok').disabled = true;
    dlg.showModal();
    try {
      // Through a blob, so the canvas may be read (and saved) afterwards.
      const blob = await (await fetch(urls[(d.beeld || d.pad) + '.jpg'])).blob();
      const url = URL.createObjectURL(blob), img = new Image();
      img.src = url;
      try { await img.decode(); } finally { URL.revokeObjectURL(url); }
      const w = img.naturalWidth || d.breedte, h = img.naturalHeight || d.hoogte;
      const bron = document.createElement('canvas');
      bron.width = w; bron.height = h;
      bron.getContext('2d').drawImage(img, 0, 0, w, h);
      verberg = { bron, schaal: w / d.breedte, c: { ...c } };
      voorbeeld();
      $('sv-ok').disabled = false;
    } catch (err) { $('sv-fout').textContent = 'De foto kon niet worden ingelezen: ' + err.message; $('sv-fout').hidden = false; }
  }

  async function verbergNu() {
    if (!verberg || !editor) return;
    const d = editor.d, { bron, schaal, c } = verberg;
    $('sv-ok').disabled = true; $('sv-ok').textContent = 'Bezig…';
    try {
      const doek = document.createElement('canvas');
      doek.width = bron.width; doek.height = bron.height;
      const ctx = doek.getContext('2d');
      ctx.drawImage(bron, 0, 0);
      verbergOp(ctx, bron, vak(c, schaal, +$('sv-ruim').value), soortNu());
      const blob = await new Promise(ok => doek.toBlob(ok, 'image/jpeg', 0.92));
      const [g, klein] = await Promise.all([Speur.verklein(blob, 3000), Speur.verklein(blob, 600)]);
      await bewaarNu();
      await Data.speurNieuwBeeld(d.id, g.blob, d.beeld, klein.blob);
      // The circle goes (its name with it): find it again by position, the list may have been saved meanwhile.
      const i = editor.cirkels.findIndex(x => (c.id && x.id === c.id) || (x.x === c.x && x.y === c.y));
      if (i >= 0) { editor.cirkels.splice(i, 1); editor.sel = null; await bewaarNu(); }
      $('sp-verberg').close();
      editor = null; await laad(); openEditor(d.id);
    } catch (err) {
      $('sv-fout').textContent = 'Dat lukte niet: ' + err.message; $('sv-fout').hidden = false;
    }
    $('sv-ok').disabled = false; $('sv-ok').textContent = 'Verbergen';
  }

  function weghalen() {
    const c = editor.cirkels[editor.sel];
    if (c.wie && !confirm(`Bij cirkel ${editor.sel + 1} staat al een naam (${naamVan(c.wie)}). Toch weghalen? De persoon blijft in de lijst staan.`)) return;
    editor.cirkels.splice(editor.sel, 1);
    editor.sel = null;
    teken(); bewaar();
  }
  addEventListener('keydown', e => {
    if (!editor || editor.sel == null || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); weghalen(); }
    if (e.key === 'Escape') { editor.sel = null; teken(); }
  });

  // Save after a short pause; a new circle gets its id from the reload after saving.
  function bewaar() {
    clearTimeout(bewaarTimer);
    bewaarTimer = setTimeout(bewaarNu, 700);
    const s = $('sp-opgeslagen'); if (s) s.textContent = 'Opslaan…';
  }
  async function bewaarNu() {
    clearTimeout(bewaarTimer); bewaarTimer = null;
    if (!editor) return;
    const { d, cirkels } = editor;
    const lijst = cirkels.map(c => ({ id: c.id, x: c.x / d.breedte, y: c.y / d.hoogte, r: c.r / d.breedte }));
    try {
      await Data.speurBewaarCirkels(d.id, lijst);
      if (cirkels.some(c => !c.id)) {          // pick up the ids of new circles
        const vers = await Data.speurBeheer();
        const nd = vers.dossiers.find(x => x.id === d.id);
        if (nd && editor?.d.id === d.id) nd.cirkels.forEach((c, i) => { if (editor.cirkels[i] && !editor.cirkels[i].id) editor.cirkels[i].id = c.id; });
        data = vers; if (editor?.d.id === d.id) editor.d = nd || d;
        toonDossiers();
      } else {
        const nd = data.dossiers.find(x => x.id === d.id);
        if (nd) nd.cirkels = cirkels.map((c, i) => ({ ...(nd.cirkels.find(x => x.id === c.id) || {}), id: c.id, nr: i + 1, ...lijst[i], wie: c.wie }));
        toonDossiers();
      }
      const s = $('sp-opgeslagen'); if (s) s.textContent = 'Opgeslagen';
    } catch (err) {
      const s = $('sp-opgeslagen'); if (s) s.innerHTML = `<span class="err" style="display:inline;padding:2px 8px">Opslaan lukte niet: ${E(err.message)}</span>`;
    }
  }
  addEventListener('beforeunload', e => { if (bewaarTimer) { bewaarNu(); e.preventDefault(); } });

  // ---- helpers for persons and faces ---------------------------------------------

  const wieVan = wie => !wie ? null : wie.startsWith('p:') ? data.personen.find(p => p.id === wie) : data.deelnemers.find(p => p.id === wie);
  const naamVanWie = wie => { const p = wieVan(wie); return p ? Reunie.naam(p) || 'iemand die meedoet' : '?'; };
  const kaal = id => String(id).replace(/^[pd]:/, '');
  // Where someone is named: [{ d, c }].
  const waar = wie => data.dossiers.flatMap(d => d.cirkels.filter(c => c.wie === wie).map(c => ({ d, c })));
  const cirkelVan = id => { for (const d of data.dossiers) { const c = d.cirkels.find(x => x.id === id); if (c) return { d, c }; } return {}; };
  // A face cut out of the dossier photo.
  function gezicht(d, c, maat = 64) {
    if (!d || !c) return '';
    const { x, y, r } = Speur.px(c, d);
    return `<svg class="sp-gezicht" viewBox="${x - r * 1.4} ${y - r * 1.4} ${r * 2.8} ${r * 2.8}" width="${maat}" height="${maat}" aria-hidden="true">
      <image href="${E(urls[(d.beeld || d.pad) + '.jpg'] || '')}" width="${d.breedte}" height="${d.hoogte}" preserveAspectRatio="none"/></svg>`;
  }
  const plek = ({ d, c }) => `${E(dossierNaam(d))} (${c.nr})`;
  const isNee = (a, b) => data.nee.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const regNaam = r => Reunie.naam({ voornaam: r.voornaam, bijnaam: r.bijnaam, achternaam: r.achternaam });
  const takTekst = t => `${t.naam && t.naam !== t.speltak ? t.naam : t.speltak} ${Reunie.periode(t.van, t.tot)}`;

  // ---- Beslissen: reports, voorstellen, registrations and duplicates ------------------

  function beslissingen() {
    const uit = (data.fotovoorstellen || []).map(f => ({ soort: 'foto', f }));
    for (const d of data.dossiers) for (const c of d.cirkels) if (c.gemeld) uit.push({ soort: 'melding', d, c });
    for (const v of data.voorstellen) { const { d, c } = cirkelVan(v.cirkel); if (c) uit.push({ soort: 'voorstel', v, d, c }); }
    if (comite) for (const p of data.personen) for (const r of inschrijvingen) {
      if (Speur.lijktOp(p, r, { streng: true }) && !isNee(kaal(p.id), r.id)) uit.push({ soort: 'koppel', p, r });
    }
    const pers = data.personen;
    for (let i = 0; i < pers.length; i++) for (let j = i + 1; j < pers.length; j++) {
      if (Speur.lijktOp(pers[i], pers[j]) && !isNee(kaal(pers[i].id), kaal(pers[j].id))) uit.push({ soort: 'dubbel', a: pers[i], b: pers[j] });
    }
    return uit;
  }

  function toonBeslissen() {
    const lijst = beslissingen();
    const n = lijst.length;
    $('aantal-speurtocht').innerHTML = n ? `<span class="vlag" title="${n} om te beslissen">${n}</span>` : '';
    $('sp-beslis-aantal').textContent = n ? `(${n})` : '';
    $('sp-beslissen').innerHTML = lijst.map(x => {
      if (x.soort === 'foto') return `<div class="card sp-beslis" data-fotovoorstel="${E(x.f.id)}"><img class="sp-fotovoorstel" src="${E(urls[x.f.pad + '-klein.jpg'] || '')}" alt=""><div>
          <small class="muted">🖼 Voorgestelde groepsfoto</small>
          <p><b>${E(x.f.titel || 'Zonder titel')}</b>${[x.f.speltak, x.f.jaar].filter(Boolean).length ? ' · ' + E([x.f.speltak, x.f.jaar].filter(Boolean).join(' ')) : ''} · van ${E(x.f.deler)}, ${datum(x.f.aangemaakt)}</p>
          <div class="acties"><button class="btn" type="button" data-van-foto>Maak er een dossier van</button><button class="btn ghost" type="button" data-foto-nee>Niet geschikt</button></div></div></div>`;
      if (x.soort === 'melding') return `<div class="card sp-beslis" data-cirkel="${E(x.c.id)}">${gezicht(x.d, x.c)}<div>
          <small class="muted">⚑ Gemeld · ${plek(x)}</small>
          <p>Bij <b>${E(naamVanWie(x.c.wie))}</b> meldde ${E(x.c.gemeld_door || 'iemand')} op ${datum(x.c.gemeld_op)}${x.c.melding ? `: “${E(x.c.melding)}”` : '.'} De naam is nu niet te zien.</p>
          <div class="acties"><button class="btn ghost" type="button" data-melding="tonen">Naam klopt, weer tonen</button><button class="btn" type="button" data-melding="wissen">Naam weghalen</button><button class="btn ghost" type="button" data-verberg>🙈 Verberg dit gezicht…</button></div></div></div>`;
      if (x.soort === 'voorstel') return `<div class="card sp-beslis" data-voorstel="${E(x.v.id)}">${gezicht(x.d, x.c)}<div>
          <small class="muted">Twee namen voor één gezicht · ${plek(x)}</small>
          <p>Nu: <b>${E(naamVanWie(x.c.wie))}</b>${x.c.genoemd_door ? ` <span class="muted">(${E(x.c.genoemd_door)})</span>` : ''}<br>
             Voorstel: <b>${E(naamVanWie(x.v.wie))}</b> <span class="muted">(${E(x.v.door || 'iemand')}, ${datum(x.v.aangemaakt)})</span></p>
          <div class="acties"><button class="btn ghost" type="button" data-kies="nu">${E(naamVanWie(x.c.wie))} klopt</button><button class="btn ghost" type="button" data-kies="voorstel">${E(naamVanWie(x.v.wie))} klopt</button></div></div></div>`;
      if (x.soort === 'koppel') {
        const plekken = waar(x.p.id);
        return `<div class="card sp-beslis" data-koppel="${E(x.p.id)}|${E(x.r.id)}">${plekken[0] ? gezicht(plekken[0].d, plekken[0].c) : ''}<div>
          <small class="muted">🔗 Nieuwe inschrijving?</small>
          <p>Is <b>${E(regNaam(x.r))}</b> (ingeschreven ${datum(x.r.sinds)}${x.r.takken?.length ? ', ' + E(x.r.takken.slice(0, 2).map(takTekst).join(', ')) : ''})
            dezelfde als <b>${E(Reunie.naam(x.p))}</b> uit de Speurtocht${plekken.length ? ` (${plekken.map(plek).join(', ')})` : ''}?</p>
          <div class="acties"><button class="btn" type="button" data-koppel-ja>Ja, koppelen</button><button class="btn ghost" type="button" data-nee="${E(kaal(x.p.id))}|${E(x.r.id)}">Nee, iemand anders</button></div></div></div>`;
      }
      const pa = waar(x.a.id), pb = waar(x.b.id);
      // Merge into the one with the most to go on (last name, then most faces).
      const [naar, van] = (x.b.achternaam && !x.a.achternaam) || (!!x.b.achternaam === !!x.a.achternaam && pb.length > pa.length) ? [x.b, x.a] : [x.a, x.b];
      return `<div class="card sp-beslis" data-dubbel="${E(van.id)}|${E(naar.id)}"><span class="sp-twee">${pa[0] ? gezicht(pa[0].d, pa[0].c, 48) : ''}${pb[0] ? gezicht(pb[0].d, pb[0].c, 48) : ''}</span><div>
          <small class="muted">Lijkt dubbel</small>
          <p><b>${E(Reunie.naam(x.a))}</b>${pa.length ? ` <span class="muted">(${pa.map(plek).join(', ')})</span>` : ''} en
             <b>${E(Reunie.naam(x.b))}</b>${pb.length ? ` <span class="muted">(${pb.map(plek).join(', ')})</span>` : ''}</p>
          <div class="acties"><button class="btn" type="button" data-samen>Samenvoegen tot ${E(Reunie.naam(naar))}</button><button class="btn ghost" type="button" data-nee="${E(kaal(x.a.id))}|${E(kaal(x.b.id))}">Zijn twee personen</button></div></div></div>`;
    }).join('') || '<p class="muted" style="margin:0">Niets om te beslissen.</p>';
  }

  async function actie(knop, fn) {
    knop.disabled = true;
    try { await fn(); await laad(); }
    catch (err) { alert('Dat lukte niet: ' + err.message); knop.disabled = false; }
  }
  $('sp-beslissen').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const kaart = b.closest('.sp-beslis');
    if ('vanFoto' in b.dataset) {
      b.disabled = true;
      return Data.speurVanFoto(kaart.dataset.fotovoorstel).then(async id => { gekozen = id; editor = null; await laad(); openEditor(id); })
        .catch(err => { alert('Dat lukte niet: ' + err.message); b.disabled = false; });
    }
    if ('fotoNee' in b.dataset) return actie(b, () => Data.speurFotoNee(kaart.dataset.fotovoorstel));
    if (b.dataset.melding) return actie(b, () => Data.speurMelding(kaart.dataset.cirkel, b.dataset.melding));
    if ('verberg' in b.dataset) {
      // Open that dossier with this face selected, then the same window as in the editor.
      const d = data.dossiers.find(x => x.cirkels.some(c => c.id === kaart.dataset.cirkel));
      if (!d) return;
      editor = null; openEditor(d.id);
      editor.sel = editor.cirkels.findIndex(c => c.id === kaart.dataset.cirkel);
      teken();
      return verbergVenster();
    }
    if (b.dataset.kies) return actie(b, () => Data.speurVoorstel(kaart.dataset.voorstel, b.dataset.kies === 'voorstel'));
    if ('koppelJa' in b.dataset) { const [p, r] = kaart.dataset.koppel.split('|'); return actie(b, () => Data.speurKoppel(p, r)); }
    if (b.dataset.nee) { const [a, c] = b.dataset.nee.split('|'); return actie(b, () => Data.speurNietDubbel(a, c)); }
    if ('samen' in b.dataset) { const [van, naar] = kaart.dataset.dubbel.split('|'); return actie(b, () => Data.speurSamenvoegen(van, naar)); }
  });

  // ---- Gevonden personen ------------------------------------------------------------

  const STATUS = {
    gezocht: ['gezocht', 'wacht', p => p.status === 'gezocht' && !p.link_naam],
    link: ['link onderweg', 'nieuw', p => !['comite', 'nee'].includes(p.status) && !!p.link_naam],
    comite: ['comité heeft contact', 'ok', p => p.status === 'comite'],
    onbereikbaar: ['niet te bereiken', 'let-op', p => p.status === 'onbereikbaar' && !p.link_naam],
    // Found, but doesn't want to sign up or take part; the reason goes in the note.
    nee: ['wil niet meedoen', 'nee', p => p.status === 'nee'],
  };
  const statusVan = p => Object.keys(STATUS).find(k => STATUS[k][2](p)) || 'gezocht';
  let pFilter = 'alle', pZoek = '';
  const pOpen = new Set();

  function toonPersonen() {
    const n = k => data.personen.filter(STATUS[k][2]).length;
    const tegel = (k, label, waarde) => `<button type="button" data-pfilter="${k}" class="${pFilter === k ? 'on' : ''}${k === 'onbereikbaar' ? ' let-op' : ''}" aria-pressed="${pFilter === k}"><span>${label}</span><strong>${waarde}</strong></button>`;
    $('sp-tegels').innerHTML = tegel('alle', 'Op de lijst, nog niet ingeschreven', data.personen.length)
      + Object.entries(STATUS).map(([k, [label]]) => tegel(k, label[0].toUpperCase() + label.slice(1), n(k))).join('')
      + tegel('mee', 'Op een foto en doet mee', data.deelnemers.length);
    const q = Speur.norm(pZoek);
    const past = p => !q || Speur.norm([p.voornaam, p.bijnaam, p.achternaam].join(' ')).includes(q);
    if (pFilter === 'mee') {
      const rijen = data.deelnemers.filter(past).map(p => `<tr><td>${E(Reunie.naam(p) || 'iemand die meedoet')}</td><td><span class="pill ok">doet mee</span></td>
        <td class="sp-plekken">${waar(p.id).map(plek).join(', ')}</td></tr>`).join('');
      $('sp-personen').innerHTML = rijen || '<tr><td colspan="3" class="muted">Niemand gevonden.</td></tr>';
      return;
    }
    const lijst = data.personen.filter(p => (pFilter === 'alle' || STATUS[pFilter][2](p)) && past(p));
    $('sp-personen').innerHTML = lijst.map(p => {
      const s = STATUS[statusVan(p)], plekken = waar(p.id);
      return `<tr><td><button class="linkbtn" type="button" data-persoon="${E(p.id)}" aria-expanded="${pOpen.has(p.id)}">${E(Reunie.naam(p))}</button>${p.geboortejaar ? ` <small class="muted">${p.geboortejaar}</small>` : ''}</td>
          <td><span class="pill ${s[1] === 'let-op' ? 'geparkeerd' : s[1]}">${E(s[0])}</span>${p.link_naam ? `<br><small class="muted">${E(p.link_naam)} stuurt de link (${datum(p.link_op)})</small>` : ''}</td>
          <td class="sp-plekken">${plekken.map(plek).join(', ') || '<span class="muted">op geen foto</span>'}</td></tr>`
        + (pOpen.has(p.id) ? `<tr class="meer"><td colspan="3">${details(p, plekken)}</td></tr>` : '');
    }).join('') || '<tr><td colspan="3" class="muted">Niemand gevonden.</td></tr>';
    document.querySelectorAll('#sp-personen .sp-notitie').forEach(groei);
  }
  // The note grows with its text (like the chat boxes); it can also be dragged bigger.
  const groei = t => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 400) + 'px'; };
  $('sp-personen').addEventListener('input', e => { if (e.target.classList.contains('sp-notitie')) groei(e.target); });

  // Add someone who is not on a photo (yet). Warns first when the name looks like someone
  // already on the list, or (comité) someone who signed up.
  $('sp-toevoegen-knop').addEventListener('click', () => {
    $('sp-toevoegen').hidden = !$('sp-toevoegen').hidden;
    if (!$('sp-toevoegen').hidden) $('sp-toevoegen').voornaam.focus();
  });
  $('sp-toevoegen').addEventListener('click', e => {
    if ('annuleer' in e.target.dataset) { $('sp-toevoegen').reset(); $('sp-toevoegen').hidden = true; }
  });
  $('sp-toevoegen').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, knop = f.querySelector('button[type=submit]');
    const nieuw = { voornaam: f.voornaam.value.trim(), achternaam: f.achternaam.value.trim(), bijnaam: f.bijnaam.value.trim() };
    if (!nieuw.voornaam) return alert('Vul in elk geval een voornaam in.');
    const lijkt = [...data.personen.filter(p => Speur.lijktOp(p, nieuw)).map(p => `${Reunie.naam(p)} (staat al op de lijst)`),
      ...data.deelnemers.filter(p => Speur.lijktOp(p, nieuw)).map(p => `${Reunie.naam(p)} (doet mee)`),
      ...(comite ? inschrijvingen.filter(r => Speur.lijktOp(r, nieuw)).map(r => `${regNaam(r)} (ingeschreven)`) : [])];
    if (lijkt.length && !confirm(`Lijkt op: ${[...new Set(lijkt)].join(', ')}.\n\nToch ${Reunie.naam(nieuw)} toevoegen?`)) return;
    let id;
    await actie(knop, async () => { id = await Data.speurNieuwePersoon(nieuw); pOpen.add(id); pFilter = 'alle'; pZoek = ''; $('sp-zoek').value = ''; });
    if (!id) return;
    f.reset(); f.hidden = true; knop.disabled = false;
    toonPersonen();
    document.querySelector(`#sp-personen [data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' });
  });

  function details(p, plekken) {
    // Both lists alphabetical on first name (then the rest of the name).
    const opVoornaam = (a, b) => a.localeCompare(b, 'nl', { sensitivity: 'base' });
    const anderen = data.personen.filter(x => x.id !== p.id).map(x => [x.id, Reunie.naam(x)])
      .sort((a, b) => opVoornaam(a[1], b[1])).map(([id, n]) => `<option value="${E(id)}">${E(n)}</option>`).join('');
    const regs = inschrijvingen.map(r => [r.id, regNaam(r)])
      .sort((a, b) => opVoornaam(a[1], b[1])).map(([id, n]) => `<option value="${E(id)}">${E(n)}</option>`).join('');
    return `<div class="sp-details" data-id="${E(p.id)}">
      ${plekken.length ? `<div class="sp-gezichten">${plekken.slice(0, 8).map(({ d, c }) => `<span>${gezicht(d, c, 56)}<small class="muted">${plek({ d, c })}</small></span>`).join('')}</div>` : ''}
      <p class="muted" style="margin:0 0 8px">${p.bron === 'mail' ? `Uit het mailbestand van het comité (${datum(p.aangemaakt)}).` : `Toegevoegd ${p.door ? `door ${E(p.door)} ` : ''}op ${datum(p.aangemaakt)}.`}${p.link_naam
        ? ` ${E(p.link_naam)} stuurt de link sinds ${datum(p.link_op)}. <button class="linkbtn" type="button" data-link-weg>Link weghalen</button>` : ''}</p>
      <form class="sp-pform">
        <div class="sp-velden"><label>Voornaam<input name="voornaam" maxlength="60" value="${E(p.voornaam)}" required></label>
          <label>Achternaam<input name="achternaam" maxlength="80" value="${E(p.achternaam || '')}"></label>
          <label>Bijnaam<input name="bijnaam" maxlength="40" value="${E(p.bijnaam || '')}"></label>
          <label>Geboortejaar<input name="geboortejaar" inputmode="numeric" maxlength="4" pattern="(19|20)[0-9]{2}" value="${p.geboortejaar || ''}"></label></div>
        ${comite ? `<p class="muted" style="margin:10px 0 4px;font-size:13px">🔒 Alleen het comité ziet dit</p>
        <div class="sp-velden"><label>Status<select name="status">${['gezocht', 'comite', 'onbereikbaar', 'nee'].map(k => `<option value="${k}"${p.status === k ? ' selected' : ''}>${STATUS[k][0]}</option>`).join('')}</select></label>
          <label>Telefoon<input name="telefoon" maxlength="40" value="${E(p.telefoon || '')}"></label></div>
        <p style="margin:8px 0 0;font-size:15px">E-mail: ${(p.adressen || []).length ? p.adressen.map(a => a.terug_op ? `<s>${E(a.adres)}</s> <small class="muted">(kwam terug)</small>` : E(a.adres)).join(', ') : '<span class="muted">geen adres</span>'}
          · <a href="#iedereen" data-iedereen="${E(p.id)}">adressen en logboek bij Iedereen</a></p>
        <label style="margin-top:8px">Notitie<textarea name="notitie" class="sp-notitie" maxlength="2000" rows="2" placeholder="bijv. zus van Femke, woont in Eindhoven">${E(p.notitie || '')}</textarea></label>` : ''}
        <div class="acties" style="justify-content:flex-start"><button class="btn" type="submit">Opslaan</button></div>
      </form>
      <div class="acties" style="justify-content:flex-start;align-items:center">
        ${anderen ? `<select class="sp-kies" data-voor="samen" aria-label="Samenvoegen met"><option value="">Samenvoegen met…</option>${anderen}</select>` : ''}
        ${comite && regs ? `<select class="sp-kies" data-voor="koppel" aria-label="Koppelen aan inschrijving"><option value="">Koppelen aan inschrijving…</option>${regs}</select>` : ''}
        <button class="btn danger" type="button" data-persoon-weg>Weghalen…</button>
      </div></div>`;
  }

  $('sp-tegels').addEventListener('click', e => {
    const b = e.target.closest('button[data-pfilter]');
    if (!b) return;
    pFilter = pFilter === b.dataset.pfilter ? 'alle' : b.dataset.pfilter;
    toonPersonen();
  });
  $('sp-zoek').addEventListener('input', e => { pZoek = e.target.value; toonPersonen(); });
  $('sp-personen').addEventListener('click', e => {
    const a = e.target.closest('a[data-iedereen]');
    if (a) { e.preventDefault(); return window.naarIedereen?.(a.dataset.iedereen); }
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.persoon) { const id = b.dataset.persoon; pOpen.has(id) ? pOpen.delete(id) : pOpen.add(id); return toonPersonen(); }
    const id = b.closest('.sp-details')?.dataset.id, p = data.personen.find(x => x.id === id);
    if ('linkWeg' in b.dataset) return actie(b, () => Data.speurLink(id, false));
    if ('persoonWeg' in b.dataset) {
      const n = waar(id).length;
      if (!confirm(`${Reunie.naam(p)} weghalen?${n ? ` De naam verdwijnt ook bij ${n === 1 ? 'het gezicht' : `${n} gezichten`} op de foto's.` : ''}${comite && (p.adressen?.length || p.telefoon || p.notitie) ? ' De contactgegevens en het logboek gaan ook weg.' : ''}`)) return;
      pOpen.delete(id);
      return actie(b, () => Data.speurVerwijderPersoon(id));
    }
  });
  $('sp-personen').addEventListener('change', e => {
    const s = e.target.closest('select.sp-kies');
    if (!s || !s.value) return;
    const id = s.closest('.sp-details').dataset.id, p = data.personen.find(x => x.id === id);
    if (s.dataset.voor === 'samen') {
      const naar = data.personen.find(x => x.id === s.value);
      if (!confirm(`${Reunie.naam(p)} samenvoegen met ${Reunie.naam(naar)}? Alles van ${Reunie.naam(p)} gaat naar ${Reunie.naam(naar)}.`)) { s.value = ''; return; }
      pOpen.delete(id); pOpen.add(naar.id);
      return actie(s, () => Data.speurSamenvoegen(id, naar.id));
    }
    const r = inschrijvingen.find(x => x.id === s.value);
    if (!confirm(`${Reunie.naam(p)} is ${regNaam(r)}, die zich heeft ingeschreven? Bij de foto's staat dan "doet mee" en ${Reunie.naam(p)} gaat uit deze lijst${comite && (p.adressen?.length || p.telefoon || p.notitie) ? ', met de contactgegevens (het logboek gaat mee naar de inschrijving)' : ''}.`)) { s.value = ''; return; }
    pOpen.delete(id);
    actie(s, () => Data.speurKoppel(id, r.id));
  });
  $('sp-personen').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, id = f.closest('.sp-details').dataset.id, knop = f.querySelector('button[type=submit]');
    if (!f.voornaam.value.trim()) return alert('Vul in elk geval een voornaam in.');
    const jaar = f.geboortejaar.value.trim();
    if (jaar && !/^(19|20)\d\d$/.test(jaar)) return alert('Vul een geboortejaar in, zoals 1985, of laat het leeg.');
    actie(knop, async () => {
      await Data.speurBewerkPersoon(id, { voornaam: f.voornaam.value, achternaam: f.achternaam.value, bijnaam: f.bijnaam.value,
        status: comite ? f.status.value : null, geboortejaar: jaar ? +jaar : 0 });
      if (comite) await Data.speurContact(id, { email: '', telefoon: f.telefoon.value, notitie: f.notitie.value });
    });
  });

  // Semicolons and a BOM, so Excel with Dutch settings opens it in columns (like the registrations).
  $('sp-csv').addEventListener('click', () => {
    const cel = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kop = ['Voornaam', 'Achternaam', 'Bijnaam', 'Geboortejaar', 'Status', 'Link door', 'Foto\'s', ...(comite ? ['E-mail', 'Telefoon', 'Notitie'] : [])];
    const regels = data.personen.filter(p => pFilter === 'alle' || pFilter === 'mee' || STATUS[pFilter][2](p)).map(p => [p.voornaam, p.achternaam, p.bijnaam,
      p.geboortejaar, STATUS[statusVan(p)][0], p.link_naam || '', waar(p.id).map(x => `${dossierNaam(x.d)} (${x.c.nr})`).join(', '),
      ...(comite ? [(p.adressen || []).filter(a => !a.terug_op).map(a => a.adres).join(', '), p.telefoon, p.notitie] : [])]);
    const csv = '﻿' + [kop, ...regels].map(rij => rij.map(cel).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `speurtocht-${new Date().toLocaleDateString('sv')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  return { laad, data: () => data };
})();
