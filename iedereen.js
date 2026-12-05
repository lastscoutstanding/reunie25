// Beheer > Iedereen: everyone we want to reach, in one list. Built here from three sources: the
// registrations (Data.inschrijvingen), the Speurtocht persons with their addresses (Data.speurBeheer;
// people from the comité's mailing list are persons too) and the contact log (Data.iedereen).
// Comité only. Load after reunie.js, data.js and speurtocht.js; beheer.html calls Iedereen.laad()
// when the tab opens. See _docs/iedereen.md.
const Iedereen = (() => {
  const E = Reunie.esc;
  let rijen = [], beslis = [], momenten = [], bezig = false, geladen = false;
  let tegel = 'alle', zoek = '', ook = '', nietRecent = false;
  const open = new Set();

  const SOORT = { uitnodiging: 'Uitnodiging', herinnering: 'Herinnering om in te schrijven', betaal: 'Betaalherinnering',
                  foto: 'Je staat op een foto', anders: 'Anders' };
  const ERBIJ = { ja: 'ja', misschien: 'misschien', nee: 'helaas niet' };
  const vandaag = () => new Date().toLocaleDateString('sv');
  const datum = d => d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const datumKort = d => d ? new Date(d.slice(0, 10) + 'T12:00').toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' }) : '';
  // Addresses as compared (like adres_norm in the schema): lower case, without a +tag.
  const norm = a => String(a || '').trim().toLowerCase().replace(/\+[^@]*@/, '@');
  const zelfdeNaam = (a, b) => Speur.norm(`${a.voornaam} ${a.achternaam || ''}`) === Speur.norm(`${b.voornaam} ${b.achternaam || ''}`);

  async function laad() {
    if (bezig) return;
    bezig = true;
    try {
      const [inschr, speur, log] = await Promise.all([Data.inschrijvingen(), Data.speurBeheer(), Data.iedereen()]);
      momenten = log.momenten;
      bouw(inschr, speur);
      geladen = true;
      toon();
    } catch (e) { $('ied-lijst').innerHTML = `<p class="err">${E(e.message)}</p>`; }
    bezig = false;
  }

  function bouw(inschr, speur) {
    // Photos per person or registration: the visible and concept dossiers they are named on.
    const sleutelNaarId = Object.fromEntries(speur.deelnemers.map(d => [d.id, d.deelnemer]));
    const fotos = {};
    for (const d of speur.dossiers) for (const c of d.cirkels) {
      if (!c.wie) continue;
      const k = c.wie.startsWith('d:') ? sleutelNaarId[c.wie] : c.wie;
      if (k) (fotos[k] ||= new Set()).add(d.id);
    }
    const log = {};
    for (const m of momenten) (log[m.wie] ||= []).push(m);
    rijen = [
      ...inschr.map(r => ({ key: r.id, soort: 'd', r, voornaam: r.voornaam, achternaam: r.achternaam, bijnaam: r.bijnaam,
        jaar: r.geboortejaar, adressen: [r.email], terug: [], fotos: fotos[r.id]?.size || 0, log: log[r.id] || [] })),
      ...speur.personen.map(p => ({ key: p.id, soort: 'p', p, voornaam: p.voornaam, achternaam: p.achternaam, bijnaam: p.bijnaam,
        jaar: p.geboortejaar, adressen: (p.adressen || []).filter(a => !a.terug_op).map(a => a.adres),
        terug: (p.adressen || []).filter(a => a.terug_op).map(a => a.adres), fotos: fotos[p.id]?.size || 0, log: log[p.id] || [] })),
    ].sort((a, b) => `${a.voornaam} ${a.achternaam || ''}`.localeCompare(`${b.voornaam} ${b.achternaam || ''}`, 'nl', { sensitivity: 'base' }));
    // To decide: someone signed up with an address of a person on the list. With the same name the
    // database links them itself at sign-up; these are the rest (often a parent's address).
    const nee = new Set(speur.nee.map(([a, b]) => a + '|' + b));
    const paar = (x, y) => [x, y].sort().join('|');
    beslis = [];
    for (const r of inschr) for (const p of speur.personen) {
      if (nee.has(paar(p.id.slice(2), r.id))) continue;
      if ((p.adressen || []).some(a => norm(a.adres) === norm(r.email))) beslis.push({ r, p, naam: zelfdeNaam(r, p) });
    }
  }

  // ---- what a row is ----
  const laatst = x => x.log.length ? x.log[x.log.length - 1].op : null;
  const gemaild = x => x.log.length > 0;
  const TEGELS = [
    ['alle', 'Iedereen', () => true],
    ['mee', 'Doet mee', x => x.soort === 'd'],
    ['gemaild', 'Gemaild, nog niet ingeschreven', x => x.soort === 'p' && gemaild(x) && x.adressen.length && x.p.status !== 'nee'],
    ['adres', 'Adres, nog niet gemaild', x => x.soort === 'p' && !gemaild(x) && x.adressen.length && x.p.status !== 'nee'],
    ['geen', 'Nog geen adres', x => x.soort === 'p' && !x.adressen.length && !x.terug.length && x.p.status !== 'nee'],
    ['foto', 'Staat op een foto', x => x.fotos > 0],
    ['terug', 'Mail kwam terug', x => x.terug.length > 0],
    ['nee', 'Wil niet meedoen', x => x.soort === 'p' && x.p.status === 'nee'],
  ];
  const OOK = {
    '': ['iedereen', () => true],
    foto: ['op een foto', x => x.fotos > 0],
    geenfoto: ['niet op een foto', x => !x.fotos],
    open: ['doet mee: ja, nog niet betaald', x => x.soort === 'd' && x.r.erbij === 'ja' && !x.r.betaald],
  };
  const veertien = () => new Date(Date.now() - 14 * 864e5).toLocaleDateString('sv');
  function gefilterd() {
    const q = Speur.norm(zoek), past = TEGELS.find(t => t[0] === tegel)[2];
    return rijen.filter(x => past(x) && OOK[ook][1](x)
      && (!nietRecent || !laatst(x) || laatst(x) < veertien())
      && (!q || Speur.norm(`${x.voornaam} ${x.bijnaam || ''} ${x.achternaam || ''} ${[...x.adressen, ...x.terug].join(' ')}`).includes(q)));
  }
  // The addresses to write to: bounced ones never; one person may have several (parents).
  const adressenVan = lijst => [...new Set(lijst.flatMap(x => x.adressen))];

  function labels(x) {
    const l = [];
    if (x.soort === 'd') {
      const r = x.r;
      l.push(['ok', `doet mee · ${ERBIJ[r.erbij] || r.erbij}${r.erbij === 'ja' ? (r.betaald ? ' · betaald' : ' · niet betaald') : ''}`]);
      if (r.geparkeerd) l.push(['wacht', 'geparkeerd']);
    } else {
      const p = x.p;
      if (p.status === 'nee') l.push(['grijs', 'wil niet meedoen']);
      if (p.status === 'onbereikbaar') l.push(['wacht', 'niet te bereiken']);
      if (!x.adressen.length && !x.terug.length) l.push(['leeg', 'nog geen adres']);
      if (x.terug.length) l.push(['rood', x.adressen.length ? `${x.terug.length} van ${x.terug.length + x.adressen.length} adressen terug` : 'mail kwam terug']);
      if (p.link_naam) l.push(['nieuw', `link onderweg (${p.link_naam})`]);
    }
    if (x.log.length) l.push(['blauw', `gemaild ${x.log.length}× · laatst ${datumKort(laatst(x))}`]);
    else if (x.soort === 'p' && x.adressen.length) l.push(['leeg', 'nog niet gemaild']);
    if (x.fotos) l.push(['foto', `📷 ${x.fotos} ${x.fotos === 1 ? 'foto' : "foto's"}`]);
    return l.map(([k, t]) => `<span class="ied-lb ${k}">${E(t)}</span>`).join('');
  }

  // ---- showing ----
  function toon() {
    if (!geladen) return;
    $('ied-beslis').innerHTML = beslis.length ? `<h3 style="margin:0 0 8px">Om te beslissen (${beslis.length})</h3>` + beslis.map(({ r, p, naam }) => `
      <div class="ied-beslis" data-p="${E(p.id)}" data-r="${E(r.id)}">
        <p style="margin:0 0 6px"><b>${E(Reunie.naam(r))}</b> schreef zich in met een adres dat bij <b>${E(Reunie.naam(p))}</b>${p.geboortejaar ? ` (${p.geboortejaar})` : ''} op de lijst hoort.
          ${naam ? 'Dezelfde naam, dus vast dezelfde persoon.' : 'Is dat dezelfde persoon, of bijvoorbeeld een ouder?'}</p>
        ${naam ? `<button class="btn" type="button" data-koppel>Ja, koppelen</button> <button class="linkbtn" type="button" data-ander>Nee, ander persoon</button>`
               : `<button class="btn" type="button" data-ander>Nee, ander persoon</button> <button class="linkbtn" type="button" data-koppel>Ja, koppelen</button>`}
      </div>`).join('') : '';
    const tel = Object.fromEntries(TEGELS.map(([k, , f]) => [k, rijen.filter(f).length]));
    $('ied-tegels').innerHTML = TEGELS.filter(([k]) => tel[k] || k === tegel || ['alle', 'mee', 'gemaild', 'geen', 'foto'].includes(k))
      .map(([k, label]) => `<button type="button" data-tegel="${k}" class="${k === tegel ? 'on' : ''}${k === 'terug' ? ' let-op' : ''}" aria-pressed="${k === tegel}"><span>${label}</span><strong>${tel[k]}</strong></button>`).join('');
    const lijst = gefilterd(), adressen = adressenVan(lijst);
    $('ied-kopieer').textContent = `Kopieer ${adressen.length} e-mailadres${adressen.length === 1 ? '' : 'sen'}`;
    $('ied-telling').textContent = `${lijst.length} ${lijst.length === 1 ? 'persoon' : 'personen'}, ${adressen.length} ${adressen.length === 1 ? 'adres' : 'adressen'}; adressen waarvan de mail terugkwam tellen niet mee.`;
    toonOngedaan();
    $('ied-lijst').innerHTML = lijst.map(x => `
      <div class="ied-rij${open.has(x.key) ? ' open' : ''}" data-key="${E(x.key)}">
        <div class="ied-naam"><button class="linkbtn" type="button" data-open aria-expanded="${open.has(x.key)}">${E(Reunie.naam(x))}</button>
          <small class="muted">${x.jaar || 'geboortejaar onbekend'}${x.adressen.length > 1 ? ` · ${x.adressen.length} adressen` : ''}</small></div>
        <div class="ied-labels">${labels(x)}</div>
        ${open.has(x.key) ? details(x) : ''}
      </div>`).join('') || '<p class="muted">Niemand gevonden.</p>';
  }

  function details(x) {
    const log = x.log.slice().reverse().map(m => `<li><span>${datum(m.op)}</span><span>${E(SOORT[m.soort] || m.soort)}${m.door ? ` <small class="muted">(${E(m.door)})</small>` : ''}
      <button class="linkbtn zacht" type="button" data-moment-weg="${E(m.id)}" title="Weghalen" aria-label="Weghalen">×</button></span></li>`).join('');
    const nieuwMoment = `<form class="ied-moment"><select name="soort">${Object.entries(SOORT).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
      <input type="date" name="op" value="${vandaag()}" required><button class="btn ghost" type="submit">+ Toevoegen</button></form>`;
    if (x.soort === 'd') return `<div class="ied-details"><div>
        <h4>E-mail</h4><p style="margin:0">${E(x.r.email)}</p>
        <p class="muted" style="font-size:14px">Ingeschreven op ${datum(x.r.sinds)}. Gegevens, erbij en betalen: tabblad Inschrijvingen.</p>
      </div><div><h4>Logboek</h4><ul class="ied-log">${log || '<li class="muted">Nog niets.</li>'}</ul>${nieuwMoment}</div></div>`;
    const p = x.p;
    const adres = (a, terug) => `<li>${terug ? `<s>${E(a)}</s> <small class="muted">kwam terug</small>` : E(a)}
      <button class="linkbtn zacht" type="button" data-adres="${E(a)}" data-actie="${terug ? 'niet_terug' : 'terug'}">${terug ? 'toch niet terug' : 'mail kwam terug'}</button>
      <button class="linkbtn zacht" type="button" data-adres="${E(a)}" data-actie="weg">weghalen</button></li>`;
    return `<div class="ied-details"><div>
        <h4>Adressen <small class="muted">🔒 alleen comité</small></h4>
        <ul class="ied-adressen">${[...x.adressen.map(a => adres(a, false)), ...x.terug.map(a => adres(a, true))].join('') || '<li class="muted">Geen adres.</li>'}</ul>
        <form class="ied-adres"><input type="email" name="adres" maxlength="200" placeholder="nieuw adres" aria-label="Nieuw adres"><button class="btn ghost" type="submit">+ Adres</button></form>
        <h4 style="margin-top:14px">Notitie <small class="muted">🔒 alleen comité</small></h4>
        <form class="ied-notitie"><textarea name="notitie" maxlength="2000" rows="2" placeholder="bijv. moeder is leiding bij de Bevers">${E(p.notitie || '')}</textarea>
          <button class="btn ghost" type="submit">Notitie opslaan</button></form>
      </div><div>
        <h4>Logboek</h4><ul class="ied-log">${log || '<li class="muted">Nog niets.</li>'}</ul>${nieuwMoment}
        <p class="muted" style="font-size:14px;margin:12px 0 6px">${p.bron === 'mail' ? `Uit het mailbestand (${datum(p.aangemaakt)}).` : `Uit de Speurtocht${p.door ? `, toegevoegd door ${E(p.door)}` : ''}.`}
          Naam, geboortejaar, status, samenvoegen en weghalen: <a href="#speurtocht" data-speur="${E(p.id)}">bij Speurtocht → Personen</a>.</p>
        <div class="acties" style="justify-content:flex-start">
          <select data-koppel-aan aria-label="Koppelen aan inschrijving"><option value="">Koppelen aan inschrijving…</option>${rijen.filter(y => y.soort === 'd')
            .map(y => `<option value="${E(y.key)}">${E(Reunie.naam(y))}</option>`).join('')}</select>
          <button class="btn ghost" type="button" data-nee>${p.status === 'nee' ? 'Toch niet "wil niet meedoen"' : 'Wil niet meedoen'}</button>
        </div>
      </div></div>`;
  }

  // ---- the "zet in het logboek" question, after copying, after the CSV, or on its own ----
  let wie = [];
  function vraag(kop, tekst, ja, nee) {
    wie = gefilterd().filter(x => x.adressen.length).map(x => x.key);
    if (!wie.length) return;
    $('ied-vraag-kop').textContent = kop;
    $('ied-vraag-tekst').textContent = tekst.replace('{n}', wie.length);
    $('ied-vraag-ja').textContent = ja;
    $('ied-vraag-nee').textContent = nee;
    $('ied-vraag').op.value = vandaag();
    if (tegel === 'mee' || ook === 'open') $('ied-vraag').soort.value = 'betaal';
    else if (tegel === 'gemaild') $('ied-vraag').soort.value = 'herinnering';
    else if (tegel === 'foto' || ook === 'foto') $('ied-vraag').soort.value = 'foto';
    $('ied-vraag').hidden = false;
    $('ied-vraag').scrollIntoView({ block: 'nearest' });
  }
  $('ied-vraag').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, knop = $('ied-vraag-ja');
    knop.disabled = true;
    try { await Data.contactMarkeer(wie, f.soort.value, f.op.value); f.hidden = true; await laad(); }
    catch (err) { alert('Dat lukte niet: ' + err.message); }
    knop.disabled = false;
  });
  $('ied-vraag-nee').addEventListener('click', () => { $('ied-vraag').hidden = true; });

  // The newest batch can be undone (all its rows at once).
  function toonOngedaan() {
    const nieuwste = momenten.filter(m => m.batch).sort((a, b) => b.aangemaakt.localeCompare(a.aangemaakt))[0];
    const n = nieuwste ? momenten.filter(m => m.batch === nieuwste.batch).length : 0;
    $('ied-ongedaan').innerHTML = nieuwste ? `Laatste markering: ${E((SOORT[nieuwste.soort] || nieuwste.soort).toLowerCase())} op ${datum(nieuwste.op)}, bij ${n} ${n === 1 ? 'persoon' : 'personen'}${nieuwste.door ? ` (${E(nieuwste.door)})` : ''}.
      <button class="linkbtn" type="button" data-batch="${E(nieuwste.batch)}" data-n="${n}">Ongedaan maken</button>` : '';
  }
  $('ied-ongedaan').addEventListener('click', async e => {
    const b = e.target.closest('button[data-batch]');
    if (!b || !confirm(`De laatste markering weghalen bij ${b.dataset.n} ${b.dataset.n === '1' ? 'persoon' : 'personen'}?`)) return;
    actie(b, () => Data.contactWeg({ batch: b.dataset.batch }));
  });

  // ---- events ----
  async function actie(knop, fn) {
    knop.disabled = true;
    try { await fn(); await laad(); }
    catch (err) { alert('Dat lukte niet: ' + err.message); knop.disabled = false; }
  }
  $('ied-tegels').addEventListener('click', e => {
    const b = e.target.closest('button[data-tegel]');
    if (!b) return;
    tegel = tegel === b.dataset.tegel ? 'alle' : b.dataset.tegel;
    $('ied-vraag').hidden = true;
    toon();
  });
  $('ied-zoek').addEventListener('input', e => { zoek = e.target.value; toon(); });
  $('ied-ook').addEventListener('change', e => { ook = e.target.value; $('ied-vraag').hidden = true; toon(); });
  $('ied-recent').addEventListener('change', e => { nietRecent = e.target.checked; $('ied-vraag').hidden = true; toon(); });

  $('ied-kopieer').addEventListener('click', async () => {
    const adressen = adressenVan(gefilterd());
    if (!adressen.length) return;
    try { await navigator.clipboard.writeText(adressen.join(', ')); }
    catch { prompt('Kopiëren lukte niet automatisch. Selecteer en kopieer:', adressen.join(', ')); }
    vraag(`✓ ${adressen.length} adressen gekopieerd`, 'Ga je deze mensen mailen? Zet het dan bij de {n} personen in het logboek:', 'Ja, zet in het logboek', 'Nee, alleen kopiëren');
  });
  $('ied-markeer').addEventListener('click', () =>
    vraag('Markeer als gemaild', 'Bij de {n} personen in deze selectie (met een adres) komt in het logboek:', 'Zet in het logboek', 'Annuleren'));
  // Semicolons and a BOM, so Excel with Dutch settings opens it in columns (like the registrations).
  $('ied-csv').addEventListener('click', () => {
    const lijst = gefilterd();
    const cel = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const kop = ['Voornaam', 'Achternaam', 'Geboortejaar', 'Doet mee', 'Erbij', 'Betaald op', 'E-mail', 'Mail kwam terug', "Foto's", 'Laatst gemaild', 'Logboek', 'Status', 'Notitie'];
    const regels = lijst.map(x => [x.voornaam, x.achternaam, x.jaar, x.soort === 'd' ? 'ja' : 'nee', x.soort === 'd' ? ERBIJ[x.r.erbij] : '',
      x.soort === 'd' ? x.r.betaald || '' : '', x.adressen.join(', '), x.terug.join(', '), x.fotos || '', laatst(x) || '',
      x.log.map(m => `${m.op} ${SOORT[m.soort] || m.soort}`).join(', '), x.soort === 'p' ? x.p.status : '', x.soort === 'p' ? x.p.notitie || '' : '']);
    const csv = '﻿' + [kop, ...regels].map(rij => rij.map(cel).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `reunie-iedereen-${vandaag()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    vraag(`✓ CSV gedownload (${lijst.length} ${lijst.length === 1 ? 'persoon' : 'personen'})`, 'Ga je deze mensen mailen? Zet het dan bij de {n} personen met een adres in het logboek:', 'Ja, zet in het logboek', 'Nee, alleen downloaden');
  });

  $('ied-beslis').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = b.closest('.ied-beslis'), { p, r } = k.dataset;
    if ('koppel' in b.dataset) return actie(b, () => Data.speurKoppel(p, r));
    if ('ander' in b.dataset) return actie(b, () => Data.speurNietDubbel(p, r));
  });

  $('ied-lijst').addEventListener('click', e => {
    const a = e.target.closest('a[data-speur]');
    if (a) { e.preventDefault(); return window.naarSpeurtocht?.(a.dataset.speur); }
    const b = e.target.closest('button');
    if (!b) return;
    const rij = b.closest('.ied-rij'), x = rijen.find(y => y.key === rij.dataset.key);
    if ('open' in b.dataset) { open.has(x.key) ? open.delete(x.key) : open.add(x.key); return toon(); }
    if (b.dataset.momentWeg) {
      if (!confirm('Deze regel uit het logboek halen?')) return;
      return actie(b, () => Data.contactWeg({ moment: b.dataset.momentWeg }));
    }
    if (b.dataset.adres) {
      if (b.dataset.actie === 'weg' && !confirm(`${b.dataset.adres} weghalen?`)) return;
      return actie(b, () => Data.adresZet(x.key, b.dataset.adres, b.dataset.actie));
    }
    if ('nee' in b.dataset) {
      const p = x.p;
      return actie(b, () => Data.speurBewerkPersoon(p.id, { voornaam: p.voornaam, achternaam: p.achternaam || '', bijnaam: p.bijnaam || '',
        geboortejaar: p.geboortejaar, status: p.status === 'nee' ? (x.log.length && x.adressen.length ? 'comite' : 'gezocht') : 'nee' }));
    }
  });
  $('ied-lijst').addEventListener('change', e => {
    const s = e.target.closest('select[data-koppel-aan]');
    if (!s || !s.value) return;
    const x = rijen.find(y => y.key === s.closest('.ied-rij').dataset.key), r = rijen.find(y => y.key === s.value);
    if (!confirm(`${Reunie.naam(x)} is ${Reunie.naam(r)}, die zich heeft ingeschreven? Foto's en logboek gaan mee naar de inschrijving; de adressen en de notitie gaan weg.`)) { s.value = ''; return; }
    open.delete(x.key); open.add(r.key);
    actie(s, () => Data.speurKoppel(x.key, r.key));
  });
  $('ied-lijst').addEventListener('submit', e => {
    e.preventDefault();
    const f = e.target, x = rijen.find(y => y.key === f.closest('.ied-rij').dataset.key), knop = f.querySelector('button');
    if (f.classList.contains('ied-moment')) return actie(knop, () => Data.contactMarkeer([x.key], f.soort.value, f.op.value));
    if (f.classList.contains('ied-adres')) {
      if (!f.adres.value.trim()) return;
      return actie(knop, () => Data.adresZet(x.key, f.adres.value, 'toevoegen'));
    }
    if (f.classList.contains('ied-notitie')) return actie(knop, () => Data.speurContact(x.key, { email: '', telefoon: x.p.telefoon || '', notitie: f.notitie.value }));
  });

  // From Speurtocht: open someone here.
  function toonPersoon(key) {
    open.add(key); tegel = 'alle'; zoek = ''; ook = ''; nietRecent = false;
    $('ied-zoek').value = ''; $('ied-ook').value = ''; $('ied-recent').checked = false;
    toon();
    document.querySelector(`.ied-rij[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' });
  }

  return { laad, toonPersoon, geladen: () => geladen };
})();
