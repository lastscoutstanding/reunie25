// Beheer > Iedereen: everyone we want to reach, in one list. Built here from three sources: the
// registrations (Data.inschrijvingen), the Speurtocht persons with their addresses (Data.speurBeheer;
// people from the comité's mailing list are persons too) and the contact log (Data.iedereen).
// Comité only. Each person opens as the shared card (persoonkaart.js), with the faces from
// SpeurBeheer. Load after reunie.js, data.js, speurtocht.js, speurbeheer.js and persoonkaart.js;
// beheer.html calls Iedereen.laad() when the tab opens. See _docs/iedereen.md.
const Iedereen = (() => {
  const E = Reunie.esc;
  let rijen = [], beslis = [], momenten = [], gebeurt = {}, notities = {}, sleutels = {}, bezig = false, geladen = false;
  let tegel = 'alle', zoek = '', ook = '', nietRecent = false, langer = false;
  const open = new Set();

  const SOORT = Persoonkaart.SOORT;
  const ERBIJ = { ja: 'ja', misschien: 'misschien', nee: 'helaas niet' };
  const takTekst = t => `${t.rol === 'leiding' && !Reunie.isRol(t.speltak) ? 'leiding ' : ''}${t.naam && t.naam !== t.speltak ? `${t.naam} (${t.speltak})` : t.speltak} ${Reunie.periode(t.van, t.tot)}`;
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
      // SpeurBeheer too: its faces go on the cards (it ignores this when it is already loading).
      const [inschr, speur, log] = await Promise.all([Data.inschrijvingen(), Data.speurBeheer(), Data.iedereen(), SpeurBeheer.laad()]);
      momenten = log.momenten;
      gebeurt = {};
      notities = log.notities || {};
      for (const e of log.gebeurtenissen || []) (gebeurt[e.wie] ||= []).push(e);
      bouw(inschr, speur);
      geladen = true;
      toon(false);
    } catch (e) { $('ied-lijst').innerHTML = `<p class="err">${E(e.message)}</p>`; }
    bezig = false;
  }

  function bouw(inschr, speur) {
    // Photos per person or registration: the visible and concept dossiers they are named on.
    const sleutelNaarId = Object.fromEntries(speur.deelnemers.map(d => [d.id, d.deelnemer]));
    sleutels = Object.fromEntries(speur.deelnemers.map(d => [d.deelnemer, d.id]));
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
        jaar: r.geboortejaar, adressen: [r.email], terug: [], fotos: fotos[r.id]?.size || 0, log: log[r.id] || [], notitie: notities[r.id] || '' })),
      ...speur.personen.map(p => ({ key: p.id, soort: 'p', p, voornaam: p.voornaam, achternaam: p.achternaam, bijnaam: p.bijnaam,
        jaar: p.geboortejaar, adressen: (p.adressen || []).filter(a => !a.terug_op).map(a => a.adres),
        terug: (p.adressen || []).filter(a => a.terug_op).map(a => a.adres), fotos: fotos[p.id]?.size || 0, log: log[p.id] || [], notitie: p.notitie || '' })),
    ];
    // To decide: someone signed up with an address of a person on the list. With the same name the
    // database links them itself at sign-up; these are the rest (often a parent's address).
    // And (since 6 December 2026, before at Speurtocht > Beslissen) a registration whose name looks
    // like someone on the list, without a known address.
    const nee = new Set(speur.nee.map(([a, b]) => a + '|' + b));
    const paar = (x, y) => [x, y].sort().join('|');
    beslis = [];
    for (const r of inschr) for (const p of speur.personen) {
      if (nee.has(paar(p.id.slice(2), r.id))) continue;
      if ((p.adressen || []).some(a => norm(a.adres) === norm(r.email))) beslis.push({ r, p, naam: zelfdeNaam(r, p) });
      else if (p.bron !== 'uitgeschreven' && Speur.lijktOp(p, r, { streng: true })
               && !(p.geboortejaar && r.geboortejaar && Math.abs(p.geboortejaar - r.geboortejaar) > 1)) beslis.push({ r, p, lijkt: true });
    }
  }

  // ---- what a row is ----
  // Mails only: a link passed on is in the log too, but is no mail.
  const mails = x => x.log.filter(m => m.soort !== 'link');
  const laatst = x => { const m = mails(x); return m.length ? m[m.length - 1].op : null; };
  const gemaild = x => mails(x).length > 0;
  const p = (x, f) => x.soort === 'p' && f(x.p);
  const d = (x, f) => x.soort === 'd' && f(x.r);
  // "Ja" for more than 7 days (erbij_sinds is set at sign-up and on every change): ready for a payment reminder.
  const langerJa = x => x.r.erbij_sinds && Date.now() - new Date(x.r.erbij_sinds + 'T00:00') >= 7 * 864e5;
  // Two groups: who, and how far we got with those not signed up. [key, label, test, always shown]
  const TEGELS = [
    ['alle', 'Iedereen', () => true, 1],
    ['mee', 'Doet mee', x => x.soort === 'd', 1],
    ['lijst', 'Op de lijst, nog niet ingeschreven', x => x.soort === 'p', 1],
    ['foto', 'Staat op een foto', x => x.fotos > 0, 1],
    ['notitie', 'Met notitie', x => !!x.notitie.trim(), 1],
    ['ja', 'Erbij: ja', x => d(x, r => r.erbij === 'ja'), 1],
    ['misschien', 'Misschien', x => d(x, r => r.erbij === 'misschien'), 1],
    ['helaas', 'Helaas niet', x => d(x, r => r.erbij === 'nee'), 1],
    ['open', 'Ja, nog niet betaald', x => d(x, r => r.erbij === 'ja' && !r.betaald), 1],
    ['betaald', 'Betaald', x => d(x, r => !!r.betaald), 1],
    ['geen', 'Nog geen adres', x => p(x, q => q.status !== 'nee') && !x.adressen.length && !x.terug.length, 1],
    ['adres', 'Adres, nog niet gemaild', x => p(x, q => q.status !== 'nee') && !gemaild(x) && x.adressen.length, 0],
    ['gemaild', 'Gemaild, nog niet ingeschreven', x => p(x, q => q.status !== 'nee') && gemaild(x) && x.adressen.length, 1],
    ['link', 'Link onderweg', x => p(x, Persoonkaart.linkOnderweg), 0],
    ['terug', 'Mail kwam terug', x => x.terug.length > 0, 0],
    ['onbereikbaar', 'Niet te bereiken', x => p(x, q => q.status === 'onbereikbaar'), 0],
    ['nee', 'Wil niet meedoen', x => p(x, q => q.status === 'nee'), 0],
  ];
  const WIE = ['alle', 'mee', 'lijst', 'foto', 'notitie'], MEE = ['ja', 'misschien', 'helaas', 'open', 'betaald'];
  const OOK = {
    '': ['iedereen', () => true],
    foto: ['op een foto', x => x.fotos > 0],
    geenfoto: ['niet op een foto', x => !x.fotos],
  };
  const veertien = () => new Date(Date.now() - 14 * 864e5).toLocaleDateString('sv');
  // When someone came onto the list: sign-up date, or when the person was added (imported, found, unsubscribed).
  const wanneer = x => x.soort === 'd' ? (x.r.sinds ? +new Date(x.r.sinds + 'T00:00') : 0) : (x.p.aangemaakt ? +new Date(x.p.aangemaakt) : 0);
  // "nieuw" = the last 7 days; not for the import of the mail file (all on one day) or someone who unsubscribed.
  const isNieuw = x => (x.soort === 'd' || x.p.bron === 'speurtocht') && wanneer(x) && Date.now() - wanneer(x) < 7 * 864e5;
  // Sorting, as on Inschrijvingen; ties: first name. "van Dijk" under D (lower-case words in front are skipped).
  const naamVgl = (a, b) => a.localeCompare(b, 'nl', { sensitivity: 'base' });
  const opNaam = (a, b) => naamVgl(`${a.voornaam} ${a.achternaam || ''}`, `${b.voornaam} ${b.achternaam || ''}`);
  const zonderVoorvoegsel = n => (n || '').replace(/^(?:(?:[a-z']+)\s+)+(?=\S)/, '');
  const SORTEER = {
    voornaam: opNaam,
    achternaam: (a, b) => naamVgl(`${zonderVoorvoegsel(a.achternaam)} ${a.voornaam}`, `${zonderVoorvoegsel(b.achternaam)} ${b.voornaam}`),
    nieuw: (a, b) => wanneer(b) - wanneer(a) || opNaam(a, b),
  };
  let sorteer = 'voornaam';
  try { const s = localStorage.getItem('reunie25.iedereen.sorteer'); if (SORTEER[s]) sorteer = s; } catch {}
  $('ied-sorteer').value = sorteer;
  $('ied-sorteer').addEventListener('change', e => {
    sorteer = SORTEER[e.target.value] ? e.target.value : 'voornaam';
    try { localStorage.setItem('reunie25.iedereen.sorteer', sorteer); } catch {}
    toon();
  });

  function gefilterd() {
    const q = Speur.norm(zoek), past = TEGELS.find(t => t[0] === tegel)[2];
    return rijen.slice().sort(SORTEER[sorteer]).filter(x => past(x) && OOK[ook][1](x) && (tegel !== 'open' || !langer || langerJa(x))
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
      if (p.bron === 'uitgeschreven') l.push(['leeg', 'heeft zichzelf uitgeschreven']);
      if (p.status === 'onbereikbaar') l.push(['wacht', 'niet te bereiken']);
      if (!x.adressen.length && !x.terug.length && p.status !== 'nee') l.push(['leeg', 'nog geen adres']);
      if (x.terug.length) l.push(['rood', x.adressen.length ? `${x.terug.length} van ${x.terug.length + x.adressen.length} adressen terug` : 'mail kwam terug']);
      if (Persoonkaart.linkOnderweg(p)) l.push(['nieuw', `link onderweg · ${p.link_naam}`]);
      else if (p.status === 'comite' && !gemaild(x)) l.push(['ok', 'comité heeft contact']);
    }
    if (gemaild(x)) l.push(['blauw', `gemaild ${mails(x).length}× · laatst ${datumKort(laatst(x))}`]);
    else if (x.soort === 'p' && x.adressen.length) l.push(['leeg', 'nog niet gemaild']);
    if (x.fotos) l.push(['foto', `📷 ${x.fotos} ${x.fotos === 1 ? 'foto' : "foto's"}`]);
    return l.map(([k, t]) => `<span class="ied-lb ${k}">${E(t)}</span>`).join('');
  }

  // ---- showing ----
  // behoud: keep a card with unsaved edits as it is; not after loading fresh data (it was saved).
  function toon(behoud = true) {
    if (!geladen) return;
    const fotoTekst = p => { const n = SpeurBeheer.aantalGezichten(p.id); return n ? `, op ${n === 1 ? 'een foto' : n + " foto's"}` : ''; };
    $('ied-beslis').innerHTML = beslis.length ? `<h3 style="margin:0 0 8px">Om te beslissen (${beslis.length})</h3>` + beslis.map(({ r, p, naam, lijkt }) => `
      <div class="ied-beslis" data-p="${E(p.id)}" data-r="${E(r.id)}">
        <p style="margin:0 0 6px">${lijkt
          ? `<b>${E(Reunie.naam(r))}</b>${r.geboortejaar ? ` (${r.geboortejaar})` : ''} schreef zich in en lijkt op <b>${E(Reunie.naam(p))}</b>${p.geboortejaar ? ` (${p.geboortejaar})` : ''}${fotoTekst(p)} op de lijst. Is dat dezelfde persoon?`
          : `<b>${E(Reunie.naam(r))}</b> schreef zich in met een adres dat bij <b>${E(Reunie.naam(p))}</b>${p.geboortejaar ? ` (${p.geboortejaar})` : ''} op de lijst hoort.
          ${naam ? 'Dezelfde naam, dus vast dezelfde persoon.' : 'Is dat dezelfde persoon, of bijvoorbeeld een ouder?'}`}</p>
        ${naam || lijkt ? `<button class="btn" type="button" data-koppel>Ja, koppelen</button> <button class="linkbtn" type="button" data-ander>Nee, ander persoon</button>`
               : `<button class="btn" type="button" data-ander>Nee, ander persoon</button> <button class="linkbtn" type="button" data-koppel>Ja, koppelen</button>`}
      </div>`).join('') : '';
    const tel = Object.fromEntries(TEGELS.map(([k, , f]) => [k, rijen.filter(f).length]));
    const knop = ([k, label]) => `<button type="button" data-tegel="${k}" class="${k === tegel ? 'on' : ''}${k === 'terug' ? ' let-op' : ''}" aria-pressed="${k === tegel}"><span>${label}</span><strong>${tel[k]}</strong></button>`;
    const zichtbaar = TEGELS.filter(([k, , , altijd]) => altijd || tel[k] || k === tegel);
    const groep = (kop, lijst) => `<div class="ied-groep">${kop}</div><div class="tegels filtertegels">${lijst.map(knop).join('')}</div>`;
    const nogOpen = rijen.filter(TEGELS.find(t => t[0] === 'open')[2]);
    $('ied-tegels').innerHTML = groep('Wie', zichtbaar.filter(t => WIE.includes(t[0])))
      + groep('Bij wie meedoet', zichtbaar.filter(t => MEE.includes(t[0])))
      + (tegel === 'open' ? `<p class="subfilter">Ja, nog niet betaald: <span class="seg">
          <button type="button" data-langer="0" class="${langer ? '' : 'on'}">alle ${nogOpen.length}</button><button type="button" data-langer="1" class="${langer ? 'on' : ''}">al langer dan een week ja (${nogOpen.filter(langerJa).length})</button></span></p>` : '')
      + groep('Hoe ver, bij wie nog niet meedoet', zichtbaar.filter(t => !WIE.includes(t[0]) && !MEE.includes(t[0])));
    const lijst = gefilterd(), adressen = adressenVan(lijst);
    $('ied-kopieer').textContent = `Kopieer ${adressen.length} e-mailadres${adressen.length === 1 ? '' : 'sen'}`;
    $('ied-telling').textContent = `${lijst.length} ${lijst.length === 1 ? 'persoon' : 'personen'}, ${adressen.length} ${adressen.length === 1 ? 'adres' : 'adressen'}; adressen waarvan de mail terugkwam tellen niet mee.`;
    toonOngedaan();
    // A card with unsaved edits stays as it is when a filter, tile or the sort order redraws the list.
    const oud = $('ied-lijst').querySelector('.ied-rij.open'), houd = behoud && oud && open.has(oud.dataset.key) && kaart.gewijzigd(oud) ? oud : null;
    $('ied-lijst').innerHTML = lijst.map(x => `
      <div class="ied-rij${open.has(x.key) ? ' open' : ''}" data-key="${E(x.key)}">
        <div class="ied-naam"><button class="linkbtn" type="button" data-open aria-expanded="${open.has(x.key)}">${E(Reunie.naam(x))}</button>${isNieuw(x) ? ' <span class="pill nieuw">nieuw</span>' : ''}
          <small class="muted">${x.jaar || 'geboortejaar onbekend'}${x.adressen.length > 1 ? ` · ${x.adressen.length} adressen` : ''}</small></div>
        <div class="ied-labels">${labels(x)}</div>
        ${open.has(x.key) ? details(x) : ''}
      </div>`).join('') || '<p class="muted">Niemand gevonden.</p>';
    if (houd) $('ied-lijst').querySelector(`.ied-rij[data-key="${CSS.escape(houd.dataset.key)}"]`)?.replaceWith(houd);
    Persoonkaart.pas($('ied-lijst'));
  }

  // The shared card (persoonkaart.js); faces from SpeurBeheer.
  const opVoornaam = (a, b) => a[1].localeCompare(b[1], 'nl', { sensitivity: 'base' });
  function details(x) {
    const wie = x.soort === 'p' ? x.key : sleutels[x.key];
    const ctx = { comite: true, log: x.log, gebeurt: gebeurt[x.key] || [], notitie: x.notitie, fotos: wie ? SpeurBeheer.gezichten(wie) : '', nFotos: wie ? SpeurBeheer.aantalGezichten(wie) : 0 };
    if (x.soort === 'd') return Persoonkaart.inschrijving(x.r, ctx);
    return Persoonkaart.html(x.p, { ...ctx,
      anderen: rijen.filter(y => y.soort === 'p' && y.key !== x.key).map(y => [y.key, Reunie.naam(y)]).sort(opVoornaam),
      regs: rijen.filter(y => y.soort === 'd').map(y => [y.key, Reunie.naam(y)]).sort(opVoornaam) });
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
    if (tegel === 'open') $('ied-vraag').soort.value = 'betaal';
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
    const l = e.target.closest('button[data-langer]');
    if (l) { langer = l.dataset.langer === '1'; $('ied-vraag').hidden = true; return toon(); }
    const b = e.target.closest('button[data-tegel]');
    if (!b) return;
    tegel = tegel === b.dataset.tegel ? 'alle' : b.dataset.tegel;
    langer = false;
    // A tile starts a fresh selection: clear the name filter (searching within a tile still works).
    zoek = ''; $('ied-zoek').value = '';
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
    const kop = ['Voornaam', 'Achternaam', 'Bijnaam', 'Geboortejaar', 'Doet mee', 'Speltakken', 'Ingeschreven', 'Erbij', 'Erbij sinds', 'Betaald op',
      'E-mail', "Foto's", 'Laatst gemaild', 'Logboek', 'Status', 'Notitie'];
    const r = x => x.soort === 'd' ? x.r : {};
    const regels = lijst.map(x => [x.voornaam, x.achternaam, x.bijnaam, x.jaar, x.soort === 'd' ? 'ja' : 'nee', (r(x).takken || []).map(takTekst).join(', '),
      r(x).sinds || '', ERBIJ[r(x).erbij] || '', r(x).erbij_sinds || '', r(x).betaald || '', x.adressen.join(', '), x.fotos || '', laatst(x) || '',
      x.log.map(m => `${m.op} ${SOORT[m.soort] || m.soort}`).join(', '), x.soort === 'p' ? x.p.status : '', x.notitie]);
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

  // One card open at a time. Opening another one or closing it saves pending edits first, as the
  // other actions on the card do; when that fails the card stays open and says why.
  $('ied-lijst').addEventListener('click', async e => {
    const b = e.target.closest('button[data-open]');
    if (!b) return;
    const key = b.closest('.ied-rij').dataset.key, wasOpen = open.has(key);
    let bewaard = false;
    b.disabled = true;
    try { bewaard = await kaart.bewaar($('ied-lijst').querySelector('.ied-rij.open')); }
    catch (err) { b.disabled = false; return alert('Dat lukte niet: ' + err.message); }
    open.clear();
    if (!wasOpen) open.add(key);
    if (bewaard) await laad(); else toon();
    if (!wasOpen) document.querySelector(`.ied-rij[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'nearest' });
  });
  const kaart = Persoonkaart.koppel($('ied-lijst'), { klaar: laad, open: key => { open.clear(); open.add(key); }, sluit: key => open.delete(key) });

  // From Speurtocht: open someone here.
  // From Inschrijvingen: naar = a tile, alleenLanger = "al langer dan een week ja".
  function toonPersoon(key, naar = 'alle', alleenLanger = false) {
    if (key) { open.clear(); open.add(key); }
    tegel = TEGELS.some(t => t[0] === naar) ? naar : 'alle'; zoek = ''; ook = ''; nietRecent = false; langer = alleenLanger;
    $('ied-vraag').hidden = true;
    $('ied-zoek').value = ''; $('ied-ook').value = ''; $('ied-recent').checked = false;
    toon();
    if (key) document.querySelector(`.ied-rij[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: 'center' });
  }

  return { laad, toonPersoon, geladen: () => geladen };
})();
