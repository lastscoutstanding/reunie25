// Beheer > Speurtocht: dossiers (group photos), the circles on them, and (further down) the
// persons found and what the comité decides. Load after reunie.js, data.js and speurtocht.js;
// beheer.html calls SpeurBeheer.laad() when the tab opens.
const SpeurBeheer = (() => {
  const E = Reunie.esc;
  let data = null, urls = {}, gekozen = null, bezig = false;

  const datum = t => t ? new Date(t).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const dossierNaam = d => d.titel || 'Dossier zonder titel';
  const wat = d => [d.speltak, d.jaar].filter(Boolean).join(' · ');

  async function laad() {
    if (bezig) return;
    bezig = true;
    try {
      data = await Data.speurBeheer();
      const paden = data.dossiers.flatMap(d => [d.pad + '-klein.jpg', d.pad + '.jpg']);
      urls = paden.length ? { ...urls, ...await Data.fotoUrls(paden) } : urls;
      if (gekozen && !data.dossiers.some(d => d.id === gekozen)) gekozen = null;
      toonDossiers();
      if (gekozen && !editor) openEditor(gekozen);
    } catch (e) { $('sp-dossiers').innerHTML = `<p class="err">${E(e.message)}</p>`; }
    bezig = false;
  }

  // ---- dossiers ----------------------------------------------------------------

  function toonDossiers() {
    const benoemd = d => d.cirkels.filter(c => c.wie && !c.gemeld).length;
    $('sp-dossiers').innerHTML = data.dossiers.map(d => `<button type="button" class="sp-dossier${d.id === gekozen ? ' on' : ''}" data-dossier="${E(d.id)}">
        <img src="${E(urls[d.pad + '-klein.jpg'] || '')}" alt="" loading="lazy">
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
          <small class="muted">${E(wat(d))}${wat(d) ? ' · ' : ''}geüpload ${datum(d.aangemaakt)}${d.door ? ' door ' + E(d.door) : ''}</small></div>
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
    editor.k = Speur.kijker($('sp-foto'), { src: urls[d.pad + '.jpg'] || '', w: d.breedte, h: d.hoogte, onTik: nieuweCirkel, onZoom: () => editor?.k && teken() });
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
      if (!confirm(`"${dossierNaam(d)}" verwijderen, met ${editor.cirkels.length} cirkels${n ? ` (waarvan ${n} met een naam)` : ''}? De personen zelf blijven in de lijst staan. Dit kan niet ongedaan worden gemaakt.`)) return;
      clearTimeout(bewaarTimer); bewaarTimer = null;
      try { await Data.speurVerwijderDossier(d.id); } catch (err) { return alert('Dat lukte niet: ' + err.message); }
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

  return { laad };
})();
