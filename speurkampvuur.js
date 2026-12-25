// Kampvuur > Speurtocht: participants open a dossier (group photo), pick a numbered face and
// say who it is. Suggestions while typing come from who takes part and who was found before,
// so nobody ends up in the list twice. Load after reunie.js, data.js and speurtocht.js;
// kampvuur.html calls SpeurKampvuur.laad() when the tab opens.
const SpeurKampvuur = (() => {
  const E = Reunie.esc;
  let st = null, urls = {}, dossier = null, sel = null, k = null, cirkelsAan = true;
  let invoer = '', nieuwOpen = false, andersOpen = false, melding = null;
  let focus = null;   // 'd:<key>' from a link like #speurtocht~<key>: mark the photos this person is on

  const dossierNaam = d => d.titel || 'Groepsfoto';
  const wat = d => [d.speltak, d.jaar].filter(Boolean).join(' · ');
  const herkend = d => d.cirkels.filter(c => c.wie).length;
  const wieVan = wie => !wie ? null : wie.startsWith('p:') ? st.personen.find(p => p.id === wie) : st.deelnemers.find(p => p.id === wie);
  const naam = p => Reunie.naam(p) || 'iemand die meedoet';
  const periodeTekst = t => `${t.naam && t.naam !== t.speltak ? t.naam : t.speltak} ${Reunie.periode(t.van, t.tot)}`;

  async function laad({ houd = true } = {}) {
    try {
      st = await Data.speurtocht();
      // Always through Data: it keeps links for 50 minutes, and they only work for an hour.
      const paden = st.dossiers.flatMap(d => [...Speur.miniaturen(d), (d.beeld || d.pad) + '.jpg']);
      if (paden.length) urls = { ...urls, ...await Data.fotoUrls(paden) };
    } catch (e) { $('sk-dossiers').innerHTML = `<p class="err">${E(e.message)}</p>`; return; }
    toonOverzicht();
    // #speurtocht-<dossier>, optionally ~<key>: from "Gespot op …" on "Wie doen er mee?".
    const [, gevraagd, wie] = location.hash.match(/^#speurtocht(?:-([\w-]+?))?(?:~([\w-]+))?$/) || [];
    if (wie) { focus = 'd:' + wie; toonOverzicht(); }
    const id = gevraagd || (houd && dossier ? dossier.id : null);
    if (id && st.dossiers.some(d => d.id === id)) {
      // Arriving from such a link: pick that person's face (once, not on every reload).
      const c = wie && !(houd && dossier?.id === id) && st.dossiers.find(d => d.id === id).cirkels.find(x => x.wie === focus);
      open(id, { houdSel: houd, kies: c?.id, scroll: !!c });
    }
    else if (dossier) sluit();
  }

  function toonOverzicht() {
    const alle = new Set(st.dossiers.flatMap(d => d.cirkels.map(c => c.wie).filter(Boolean)));
    const mee = [...alle].filter(w => w.startsWith('d:')).length;
    const ik = st.deelnemers.find(p => p.ik)?.id;
    const f = focus && focus !== ik ? wieVan(focus) : null, wieNaam = f ? f.voornaam || f.bijnaam || '' : '';
    $('sk-dossiers').innerHTML = st.dossiers.map(d => {
      const n = herkend(d), t = d.cirkels.length;
      const jij = ik && d.cirkels.some(c => c.wie === ik), hij = f && d.cirkels.some(c => c.wie === focus);
      const op = [jij && '📸 jij ook!', hij && (wieNaam ? `📸 ${wieNaam} ook` : '📸 staat erop')].filter(Boolean).join(' · ');
      return `<button type="button" class="sp-dossier${dossier?.id === d.id ? ' on' : ''}" data-dossier="${E(d.id)}">
        <img src="${E(Speur.miniatuur(d, urls))}" alt="" loading="lazy">
        <span class="t">${E(dossierNaam(d))}</span>
        <span class="muted">${E(wat(d)) || '&nbsp;'}</span>
        <span class="sk-balk" aria-hidden="true"><span style="width:${t ? Math.round(n / t * 100) : 0}%"></span></span>
        <small class="muted">${n} van ${t} herkend${n === t && t ? ' 🎉' : ''}</small>${op ? `<small class="sk-jij">${E(op)}</small>` : ''}
      </button>`;
    }).join('') || '<p class="muted">Er staan nog geen groepsfoto\'s klaar.</p>';
    $('sk-totaal').textContent = alle.size ? `Samen al ${alle.size} ${alle.size === 1 ? 'persoon' : 'mensen'} gevonden, van wie ${mee} ${mee === 1 ? 'meedoet' : 'meedoen'}.` : '';
  }

  $('sk-dossiers').addEventListener('click', e => {
    const b = e.target.closest('button[data-dossier]');
    if (b) open(b.dataset.dossier, { scroll: true });
  });

  // ---- one dossier ---------------------------------------------------------------

  function open(id, { houdSel = false, scroll = false, kies = null } = {}) {
    const nieuw = dossier?.id !== id;
    dossier = st.dossiers.find(d => d.id === id);
    if (nieuw || !houdSel || !dossier.cirkels.some(c => c.id === sel)) {
      sel = (dossier.cirkels.find(c => !c.wie && !c.gemeld) || dossier.cirkels[0])?.id || null;
      invoer = ''; nieuwOpen = andersOpen = false; melding = null;
    }
    if (kies) { sel = kies; invoer = ''; nieuwOpen = andersOpen = false; melding = null; }
    history.replaceState(null, '', '#speurtocht-' + id);
    toonOverzicht();
    const el = $('sk-dossier');
    el.hidden = false;
    if (nieuw || !k) {
      el.innerHTML = `<div class="sp-kop">
          <div><small class="muted">${E(wat(dossier))}</small><h2 style="margin:0">${E(dossierNaam(dossier))} <small class="muted" style="font-size:15px;font-weight:400" id="sk-telling"></small></h2></div>
          <div class="acties" style="margin:0">
            <button class="btn ghost" type="button" id="sk-naarlijst">Namenlijst ↓</button>
            <button class="btn ghost" type="button" id="sk-cirkels">${cirkelsAan ? 'Nummers verbergen' : 'Nummers tonen'}</button>
            <button class="btn ghost" type="button" id="sk-heel">Hele foto</button>
          </div>
        </div>
        <div id="sk-foto"></div>
        <p class="muted sp-uitleg">Tik op een nummer. Inzoomen: twee vingers, Ctrl + scrollwiel of dubbelklik; slepen om te schuiven.</p>
        <div class="card sk-paneel">
          <div class="sk-loep-kol">
            <svg id="sk-loep" class="sk-loep" viewBox="0 0 10 10" aria-hidden="true"><image href="${E(urls[(dossier.beeld || dossier.pad) + '.jpg'] || '')}" width="${dossier.breedte}" height="${dossier.hoogte}" preserveAspectRatio="none"/></svg>
            <div class="sk-pijlen"><button class="btn ghost" type="button" id="sk-vorige" aria-label="Vorige">‹</button><button class="btn ghost" type="button" id="sk-volgende" aria-label="Volgende">›</button></div>
          </div>
          <div id="sk-naam" aria-live="polite"></div>
        </div>
        <div class="card sk-lijst" id="sk-lijst"></div>`;
      const pad = (dossier.beeld || dossier.pad) + '.jpg';
      k = Speur.kijker($('sk-foto'), { src: urls[pad] || '', pad, w: dossier.breedte, h: dossier.hoogte, onTik: tik, onZoom: () => k && tekenLaag(),
        onSrc: url => { urls[pad] = url; $('sk-loep')?.querySelector('image').setAttribute('href', url); } });
    }
    $('sk-telling').textContent = `· ${herkend(dossier)} van ${dossier.cirkels.length} herkend`;
    tekenLaag(); toonNaam();
    if (scroll) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function sluit() { dossier = null; k = null; $('sk-dossier').hidden = true; $('sk-dossier').innerHTML = ''; history.replaceState(null, '', '#speurtocht'); }

  // Number badges above the heads, so the faces stay free; the chosen face gets a thin ring.
  function tekenLaag() {
    if (!k || !dossier) return;
    const s = k.perPixel();
    k.laag.innerHTML = !cirkelsAan ? '' : dossier.cirkels.map(c => {
      const { x, y, r } = Speur.px(c, dossier), b = Speur.badge(r, s), by = Math.max(b, y - r - b * 1.2), on = c.id === sel;
      return `<g class="sk-c${on ? ' sel' : ''}${c.wie ? ' benoemd' : ''}${c.gemeld ? ' gemeld' : ''}" data-cirkel="${E(c.id)}">
        ${on ? `<circle class="ring" cx="${x}" cy="${y}" r="${r * 1.08}" vector-effect="non-scaling-stroke"/>` : ''}
        <circle class="nr" cx="${x}" cy="${by}" r="${b}" vector-effect="non-scaling-stroke"/>
        <text x="${x}" y="${by + b * 0.36}" text-anchor="middle" style="font-size:${b * 1.05}px">${c.nr}</text>
        <circle class="raak" cx="${x}" cy="${by}" r="${b * 1.6}"/>
      </g>`;
    }).join('');
  }

  // A tap on a badge, or on (or near) a face, picks that circle.
  function tik(p, target) {
    const g = target.closest?.('[data-cirkel]');
    if (g) return kies(g.dataset.cirkel);
    let beste = null, afstand = Infinity;
    for (const c of dossier.cirkels) {
      const { x, y, r } = Speur.px(c, dossier), d = Math.hypot(p.x - x, p.y - y) / r;
      if (d < 1.4 && d < afstand) { beste = c; afstand = d; }
    }
    if (beste) kies(beste.id);
  }

  function kies(id) {
    sel = id; invoer = ''; nieuwOpen = andersOpen = false; melding = null;
    tekenLaag(); toonNaam();
  }
  function stap(n) {
    const lijst = dossier.cirkels, i = lijst.findIndex(c => c.id === sel);
    if (lijst.length) kies(lijst[(i + n + lijst.length) % lijst.length].id);
  }

  // ---- the name panel --------------------------------------------------------------

  // Others the dossier's speltak and year fit: they come first in the suggestions.
  const pastBij = p => !!p.takken?.some(t => (!dossier.speltak || t.speltak === dossier.speltak)
    && (!dossier.jaar || (t.van <= dossier.jaar && (t.tot ?? Reunie.NU) >= dossier.jaar)));
  const kandidaten = () => [...st.deelnemers.map(p => ({ ...p, soort: 'd' })), ...st.personen.map(p => ({ ...p, soort: 'p' }))]
    .filter(p => p.voornaam || p.bijnaam || p.achternaam);
  function waarOok(wie) {
    return st.dossiers.flatMap(d => d.cirkels.filter(c => c.wie === wie && !(d.id === dossier.id && c.id === sel)).map(c => ({ d, c })));
  }
  function uitleg(p) {
    if (p.soort === 'd') {
      const t = (p.takken || []).filter(t => !dossier.speltak || t.speltak === dossier.speltak).slice(0, 2);
      return ['doet mee', ...t.map(periodeTekst)].join(' · ');
    }
    const ook = waarOok(p.id);
    return ['gevonden', ook.length ? 'ook op ' + E(dossierNaam(ook[0].d)) : ''].filter(Boolean).join(' · ');
  }
  // "zaten in 2008 bij de Scouts", "waren in 2008 bestuur of vrijwilliger", "waren er in 2008 bij".
  function bijDeFoto() {
    const { speltak, jaar } = dossier, inJaar = jaar ? `in ${jaar} ` : '';
    if (!speltak) return `waren er ${inJaar}bij`;
    return Reunie.isRol(speltak) ? `waren ${inJaar}bestuur of vrijwilliger` : `zaten ${inJaar}bij de ${speltak}`;
  }
  function splits(tekst) {
    const [voornaam = '', ...rest] = tekst.trim().split(/\s+/);
    return { voornaam, achternaam: rest.join(' ') };
  }
  const lijkenOp = nieuw => kandidaten().filter(p => Speur.lijktOp(nieuw, p)).slice(0, 3);
  function suggesties() {
    const q = invoer.trim();
    let lijst;
    if (q) {
      lijst = Speur.zoek(q, kandidaten(), 30);
      lijst = [...lijst.filter(pastBij), ...lijst.filter(p => !pastBij(p))].slice(0, 7);
    } else {
      lijst = (dossier.speltak || dossier.jaar) ? kandidaten().filter(p => p.soort === 'd' && pastBij(p) && !p.ik).slice(0, 6) : [];
    }
    const rijen = lijst.map(p => `<button type="button" class="sk-sug" data-wie="${E(p.id)}">${E(naam(p))}${p.ik ? ' <span class="pill jij">jij</span>' : ''}
        <small class="muted">${uitleg(p)}</small></button>`).join('');
    const kop = !lijst.length ? '' : `<p class="muted sk-sugkop">${q ? 'Bedoel je een van deze scouts?'
      : `Is het misschien een van hen? Ze doen mee en ${E(bijDeFoto())}.`}</p>`;
    // A full name is saved right away; with only a first name the form asks for the rest.
    const actie = splits(q).achternaam ? (lijst.length ? 'Nee, opslaan als' : 'Opslaan') : (lijst.length ? 'Nee, verder met' : 'Verder met');
    const nieuw = q ? `<button type="button" class="sk-sug nieuw" id="sk-nieuw">${actie}: ${E(q)}</button>` : '';
    return kop + rijen + nieuw;
  }

  function statusLabel(p) {
    if (p.soort === 'd' || p.id.startsWith('d:')) return `<span class="pill ok">doet mee ✓</span>${p.ik ? ' <span class="pill jij">dat ben jij!</span>' : ''}`;
    if (p.status === 'comite') return '<span class="pill">het comité heeft contact</span>';
    if (p.status === 'link') return p.link_eigen
      ? `<span class="pill nieuw">jij stuurt de link</span> <button class="linkbtn" type="button" data-link="uit" title="Dan kan iemand anders het oppakken">Lukt toch niet</button>`
      : `<span class="pill">${E(p.link_naam || 'iemand')} stuurt de link</span>`;
    return `<span class="pill wacht">gezocht</span> <button class="btn" type="button" data-link="aan">Ik stuur de link door</button>`;
  }

  // Everyone on this photo by number, so you can find a name without going through all the faces.
  function toonLijst() {
    const rijen = [...dossier.cirkels].sort((a, b) => a.nr - b.nr).map(c => {
      const p = c.gemeld ? null : wieVan(c.wie);
      const tekst = c.gemeld ? '<span class="muted">wordt nagekeken</span>'
        : p ? E(naam(p)) + (p.ik ? ' <span class="pill jij">jij</span>' : '') : '<span class="muted">wie is dit?</span>';
      return `<li><button type="button" data-rij="${E(c.id)}"${c.id === sel ? ' class="on" aria-current="true"' : ''}><b class="${p ? 'benoemd' : c.gemeld ? 'gemeld' : ''}">${c.nr}</b><span>${tekst}</span></button></li>`;
    }).join('');
    $('sk-lijst').hidden = $('sk-naarlijst').hidden = !rijen;
    $('sk-lijst').innerHTML = `<h3>Wie staan erop?</h3><ul>${rijen}</ul>`;
  }

  function toonNaam() {
    toonLijst();
    const el = $('sk-naam'), c = dossier.cirkels.find(x => x.id === sel);
    if (!c) { el.innerHTML = '<p class="muted">Op deze foto staan nog geen nummers.</p>'; return; }
    const { x, y, r } = Speur.px(c, dossier);
    // Magnifier follows the circle closely: a small margin so hair and chin stay in view
    const m = r * 1.1;
    $('sk-loep').setAttribute('viewBox', `${x - m} ${y - m} ${m * 2} ${m * 2}`);
    const kop = `<div class="sk-nrkop"><span class="vlag" style="margin:0">${c.nr}</span> <small class="muted">van ${dossier.cirkels.length}</small></div>`;
    const bericht = melding ? `<p class="note ok" style="margin:8px 0 0">${melding}</p>` : '';
    if (c.gemeld) { el.innerHTML = kop + '<p style="margin:6px 0 0">Bij dit gezicht is iets gemeld. Het comité kijkt ernaar.</p>' + bericht; return; }
    const p = wieVan(c.wie);
    if (p && !andersOpen) {
      const ook = waarOok(c.wie);
      el.innerHTML = kop + `<p class="sk-wie">${E(naam(p))}</p><div class="sk-status">${statusLabel(p)}</div>`
        + (p.status === 'gezocht' && !p.id.startsWith('d:') ? '<p class="muted sk-klein">Nog contact met hem of haar? Stuur de link naar deze site door. Dan weet de rest dat jij het oppakt.</p>' : '')
        + (ook.length ? `<p class="muted sk-klein">Staat ook op: ${ook.map(({ d, c: o }) => `<button class="linkbtn" type="button" data-naar="${E(d.id)}|${E(o.id)}">${E(dossierNaam(d))} (${o.nr})</button>`).join(', ')}</p>` : '')
        + bericht
        + `<p class="sk-klein sk-acties">${c.eigen ? '<button class="linkbtn" type="button" data-wis>Toch niet: naam weghalen</button>'
            : c.voorstel ? '<span class="muted">Je stelde een andere naam voor; het comité kijkt ernaar.</span> <button class="linkbtn" type="button" data-wis>Intrekken</button>'
            : '<button class="linkbtn" type="button" data-anders>Klopt niet? Geef de goede naam</button>'}
          · <button class="linkbtn" type="button" data-meld>Sta jij hierop en wil je dat niet? Meld het</button></p>`;
      return;
    }
    el.innerHTML = kop + (andersOpen ? `<p class="sk-klein" style="margin:4px 0">Nu: <b>${E(naam(p))}</b>. Wie is het volgens jou? Het comité kijkt ernaar.</p>` : '')
      + `<label class="sk-label" for="sk-invoer">${andersOpen ? 'De goede naam' : 'Wie is dit?'}</label>
      <input id="sk-invoer" autocomplete="off" placeholder="Typ een naam" value="${E(invoer)}" maxlength="80">
      <div class="sk-sugs" id="sk-sugs">${suggesties()}</div>
      <div id="sk-nieuwform"></div>
      <p class="err" id="sk-fout" hidden></p>
      <p class="muted sk-klein"${!andersOpen && invoer.trim() ? ' hidden' : ''} id="sk-tip">${andersOpen ? '<button class="linkbtn" type="button" data-terug>Annuleren</button>' : 'Geen idee? Ga met de pijltjes naar de volgende.'}</p>` + bericht;
    if (nieuwOpen) toonNieuwForm();
  }

  // A new person: first name required, the rest optional. A close match first asks "bedoel je…?".
  function toonNieuwForm(twijfel = []) {
    const { voornaam: vn, achternaam: an } = splits(invoer);
    $('sk-sugs').hidden = true;
    $('sk-nieuwform').innerHTML = `<form class="sk-nieuw" id="sk-nform" novalidate>
        <p class="sk-klein" style="margin:0 0 6px">Iemand die nog niet in de lijst staat:</p>
        <div class="sk-velden">
          <label>Voornaam<input name="voornaam" maxlength="60" value="${E(vn)}" required></label>
          <label>Achternaam <span class="muted" style="font-weight:400">(als je die weet)</span><input name="achternaam" maxlength="80" value="${E(an)}"></label>
          <label>Bijnaam <span class="muted" style="font-weight:400">(optioneel)</span><input name="bijnaam" maxlength="40"></label>
        </div>
        ${twijfel.length ? `<div class="note" style="margin-top:8px">Bedoel je misschien ${twijfel.map(p => `<button class="linkbtn" type="button" data-wie="${E(p.id)}">${E(naam(p))}</button>`).join(' of ')}? Zo niet, sla dan nog een keer op.</div>` : ''}
        <div class="acties" style="justify-content:flex-start"><button class="btn" type="submit" data-zeker="${twijfel.length ? 1 : ''}">Opslaan</button><button class="btn ghost" type="button" data-terug>Terug</button></div>
      </form>`;
    $('sk-nform').voornaam.focus();
  }

  async function doe(fn, { herlaad = true } = {}) {
    try { await fn(); if (herlaad) await laad(); return true; }
    catch (err) { const f = $('sk-fout'); if (f) { f.textContent = err.message; f.hidden = false; } else alert(err.message); return false; }
  }

  async function noem(arg) {
    const c = sel;
    const gelukt = await doe(async () => {
      const uit = await Data.speurNoem(c, arg);
      melding = uit === 'voorstel' ? 'Dank je! Iemand anders had hier al een naam gezet. Het comité kijkt welke klopt.'
        : uit === 'al' ? 'Die naam stond er al. Dank je!' : 'Dank je! 👍';
      invoer = ''; nieuwOpen = andersOpen = false;
    });
    if (gelukt) toonNaam();      // laad() kept the selection; the thanks shows there
  }

  const paneel = () => $('sk-dossier');
  document.addEventListener('input', e => {
    if (e.target.id !== 'sk-invoer') return;
    invoer = e.target.value; nieuwOpen = false;
    $('sk-sugs').hidden = false; $('sk-sugs').innerHTML = suggesties(); $('sk-nieuwform').innerHTML = '';
    if (!andersOpen) $('sk-tip').hidden = !!invoer.trim();
    $('sk-fout').hidden = true;
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'sk-invoer' && e.key === 'Enter') {
      e.preventDefault();
      // Enter goes to the first suggestion (Enter again picks it), or to the save button.
      const knoppen = [...$('sk-sugs').querySelectorAll('.sk-sug')];
      if (knoppen.length === 1) knoppen[0].click(); else knoppen[0]?.focus();
    }
    if (!dossier || $('sk-dossier').hidden || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight') stap(1);
    if (e.key === 'ArrowLeft') stap(-1);
  });
  document.addEventListener('click', e => {
    if (!paneel()?.contains(e.target)) return;
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'sk-vorige') return stap(-1);
    if (b.id === 'sk-volgende') return stap(1);
    if (b.id === 'sk-heel') return k.heel();
    if (b.id === 'sk-naarlijst') return $('sk-lijst').scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (b.dataset.rij) {
      const id = b.dataset.rij;
      k.heel(); kies(id);        // whole photo, so the ring is always in view
      $('sk-lijst').querySelector('button.on')?.focus({ preventScroll: true });
      return $('sk-dossier').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    if (b.id === 'sk-cirkels') { cirkelsAan = !cirkelsAan; b.textContent = cirkelsAan ? 'Nummers verbergen' : 'Nummers tonen'; return tekenLaag(); }
    if (b.id === 'sk-nieuw') {
      const nieuw = splits(invoer), twijfel = lijkenOp(nieuw);
      if (!nieuw.achternaam || twijfel.length) { nieuwOpen = true; return toonNieuwForm(nieuw.achternaam ? twijfel : []); }
      b.disabled = true;         // no double save on a double tap
      return noem({ nieuw: { ...nieuw, bijnaam: '' } }).finally(() => { b.disabled = false; });
    }
    if (b.dataset.wie) return noem({ wie: b.dataset.wie });
    if ('terug' in b.dataset) { nieuwOpen = andersOpen = false; invoer = ''; return toonNaam(); }
    if ('anders' in b.dataset) { andersOpen = true; melding = null; toonNaam(); return $('sk-invoer').focus(); }
    if ('wis' in b.dataset) { melding = null; return doe(() => Data.speurWisNaam(sel)); }
    if (b.dataset.link) {
      const p = wieVan(dossier.cirkels.find(c => c.id === sel)?.wie);
      melding = b.dataset.link === 'aan' ? 'Top! Nu weet iedereen dat jij hem of haar de link stuurt. Lukt het niet, klik dan op "Lukt toch niet".' : null;
      return doe(() => Data.speurLink(p.id, b.dataset.link === 'aan'));
    }
    if ('meld' in b.dataset) {
      const reden = prompt('Wat is er mis? Bijvoorbeeld: "dat ben ik, haal mijn naam weg" of "dit is iemand anders". Alleen het comité leest dit. De naam is meteen niet meer te zien.');
      if (reden === null) return;
      melding = 'Dank je. De naam is weg tot het comité ernaar heeft gekeken.';
      return doe(() => Data.speurMeld(sel, reden));
    }
    if (b.dataset.naar) {
      const [d, c] = b.dataset.naar.split('|');
      if (d !== dossier.id) open(d, { scroll: true });
      return kies(c);
    }
  });
  document.addEventListener('submit', e => {
    if (e.target.id !== 'sk-nform') return;
    e.preventDefault();
    const f = e.target, nieuw = { voornaam: f.voornaam.value.trim(), achternaam: f.achternaam.value.trim(), bijnaam: f.bijnaam.value.trim() };
    if (!nieuw.voornaam) { $('sk-fout').textContent = 'Vul in elk geval een voornaam in.'; $('sk-fout').hidden = false; return; }
    if (!e.submitter?.dataset.zeker) {
      const twijfel = lijkenOp(nieuw);
      if (twijfel.length) { invoer = [nieuw.voornaam, nieuw.achternaam].join(' '); return toonNieuwForm(twijfel); }
    }
    noem({ nieuw });
  });

  return { laad };
})();
