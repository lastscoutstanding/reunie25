// Shared helpers for the reunion pages: speltakken.txt, year maths, person cards.
const Reunie = (() => {
  const DATUM = new Date(2027, 4, 23);
  const TIJD = '14:00 – 19:00';

  // "Add to calendar": reunie.ics for Apple Calendar and Outlook, a link for Google Calendar.
  // "42 komen naar de reünie, 11 weten het nog niet": totals only, never who.
  function erbijTekst(n = {}) {
    const ja = n.ja || 0, mis = n.misschien || 0;
    return `${ja} ${ja === 1 ? 'komt' : 'komen'} naar de reünie` + (mis ? `, ${mis} ${mis === 1 ? 'weet' : 'weten'} het nog niet` : '');
  }

  function agenda() {
    const q = new URLSearchParams({
      action: 'TEMPLATE', text: 'Reünie 25 jaar Scouting Brandevoort',
      dates: '20270523T140000/20270523T190000', ctz: 'Europe/Amsterdam',
      location: 'Blokhut de Brandnetel, Brandevoort 13-A, 5706 KA Helmond',
      details: 'Vrije inloop tussen 14:00 en 19:00.',
    });
    return `<a href="reunie.ics" download="reunie-scouting-brandevoort.ics">📅 Zet in je agenda</a>`
      + ` <small class="muted">of <a href="https://calendar.google.com/calendar/render?${q}" target="_blank" rel="noopener">Google Agenda</a></small>`;
  }
  const NU = new Date().getFullYear();
  let cfg = { opgericht: 2001, takken: [] };

  // speltakken.txt: "Naam = leeftijd" per line, "opgericht = jaar", a line without
  // "= leeftijd" is a role without speltak (bestuur). Old names after a |, comma-separated.
  // # starts a comment.
  function parse(txt) {
    const c = { opgericht: 2001, takken: [] };
    for (let line of txt.split('\n')) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;
      const i = line.indexOf('|');
      const oud = i < 0 ? [] : line.slice(i + 1).split(',').map(s => s.trim()).filter(Boolean);
      if (i >= 0) line = line.slice(0, i).trim();
      const m = line.match(/^(.+?)\s*=\s*(\d+)$/);
      if (m && m[1].toLowerCase() === 'opgericht') c.opgericht = +m[2];
      else if (m) c.takken.push({ naam: m[1], vanaf: +m[2], oud });
      else c.takken.push({ naam: line, vanaf: null, oud });
    }
    return c;
  }

  // jamborees.txt: "jaar = land" per line, in the order of the form. Only names for the badge
  // World Jamboree, so the site works without it.
  let jamboreeLijst = [];
  const jamborees = () => jamboreeLijst;
  async function laadJamborees() {
    const r = await fetch('jamborees.txt', { cache: 'no-cache' });
    if (r.ok) jamboreeLijst = [...(await r.text()).matchAll(/^\s*(\d{4})\s*=\s*(.+?)\s*$/gm)].map(m => ({ jaar: +m[1], land: m[2] }));
  }
  const jamboreeTekst = jaar => { const x = jamboreeLijst.find(j => j.jaar === jaar); return x ? `${jaar} (${x.land})` : String(jaar); };

  async function laadSpeltakken() {
    const jambo = laadJamborees().catch(() => {});
    const r = await fetch('speltakken.txt', { cache: 'no-cache' });
    cfg = parse(await r.text());
    await jambo;
    return cfg;
  }

  // betalen.txt: "sleutel = waarde" per line. Returns null until there is an amount and
  // a link or IBAN, so the payment block stays hidden until the comité has filled it in.
  async function laadBetalen() {
    try {
      const r = await fetch('betalen.txt', { cache: 'no-cache' });
      if (!r.ok) return null;
      const b = {};
      for (const line of (await r.text()).split('\n')) {
        const m = line.trim().match(/^(\w+)\s*=\s*(.*)$/);
        if (m && !line.trim().startsWith('#')) b[m[1].toLowerCase()] = m[2].trim();
      }
      const bedrag = parseFloat((b.bedrag || '').replace(',', '.'));
      const link = /^https:\/\//i.test(b.link || '') ? b.link : '';
      if (!(bedrag > 0) || !(link || b.iban)) return null;
      return { bedrag, link, iban: b.iban || '', naam: b.naam || '', tekst: b.tekst || '' };
    } catch { return null; }
  }
  const euro = n => n.toLocaleString('nl-NL', { style: 'currency', currency: 'EUR', minimumFractionDigits: n % 1 ? 2 : 0 });

  const takken = () => cfg.takken;
  const opgericht = () => cfg.opgericht;
  const isRol = naam => { const t = cfg.takken.find(t => t.naam === naam); return !t || t.vanaf == null; };
  // Old names of a speltak from speltakken.txt ("Verkenners", ...), and the name a takken row
  // shows: what the person chose under "Heette toen", else the current name.
  const oudeNamen = naam => cfg.takken.find(t => t.naam === naam)?.oud || [];
  const takNaam = r => r.naam || r.speltak;
  // Search text: matches the start of a word in a chosen name, the speltak or its old names.
  const takPast = (r, q) => [r.naam, r.speltak, ...oudeNamen(r.speltak)].filter(Boolean)
    .some(n => n.toLowerCase().split(/[\s/'-]+/).some(w => w.startsWith(q)) || n.toLowerCase().startsWith(q));

  // Years someone was a youth member of a speltak, from birth year; never before opgericht.
  // tot = null means "heden" (still in it), so it stays right in later years.
  // Returns null for roles or when the speltak falls entirely outside [opgericht, now].
  function berekenJaren(geboortejaar, naam) {
    const i = cfg.takken.findIndex(t => t.naam === naam);
    const tak = cfg.takken[i];
    if (!tak || tak.vanaf == null || !geboortejaar) return null;
    // Until the next older speltak; one with the same age runs alongside (Vuurvogels, Plusscouts).
    const volgende = cfg.takken.slice(i + 1).find(t => t.vanaf != null && t.vanaf > tak.vanaf);
    const van = Math.max(geboortejaar + tak.vanaf, cfg.opgericht);
    const tot = volgende ? geboortejaar + volgende.vanaf - 1 : Infinity;
    if (van > NU || van > tot) return null;
    return [van, tot >= NU ? null : tot];
  }

  // Age in the jubilee year (founded + 25 = 2026), from birth year only: shown as
  // "57 bij het jubileum". With only a birth year this is right for more people, both now
  // and on the reunion day, than the reunion year, and when wrong it errs on the young side.
  const jubileum = () => cfg.opgericht + 25;
  const leeftijd = gj => gj ? jubileum() - gj : null;
  // A wink: "2,3 keer zo oud als de club"; close to 25 in years ("4 jaar ouder dan de club").
  function knipoog(gj) {
    const l = leeftijd(gj);
    if (l == null) return '';
    if (l === 25) return 'precies zo oud als de club';
    if (l < 25) return `${25 - l} jaar jonger dan de club`;
    if (l - 25 <= 12) return `${l - 25} jaar ouder dan de club`;
    return `${(l / 25).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} keer zo oud als de club`;
  }
  const leeftijdTekst = gj => gj ? `<span title="In ${jubileum()}, toen Scouting Brandevoort 25 werd: ${knipoog(gj)}">${leeftijd(gj)} bij het jubileum</span>` : '';
  const periode = (van, tot) => tot == null ? `${van}–heden` : van === tot ? `${van}` : `${van}–${tot}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  // Filter on speltak and/or a period; a takken row is {speltak, rol, van, tot}.
  // A row matches when its years overlap van..tot (either may be empty = open-ended).
  // Years before opgericht were not at Brandevoort: they only count with ookVoor.
  const matcher = (speltak, van, tot, ookVoor = false) => {
    const lo = van || (ookVoor ? -Infinity : opgericht()), hi = tot || Infinity;
    return r => (!speltak || r.speltak === speltak) && r.van <= hi && (r.tot ?? NU) >= lo;
  };
  // A row that ended before Scouting Brandevoort started.
  const isVoor = r => (r.tot ?? NU) < opgericht();

  // Display name: Sanne “Snoes” Jansen; just the nickname when nothing else is shown.
  function naam(p) {
    const bij = p.bijnaam && (p.voornaam || p.achternaam) ? `“${p.bijnaam}”` : p.bijnaam;
    return [p.voornaam, bij, p.achternaam].filter(Boolean).join(' ');
  }

  // Is a public row the logged-in person's own? Public rows carry no id, so compare what
  // is shown with your own record as others see it (Data.publiek). Takken are compared
  // as text, because the database may return their keys in another order.
  function zelf(ik) {
    if (!ik) return () => false;
    const sleutel = p => JSON.stringify([p.voornaam ?? null, p.achternaam ?? null, p.bijnaam ?? null, p.geboortejaar ?? null,
      (p.takken || []).map(t => `${t.speltak}|${t.rol}|${t.van ?? ''}|${t.tot ?? ''}`).sort()]);
    const mijn = sleutel(Data.publiek(ik));
    return p => sleutel(p) === mijn;
  }

  // ---- Insignes: round patches on the card (21 December 2026) ----
  // Thresholds, never a ranking. Years come from the takken someone shows (hidden = no badge);
  // the ones for taking part from p.insignes, which the database only gives to participants.
  const NAVY = '#2c4696', GEEL = '#f2b705', ROOD = '#d22f27', WIT = '#ffffff', GROEN = '#2f7d4f', DONKER = '#1d2433';
  // Border, stitching, then the drawing (48 x 48).
  const stof = (vlak, rand, binnen) => `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="23.5" fill="${rand}"/><circle cx="24" cy="24" r="19.5" fill="${vlak}"/><circle cx="24" cy="24" r="21.5" fill="none" stroke="${vlak}" stroke-width="1.2" stroke-dasharray="2.6 1.9"/>${binnen}</svg>`;
  const tekst = (t, y, size, kleur) => `<text x="24" y="${y}" text-anchor="middle" font-family="system-ui, sans-serif" font-weight="800" font-size="${size}" fill="${kleur}">${t}</text>`;
  const jarenInsigne = n => ({ naam: `${n} jaar`, uitleg: `Samen ${n} jaar of langer bij Scouting Brandevoort.`,
    svg: stof(GEEL, NAVY, tekst(n, 28, 18, NAVY) + tekst('jaar', 36, 8.5, NAVY)) });
  // Higher level: the same drawing with a golden border and a star pinned on the edge.
  const hoger = svg => svg.replace('</svg>', `<circle cx="24" cy="24" r="21.5" fill="none" stroke="#e0a100" stroke-width="4"/><circle cx="24" cy="24" r="21.5" fill="none" stroke="#fff3c4" stroke-width="1.2" stroke-dasharray="2.6 1.9"/><circle cx="38" cy="38" r="9.5" fill="${NAVY}" stroke="#fff3c4" stroke-width="1.4"/><path d="M38 31.5l2 4.2 4.6.6-3.4 3.2.9 4.6-4.1-2.3-4.1 2.3.9-4.6-3.4-3.2 4.6-.6z" fill="${GEEL}"/></svg>`);
  const INSIGNES = {
    ...Object.fromEntries([5, 10, 15, 20, 25].map(n => ['jaar' + n, jarenInsigne(n)])),
    uur: { naam: 'Van het eerste uur', uitleg: 'Was er in 2001 al bij, toen Scouting Brandevoort begon.',
      svg: stof(NAVY, GEEL, `<path d="M24 9l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z" fill="${GEEL}"/>` + tekst('2001', 35, 11, WIT)) },
    leiding: { naam: 'Van lid naar leiding', uitleg: 'Eerst lid, later zelf leiding.',
      svg: stof(GROEN, WIT, `<g fill="${GEEL}"><circle cx="16.5" cy="23" r="3.3"/><path d="M11 35v-2.5a5.5 5.5 0 0 1 11 0V35z"/></g><g fill="${WIT}"><circle cx="29.5" cy="16" r="4.4"/><path d="M23.5 35v-6.5a6.5 6.5 0 0 1 13 0V35z"/></g>`) },
    foto: { naam: 'Fotograaf', uitleg: "Deelde 5 foto's of meer bij het Kampvuur.",
      svg: stof(ROOD, GEEL, `<path d="M12 18h6l2-3.5h8l2 3.5h6v15H12z" fill="${WIT}"/><circle cx="24" cy="25" r="5.6" fill="${ROOD}"/><circle cx="24" cy="25" r="3" fill="${WIT}"/>`) },
    verhaal: { naam: 'Verhalenverteller', uitleg: 'Deelde een verhaal bij het Kampvuur.',
      svg: stof(WIT, ROOD, `<path d="M24 17c-3-2.4-7-3-12-2.6v17c5-.4 9 .2 12 2.6 3-2.4 7-3 12-2.6v-17c-5-.4-9 .2-12 2.6z" fill="${NAVY}"/><path d="M24 18v14.6M15 19c2.4 0 4.4.3 6 1.100M15 23.500c2.4 0 4.4.3 6 1.100M33 19c-2.4 0-4.4.3-6 1.100M33 23.500c-2.4 0-4.4.3-6 1.1" stroke="${WIT}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`) },
    speur: { naam: 'Speurneus', uitleg: 'Gaf 5 gezichten of meer een naam in de Speurtocht.',
      svg: stof(GEEL, DONKER, `<path d="M27.5 27.5l7 7" stroke="${DONKER}" stroke-width="4.5" stroke-linecap="round"/><circle cx="21.5" cy="21.5" r="8" fill="${WIT}" stroke="${DONKER}" stroke-width="2.8"/><circle cx="19" cy="20.5" r="1.1" fill="${DONKER}"/><circle cx="24" cy="20.5" r="1.1" fill="${DONKER}"/><path d="M18.5 24c1.8 1.8 4.2 1.8 6 0" stroke="${DONKER}" stroke-width="1.3" fill="none" stroke-linecap="round"/>`) },
    oud: { naam: 'Kende BP nog', uitleg: 'Nou ja, bijna. Was al scout vóór 2001.', svg: stof('#8a5a2b', GEEL,
      `<path d="M24 13L10.5 34h27z" fill="${WIT}"/><path d="M24 20l-6 14h12z" fill="#5c3a17"/><path d="M22 10l2 3 2-3" stroke="${WIT}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`) },
    groei: { naam: 'Doorgroeier', uitleg: 'Doorliep drie of meer speltakken.', svg: stof('#2f86c1', WIT,
      `<path d="M11 34v-5h7v-6h7v-6h7v-5h4v22z" fill="${WIT}"/><path d="M11 22l9-9m-5.5 0H20v5.5" stroke="${GEEL}" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`) },
    actief: { naam: 'Nog steeds actief', uitleg: 'Zit nog altijd bij Scouting Brandevoort.', svg: stof('#5b3f8c', GEEL,
      `<g fill="${GEEL}"><path d="M24 9c4 5 5 9 2.6 17h-5.2C19 18 20 14 24 9z"/><path d="M19.5 26c-1-5-4-8-7-7.5-3.5.6-3.5 5.5-.2 5.7 1.7 0 2.2-1 2-2 1.7.8 2 2.3 1.7 3.8z"/><path d="M28.5 26c1-5 4-8 7-7.5 3.5.6 3.5 5.5.2 5.7-1.7 0-2.2-1-2-2-1.7.8-2 2.3-1.7 3.8z"/><path d="M21.5 30h5c0 3.5-1 6-2.5 8-1.5-2-2.5-4.5-2.5-8z"/></g><rect x="15.5" y="26.5" width="17" height="3" rx="1.5" fill="${WIT}"/>`) },
    bekend: { naam: 'Bekend gezicht', uitleg: "Gespot op 3 groepsfoto's of meer in de Speurtocht.", svg: stof(WIT, NAVY,
      `<g transform="rotate(-6 24 24)"><rect x="13" y="11.5" width="22" height="25" rx="1.5" fill="${NAVY}"/><rect x="15.5" y="14" width="17" height="16" fill="#cfe3f7"/><circle cx="24" cy="20.5" r="3.8" fill="${ROOD}"/><path d="M17 30a7 5.5 0 0 1 14 0z" fill="${ROOD}"/></g>`) },
    toennu: { naam: 'Toen en nu', uitleg: 'Heeft een foto van toen én van nu op het kaartje.', svg: stof('#1d7a7a', WIT,
      `<path d="M15 12h18M15 36h18" stroke="${WIT}" stroke-width="2.8" stroke-linecap="round"/><path d="M17.5 13.5h13c0 5-2.5 8-5 10.5 2.5 2.5 5 5.5 5 10.5h-13c0-5 2.5-8 5-10.5-2.5-2.5-5-5.5-5-10.5z" fill="${WIT}"/><path d="M20 18h8c-.8 2-2.4 3.8-4 5.3-1.6-1.5-3.2-3.3-4-5.3zM19 34c.5-3 3-4.5 5-6 2 1.5 4.5 3 5 6z" fill="${GEEL}"/>`) },
    vuur: { naam: 'Kampvuurstoker', uitleg: 'Schreef 10 berichten of meer bij het Kampvuur.', svg: stof(DONKER, '#e8731a',
      `<path d="M25 9c1 5 8 8 8 15a9 8.5 0 0 1-18 0c0-4 2.5-6 4-9 1.5 1 2 2.5 2 4 2.5-2.5 4-6 4-10z" fill="#e8731a"/><path d="M24.5 19c.5 3 4 4.5 4 8a4.5 4.5 0 0 1-9 0c0-3 3.5-4.5 5-8z" fill="${GEEL}"/><path d="M14 37l20-4M14 33l20 4" stroke="#b98452" stroke-width="3" stroke-linecap="round"/>`) },
    vogel: { naam: 'Vroege vogel', uitleg: 'Schreef zich als een van de eersten in.', svg: stof('#bfe0f5', NAVY,
      `<path d="M11 30a13 13 0 0 1 26 0z" fill="${GEEL}"/><path d="M12 25l7-1c0-5 3.5-9 8-9 3.5 0 5.5 2 6 4.5l4 1.5-4 1.5c0 6-4 9.5-9.5 9.5-5 0-9-2.5-11.5-7z" fill="${NAVY}"/><circle cx="29" cy="19.5" r="1.3" fill="${WIT}"/><path d="M19.5 25c3 .2 5.5-.8 7-3 .8 4-3 6.5-7 3z" fill="#8ea8ec"/><path d="M11 33h26" stroke="${NAVY}" stroke-width="2" stroke-linecap="round"/>`) },
  };
  Object.assign(INSIGNES, {
    // uitleg as a function: gets the public row's jamborees (years).
    jamboree: { naam: 'World Jamboree', uitleg: jaren => {
      const l = [...jaren].sort().map(jamboreeTekst);
      return esc(`Was op de World Jamboree van ${l.length > 1 ? l.slice(0, -1).join(', ') + ' en ' + l.at(-1) : l[0]}.`);
    }, svg: stof('#1f3270', '#f2b705', `<path d="M8.85 36.28A18 18 0 0 1 39.15 36.28 19.5 19.5 0 0 1 8.85 36.28z" fill="#2f86c1"/><g fill="none" stroke="#fff" stroke-width="1.1"><path d="M24 28v15.5M17.5 29.2c-1.6 4-2 8-1.7 12M30.5 29.2c1.6 4 2 8 1.7 12M10.5 34.2c8.5 2.6 18.5 2.6 27 0"/></g><path d="M24 10l-11 19h22z" fill="#fff"/><path d="M24 17.2l-4.2 11.8h8.4z" fill="#1f3270"/><g fill="#f2b705"><circle cx="12.5" cy="20" r="1"/><circle cx="35.5" cy="20" r="1"/><circle cx="15.5" cy="13.5" r=".8"/><circle cx="32.5" cy="13.5" r=".8"/></g>`) },
    eagle: { naam: 'Eagle Scout', uitleg: 'Haalde de hoogste rang bij de scouts in Amerika.', svg: stof('#1f3270', '#c0c7d4',
    `<path d="M24 17c-4-4-9-5.5-15-5 .5 3 1.5 5 3 6.5-.5.2-1 .2-1.5.2 1 2.5 2.5 4 4.5 5-.4.2-.8.3-1.3.3 1.8 2.5 4.3 4 7.3 4.2L19.5 35l4.5-2 4.5 2-1.5-6.8c3-.2 5.5-1.7 7.3-4.2-.5 0-.9-.1-1.3-.3 2-1 3.5-2.5 4.5-5-.5 0-1 0-1.5-.2 1.5-1.5 2.5-3.5 3-6.5-6-.5-11 1-15 5z" fill="#c98a3a"/><path d="M24 11.5c-2.6 0-4 1.9-4 4.3 0 2.7 1.8 4.7 4 6.2 2.2-1.5 4-3.5 4-6.2 0-2.4-1.4-4.3-4-4.3z" fill="#fff"/><path d="M22.6 17.3h2.8L24 21z" fill="#f2b705"/><circle cx="22.3" cy="15.5" r=".8" fill="#1d2433"/><circle cx="25.7" cy="15.5" r=".8" fill="#1d2433"/><path d="M19.5 35l1.2-5.3h6.6l1.2 5.3-4.5-2z" fill="#fff"/>`) },
    speur2: { naam: 'Meesterspeurder', uitleg: 'Gaf 25 gezichten of meer een naam in de Speurtocht.', svg: hoger(INSIGNES.speur.svg) },
    foto2: { naam: 'Hoffotograaf', uitleg: "Deelde 15 foto's of meer bij het Kampvuur.", svg: hoger(INSIGNES.foto.svg) },
    verhaal2: { naam: 'Kampvuurlegende', uitleg: 'Deelde 5 verhalen of meer bij het Kampvuur.', svg: hoger(INSIGNES.verhaal.svg) },
  });
  // ---- The badge you pick yourself (27 December 2026) ----
  // Stored as "<drawing>:<colour>", for example "fikkie:roze"; an unknown one is ignored, so a
  // drawing can be added or dropped here without touching the database.
  // Colours in the order of the form; the first is the start, on purpose a quiet one.
  // v = the patch, r = the border, l = light parts, a = accent.
  const KLEUREN = {
    zwart:  { naam: 'Zwart',  v: '#262d3d', r: '#8b95ab', l: '#ffffff', a: '#f2b705', s: '#262d3d' },
    paars:  { naam: 'Paars',  v: '#74439f', r: '#3b1c57', l: '#ffffff', a: '#ffd147' },
    blauw:  { naam: 'Blauw',  v: '#2587c4', r: '#0e4568', l: '#ffffff', a: '#ffd147' },
    groen:  { naam: 'Groen',  v: '#2f7d4f', r: '#123d24', l: '#ffffff', a: '#ffd147' },
    geel:   { naam: 'Geel',   v: '#f2b705', r: '#7a5a00', l: '#26304a', a: '#c22a22', s: '#f2b705' },
    oranje: { naam: 'Oranje', v: '#e06a12', r: '#843a04', l: '#ffffff', a: '#ffe08a' },
    rood:   { naam: 'Rood',   v: '#d22f27', r: '#7d1511', l: '#ffffff', a: '#ffd147' },
    roze:   { naam: 'Roze',   v: '#e84f96', r: '#8f1d55', l: '#ffffff', a: '#ffd95a' },
  };
  const ster = (x, y, s, f) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0-5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z" fill="${f}"/>`;
  // [name (soft hyphens for the form), explanation, drawing(light, accent, patch)]
  const EIGEN = {
    fikkie: ['Fikkiestoker', 'Eén lucifer is genoeg. Meestal.', (l, a, v) =>
      `<path d="M14 37L27 22" stroke="${l}" stroke-width="4" stroke-linecap="round"/><path d="M31 8c.5 4.5 6 6.5 6 12.5a7.5 7.5 0 0 1-15 0c0-3.5 2-5 3.3-7.5 1.2.8 1.7 2 1.7 3.2C29.3 14.2 31 11.5 31 8z" fill="${a}"/><path d="M30 17.5c.4 2 2.6 2.8 2.6 5a3 3 0 0 1-6 0c0-2 2.4-3 3.4-5z" fill="${v}"/>`],
    knoop: ['Knopen\u00adknutselaar', 'Legt alles vast, en krijgt het soms ook weer los.', (l, a, v) =>
      `<g fill="none" stroke-width="3.8"><path d="M4.8 24H14C21.5 24 22.5 33.5 30.5 33.5C35 33.5 37.8 29.5 37.8 24S35 14.5 30.5 14.5C24 14.5 24 33.5 17.5 33.5C13 33.5 10.2 29.5 10.2 24S13 14.5 17.5 14.5C25 14.5 25 24 33 24H43.2" stroke="${l}"/><path d="M4.8 24h2.8M39.5 24h3.7" stroke="${a}"/><path d="M7.4 24H14" stroke="${v}" stroke-width="6"/><path d="M7.4 24H14" stroke="${l}"/><path d="M36.65 29.48C37.4 27.96 37.8 26.09 37.8 24C37.8 21.91 37.4 20.04 36.65 18.52" stroke="${v}" stroke-width="6"/><path d="M36.65 29.48C37.4 27.96 37.8 26.09 37.8 24C37.8 21.91 37.4 20.04 36.65 18.52" stroke="${l}"/><path d="M23.8 24.57C22.83 27.42 21.83 30.19 20.45 31.87" stroke="${v}" stroke-width="6"/><path d="M23.8 24.57C22.83 27.42 21.83 30.19 20.45 31.87" stroke="${l}"/><path d="M22.38 16.32C24.5 18.12 25.92 20.84 28.26 22.52" stroke="${v}" stroke-width="6"/><path d="M22.38 16.32C24.5 18.12 25.92 20.84 28.26 22.52" stroke="${l}"/></g>`],
    route: ['Routerat', 'Ruikt de goede weg, ook zonder kaart.', (l, a, v) =>
      `<path d="M14 28c-6-1-6-9 0-9 4 0 4-6-1-6" stroke="${l}" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M12 30c0-7 5.5-11 12-11 3 0 5 .8 7 2.2L39 27c1 .8.6 3-1 3z" fill="${l}"/><circle cx="28.5" cy="19" r="3.8" fill="${l}"/><circle cx="28.5" cy="19" r="1.9" fill="${v}"/><circle cx="32.5" cy="25" r="1.2" fill="${v}"/><circle cx="38.7" cy="28" r="1.4" fill="${a}"/><path d="M12 36h24" stroke="${a}" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="4 4.2"/>`],
    spel: ['Spelletjes\u00adspecialist', 'Kent de regels, en verzint ze er soms bij.', (l, a, v) =>
      `<g transform="rotate(-10 19 21)"><rect x="10" y="12" width="17" height="17" rx="3.5" fill="${l}"/><g fill="${v}"><circle cx="14.5" cy="16.5" r="1.8"/><circle cx="22.5" cy="16.5" r="1.8"/><circle cx="18.5" cy="20.5" r="1.8"/><circle cx="14.5" cy="24.5" r="1.8"/><circle cx="22.5" cy="24.5" r="1.8"/></g></g><g transform="rotate(14 31 30)"><rect x="24" y="23" width="14" height="14" rx="3" fill="${a}" stroke="${v}" stroke-width="1.6"/><g fill="${v}"><circle cx="28" cy="27" r="1.6"/><circle cx="31" cy="30" r="1.6"/><circle cx="34" cy="33" r="1.6"/></g></g>`],
    schrik: ['Schrik van de leiding', 'Was het niet. Echt niet.', (l, a, v) =>
      `<path d="M14.5 20c-4-3-4.5-7-3.5-10.5 2 3 5 4 8 4.5zM33.5 20c4-3 4.5-7 3.5-10.5-2 3-5 4-8 4.5z" fill="${a}"/><circle cx="24" cy="25" r="12" fill="${l}"/><path d="M16.5 19.5l5 2.6M31.5 19.5l-5 2.6" stroke="${v}" stroke-width="2" stroke-linecap="round"/><circle cx="19.7" cy="24" r="1.7" fill="${v}"/><circle cx="28.3" cy="24" r="1.7" fill="${v}"/><path d="M16.5 28.5c4 2 11 2 15 0-1 7-14 7-15 0z" fill="${v}"/><path d="M21 29.7h6v2.2h-6z" fill="${l}"/>`],
    marsh: ['Marshmallow\u00admeester', 'Goudbruin vanbuiten, zacht vanbinnen.', (l, a, v) =>
      `<path d="M11 38L36 11" stroke="${a}" stroke-width="2.6" stroke-linecap="round"/><g transform="rotate(43 25 23)"><rect x="17.5" y="13" width="15" height="19" rx="4.5" fill="${l}"/><path d="M17.5 18.5v-1a4.5 4.5 0 0 1 4.5-4.5h6a4.5 4.5 0 0 1 4.5 4.5v1c-2 2-3 0-5 0s-2.5 2.5-5 2-3-2.5-5-2z" fill="${a}"/></g><path d="M20.5 25.5l.01 0M26.5 28.5l.01 0" stroke="${v}" stroke-width="3" stroke-linecap="round"/><path d="M20.5 29c1 1.7 2.5 2.3 4 1.8" stroke="${v}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`],
    spook: ['Spook\u00adverhalen\u00adverteller', 'En toen… ging de zaklamp uit.', (l, a, v) =>
      `<path d="M13 36V22a11 11 0 0 1 22 0v14l-3.7-3-3.6 3-3.7-3-3.7 3-3.6-3z" fill="${l}"/><ellipse cx="20" cy="21.5" rx="2" ry="2.6" fill="${v}"/><ellipse cx="28" cy="21.5" rx="2" ry="2.6" fill="${v}"/><ellipse cx="24" cy="27.8" rx="2.5" ry="3" fill="${v}"/>${ster(37.5, 14, .7, a)}${ster(10.5, 17, .5, a)}`],
    nacht: ['Nachtbraker', 'Slapen kan thuis ook nog.', (l, a, v) =>
      `<path d="M27 9a15 15 0 1 0 11.5 22.5A13 13 0 0 1 27 9z" fill="${l}"/><circle cx="19.5" cy="22" r="1.8" fill="${v}"/><path d="M17.5 28.5c2 2 4.5 2.3 6.5 1.2" stroke="${v}" stroke-width="1.7" fill="none" stroke-linecap="round"/>${ster(33, 17, .95, a)}${ster(37, 25, .55, a)}`],
    corvee: ['Corvee\u00adontduiker', 'Moest nét even naar de wc.', (l, a, v) =>
      `<path d="M31 9L22.5 24" stroke="${l}" stroke-width="3" stroke-linecap="round"/><path d="M17.5 21.5l9.5 5.5-1.8 3.2-9.5-5.5z" fill="${a}"/><path d="M15 26l9.8 5.7c-1.5 3-3.3 5.3-5.3 7.3-4-1-7.5-3-10.5-6 2.5-1.8 4.5-4 6-7z" fill="${l}"/><path d="M15.5 32l-2 3M19 34l-1.5 3.2" stroke="${v}" stroke-width="1.4" stroke-linecap="round"/><path d="M30.5 27h7M31.5 31.5h5M30 22.5h6" stroke="${a}" stroke-width="2.2" stroke-linecap="round"/>`],
    modder: ['Modderkruiper', 'Schone kleren zijn voor zondag.', (l, a, v) =>
      `<path d="M17 9h11v14c2 2.5 9 2 9.5 7.5V33H17z" fill="${l}"/><path d="M17 13h11" stroke="${v}" stroke-width="1.8"/><path d="M9 37c0-3 4-3 5-5 1.5-2.5 3-1 5-.5 3 .8 4.5-2 7.5-1.5s3 2.5 6 2 4 2 6.5 5c-6 5-24 5-30 0z" fill="${a}"/><circle cx="12" cy="26.5" r="1.8" fill="${a}"/><circle cx="34" cy="20" r="1.5" fill="${a}"/><circle cx="22" cy="21" r="1.8" fill="${a}"/>`],
    kok: ['Kampkok', 'Alles smaakt beter buiten. Ook aangebrand.', (l, a, v) =>
      `<path d="M18 9c-2.5 2.5 2.5 4 0 6.5M24 8c-2.5 2.5 2.5 4 0 6.5M30 9c-2.5 2.5 2.5 4 0 6.5" stroke="${a}" stroke-width="2.2" fill="none" stroke-linecap="round"/><rect x="12" y="18.5" width="24" height="3.6" rx="1.8" fill="${l}"/><path d="M13.5 24h21v7a6 6 0 0 1-6 6h-9a6 6 0 0 1-6-6z" fill="${l}"/><path d="M13 26.5H9.5M35 26.5h3.5" stroke="${l}" stroke-width="3" stroke-linecap="round"/><path d="M20 28.5h8" stroke="${v}" stroke-width="2" stroke-linecap="round"/>`],
    verdwaald: ['Altijd verdwaald', 'Het was echt hierlangs.', (l, a, v) =>
      `<path d="M24 10v29" stroke="${l}" stroke-width="3.2" stroke-linecap="round"/><path d="M15 11.5h17.5l4.5 4-4.5 4H15z" fill="${a}"/><path d="M33 21.5H15.5l-4.5 4 4.5 4H33z" fill="${l}" stroke="${v}" stroke-width="1"/><path d="M19 15.5h9" stroke="${v}" stroke-width="1.8" stroke-linecap="round"/><path d="M20 25.5h9" stroke="${v}" stroke-width="1.8" stroke-linecap="round"/><path d="M17 39h14" stroke="${l}" stroke-width="2.6" stroke-linecap="round"/>`],
    blaren: ['Blaren\u00adkampioen', 'Nog één kilometer, zeiden ze.', (l, a, v) =>
      `<g transform="rotate(8 24 24)"><path d="M17 20c0-4 3.5-6 7.5-5.5s6.5 3.5 6 7.5c-.4 3.5-2.5 5-2.5 8.5s-1.2 8-4.7 8-4.3-3.5-4.3-7.5S17 24 17 20z" fill="${l}"/><g fill="${l}"><ellipse cx="17.3" cy="11.7" rx="2.9" ry="3.4"/><circle cx="23" cy="10.3" r="2.1"/><circle cx="27.3" cy="11.2" r="1.8"/><circle cx="30.8" cy="13" r="1.6"/><circle cx="33.3" cy="15.7" r="1.4"/></g></g><g transform="rotate(-32 23 32)"><rect x="15.5" y="28.7" width="15" height="6.4" rx="3.2" fill="${a}" stroke="${v}" stroke-width="1.2"/><rect x="20.5" y="29.3" width="5" height="5.2" fill="${v}" opacity=".35"/></g>`],
    das: ['Dassen\u00adverliezer', 'Hij lag hier net nog.', (l, a, v) =>
      `<path d="M10 13c4.5 5 9 7.5 14 7.5S33.5 18 38 13c.5 5-4.5 11-11.5 13h-5C14.5 24 9.5 18 10 13z" fill="${l}"/><path d="M21.5 27L16 39l8-3.5L32 39l-5.5-12z" fill="${l}"/><path d="M12 16.5c4 4.5 8 6.5 12 6.5s8-2 12-6.5" stroke="${a}" stroke-width="1.9" fill="none"/><rect x="19.8" y="22.8" width="8.4" height="5.6" rx="2.2" fill="${a}" stroke="${v}" stroke-width="1.2"/>`],
    snoep: ['Snoep\u00adsmokkelaar', 'Onder in de slaapzak kijkt niemand.', (l, a, v) =>
      `<path d="M16 24L7.5 17.5c-.5 4.5-.5 8.5 0 13zM32 24l8.5-6.5c.5 4.5.5 8.5 0 13z" fill="${a}"/><circle cx="24" cy="24" r="9.5" fill="${l}"/><path d="M24 24c0-2.5 3.7-2.3 3.7.5 0 4-6.7 4-6.7-.7 0-5.5 8.5-6 9.8-.3" stroke="${v}" stroke-width="2" fill="none" stroke-linecap="round"/>`],
    snurk: ['Tentsnurker', 'Houdt de wilde dieren op afstand.', (l, a, v) =>
      `<path d="M21 16L8.5 36.5h25z" fill="${l}"/><path d="M21 23.5l-5.5 13h11z" fill="${v}"/><path d="M19 13.5l2 3 2-3" stroke="${l}" stroke-width="1.8" fill="none" stroke-linecap="round"/><g fill="none" stroke="${a}" stroke-linecap="round" stroke-linejoin="round"><path d="M27.5 18h4l-4 5h4" stroke-width="2"/><path d="M32.5 9.5h5.5l-5.5 6.5H38" stroke-width="2.4"/></g>`],
  };
  const isEigen = v => { const [k, c] = String(v || '').split(':'); return Object.hasOwn(EIGEN, k) && Object.hasOwn(KLEUREN, c); };
  // { naam, uitleg, svg } of a badge on a card: a fixed one, or your own as "eigen:<drawing>:<colour>".
  function insigne(k) {
    if (!k.startsWith('eigen:')) return INSIGNES[k];
    const [, wat, kleur] = k.split(':'), [naam, uitleg, teken] = EIGEN[wat], c = KLEUREN[kleur];
    return { naam: naam.replace(/\u00ad/g, ''), uitleg: `${uitleg} <span class="muted">Zelf gekozen.</span>`,
      svg: stof(c.v, c.r, teken(c.l, c.a, c.v)).replace(`stroke="${c.v}" stroke-width="1.2"`, `stroke="${c.s || c.a}" stroke-width="1.2"`) };
  }
  // Taking part, the most telling first; '2' = the higher level, which replaces the lower.
  const MEEDOEN = ['speur2', 'foto2', 'verhaal2', 'speur', 'foto', 'verhaal', 'vuur', 'bekend', 'toennu'];
  // Badges of a public row, in the order of the card: years, your own pick, World Jamboree and Eagle Scout
  // (rare, filled in on the form), two for taking part, club, the rest.
  // bekend and toennu follow from what a participant sees on the card (p.gespot, the profile photos).
  function insignes(p) {
    const uit = [], rows = (p.takken || []).filter(r => r.van);
    // Calendar years at Brandevoort, double years once. A row that started before opgericht
    // started at another group, and nothing says when (or if) it became Brandevoort: not counted.
    const jaren = new Set();
    for (const r of rows.filter(r => r.van >= opgericht())) for (let j = r.van; j <= Math.min(r.tot ?? NU, NU); j++) jaren.add(j);
    const n = [25, 20, 15, 10, 5].find(n => jaren.size >= n);
    if (n) uit.push('jaar' + n);
    if (jaren.has(opgericht())) uit.push('uur');
    const lid = rows.filter(r => r.rol === 'lid');
    if (rows.some(r => r.van < opgericht())) uit.push('oud');
    if (rows.some(l => l.rol === 'leiding' && !isRol(l.speltak) && !isVoor(l) && lid.some(r => r.van < l.van))) uit.push('leiding');
    if (new Set(lid.map(r => r.speltak)).size >= 3) uit.push('groei');
    if (rows.some(r => r.tot == null)) uit.push('actief');
    const heeft = new Set(p.insignes || []);
    if (p.gespot?.n >= 3) heeft.add('bekend');
    if (p.foto_toen && p.foto_nu) heeft.add('toennu');
    const mee = MEEDOEN.filter(k => heeft.has(k)), eerst = n ? uit.splice(0, 1) : [];
    if (isEigen(p.eigen_insigne)) eerst.push('eigen:' + p.eigen_insigne);
    if (p.jamborees?.length) eerst.push('jamboree');
    if (p.eagle) eerst.push('eagle');
    return [...eerst, ...mee.slice(0, 2), ...uit, ...mee.slice(2), ...(heeft.has('vogel') ? ['vogel'] : [])];
  }
  const insigneSvg = k => `<span class="ins">${insigne(k).svg}</span>`;
  // The row on a card: at most four, or three and the rest behind "+N". A tap shows what it is for.
  // vast: no buttons (your own card on "Wie doen er mee?" is a link already).
  function insigneRij(lijst, vast = false, p = {}) {
    if (!lijst.length) return '';
    // p.alleInsignes: no "+N", for your own card on Mijn inschrijving.
    const max = p.alleInsignes ? lijst.length : lijst.length > 4 ? 3 : 4;
    const een = (k, i) => vast ? `<span class="ins" role="img" aria-label="${insigne(k).naam}" title="${insigne(k).naam}">${insigne(k).svg}</span>`
      : `<button type="button" class="ins" data-insigne="${k}"${k === 'jamboree' ? ` data-jaren="${esc(p.jamborees.join(','))}"` : ''} aria-expanded="false" aria-label="${insigne(k).naam}" title="${insigne(k).naam}"${i >= max ? ' hidden' : ''}>${insigne(k).svg}</button>`;
    const rest = lijst.length - max;
    return `<div class="inss">${(vast ? lijst.slice(0, max) : lijst).map(een).join('')}${rest <= 0 ? ''
      : vast ? `<span class="meer">+${rest}</span>` : `<button type="button" class="meer" data-insigne-meer aria-label="Nog ${rest} tonen">+${rest}</button>`}</div>`
      + (vast ? '' : '<div class="ins-uitleg" aria-live="polite"></div>');
  }
  document.addEventListener('click', e => {
    const meer = e.target.closest?.('[data-insigne-meer]');
    if (meer) {
      const verborgen = [...meer.parentElement.querySelectorAll('.ins[hidden]')];
      verborgen.forEach(x => { x.hidden = false; });
      meer.remove();
      verborgen[0]?.focus();
      return;
    }
    const b = e.target.closest?.('[data-insigne]');
    if (!b) return;
    const dicht = b.getAttribute('aria-expanded') === 'true', k = insigne(b.dataset.insigne);
    b.parentElement.querySelectorAll('[data-insigne]').forEach(x => x.setAttribute('aria-expanded', String(x === b && !dicht)));
    b.parentElement.nextElementSibling.innerHTML = dicht ? '' : `<b>${k.naam}</b>: ${typeof k.uitleg === 'function' ? k.uitleg(b.dataset.jaren.split(',').map(Number)) : k.uitleg}`;
  });

  // Person card from a public row {voornaam, achternaam, bijnaam, geboortejaar, takken}:
  // fields the person chose to hide are null. jij = your own card, with an accent and a
  // link to your registration. id = anchor, so the home page can link to this card.
  // Round profile photos above the name: g = { toen: url, nu: url }, either may be missing,
  // side by side with "toen" / "nu" under them. As a button (knop) it opens the big view on
  // "Wie doen er mee?".
  function gezicht(g, knop = false) {
    const soorten = ['toen', 'nu'].filter(s => g?.[s]);
    if (!soorten.length) return '';
    const binnen = soorten.map(s => `<span class="g"><img src="${esc(g[s])}" alt=""><small>${s}</small></span>`).join('');
    const wat = soorten.length === 2 ? 'Foto van toen en nu' : `Foto van ${soorten[0]}`;
    return knop ? `<button type="button" class="gezicht" data-gezicht aria-label="${wat}, groot bekijken">${binnen}</button>`
      : `<span class="gezicht" role="img" aria-label="${wat}">${binnen}</span>`;
  }

  // p.gezicht (optional): { toen, nu } URLs of the profile photos, see gezicht(); klik = the
  // photos are a button that opens the big view (on "Wie doen er mee?").
  function kaart(p, hit, jij = false, id = '', klik = false) {
    const naamTekst = esc(naam(p));
    const age = leeftijdTekst(p.geboortejaar);
    const rows = p.takken ? [...p.takken.filter(r => r.rol === 'lid'), ...p.takken.filter(r => r.rol !== 'lid')] : [];
    const chips = rows.map(r => {
      const cls = [r.rol === 'leiding' ? 'ld' : '', hit && hit(r) ? 'hit' : '', isVoor(r) ? 'voor' : ''].join(' ').trim();
      const label = r.rol === 'leiding' && !isRol(r.speltak) ? `<b>Leiding</b> ${esc(takNaam(r))}` : esc(takNaam(r));
      const tip = [r.naam && r.naam !== r.speltak ? `nu ${r.speltak}` : '', isVoor(r) ? `vóór ${opgericht()}, voor Scouting Brandevoort er was` : ''].filter(Boolean).join('; ');
      return `<span class="${cls}"${tip ? ` title="${esc(tip)}"` : ''}>${label} ${periode(r.van, r.tot)}</span>`;
    }).join('');
    if (!naamTekst && !age && !chips) {
      return '<div class="person anon"><div class="name">Je bent niet zichtbaar in “Wie doen er mee?”</div><div class="meta">Je telt wel mee in het aantal.</div></div>';
    }
    const [tag, extra] = jij ? ['a', ' href="mijn.html" title="Naar je inschrijving"'] : ['div', ''];
    // p.comite: on the comité (only for logged-in participants): a label, and the brievenbus (brievenbus.js).
    const kop = `<div class="name">${naamTekst || '<span class="muted">Anoniem</span>'}${p.comite ? ' <span class="pill comite">comité</span>' : ''}${jij ? ' <span class="pill jij">jij</span>' : ''}</div>
      <div class="meta">${age || '&nbsp;'}</div>`;
    const g = gezicht(p.gezicht, klik && !jij);
    // p.gespot (optional): { n, href }, on how many Speurtocht group photos this person is named.
    // Your own card is a link already, so there it is plain text.
    const sp = p.gespot?.n ? `📸 Gespot op ${p.gespot.n === 1 ? 'een groepsfoto' : `${p.gespot.n} groepsfoto's`}` : '';
    const spot = !sp ? '' : jij ? `<div class="gespot">${sp}</div>` : `<a class="gespot" href="${esc(p.gespot.href)}">${sp} →</a>`;
    return `<${tag} class="person${jij ? ' zelf' : ''}"${id ? ` id="${id}"` : ''}${extra}>${g}${kop}${chips ? `<div class="tk">${chips}</div>` : ''}${insigneRij(insignes(p), jij, p)}${spot}${p.comite && !jij ? '<button class="linkbtn brief-knop" type="button" data-brief="">✉️ Stuur het comité een bericht</button>' : ''}${jij ? '<div class="naar">Mijn inschrijving →</div>' : ''}</${tag}>`;
  }

  // Year fields (class "yr" with min/max): arrow up from empty starts at min (opgericht),
  // arrow down from empty at max (this year). Native number inputs would start at 0.
  // data-start: where arrow up from empty begins, when min lies further back (years before 2001).
  function stapJaar(el, d) {
    const min = +el.min, max = +el.max, start = +(el.dataset.start || el.min);
    el.value = el.value === '' ? (d > 0 ? start : max) : Math.min(max, Math.max(min, +el.value + d));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  document.addEventListener('keydown', e => {
    if (!e.target.classList?.contains('yr') || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    stapJaar(e.target, e.key === 'ArrowUp' ? 1 : -1);
  });
  // Mouse on the spinner of an empty field: upper half = up, lower half = down.
  document.addEventListener('pointerdown', e => {
    const el = e.target;
    if (!el.classList?.contains('yr') || el.value !== '' || el.disabled) return;
    const r = el.getBoundingClientRect();
    if (e.clientX < r.right - 24) return;
    e.preventDefault(); el.focus();
    stapJaar(el, e.clientY < r.top + r.height / 2 ? 1 : -1);
  });

  // From Data.speurtocht(): per participant ('d:<key>') the visible group photos they are named
  // on, as Map(wie -> [{ dossier, cirkel }]) (one entry per photo).
  function gespot(st) {
    const m = new Map();
    for (const d of st?.dossiers || []) for (const c of d.cirkels) {
      if (!c.wie?.startsWith('d:')) continue;
      const l = m.get(c.wie) || [];
      if (!l.some(x => x.dossier === d.id)) l.push({ dossier: d.id, cirkel: c.id });
      m.set(c.wie, l);
    }
    return m;
  }
  // Link into the Speurtocht for one participant: straight to the face on a single photo,
  // otherwise the overview with their photos marked.
  const speurLink = (wie, l) => 'kampvuur.html#speurtocht' + (l.length === 1 ? '-' + l[0].dossier : '') + '~' + wie.slice(2);

  return { DATUM, TIJD, agenda, erbijTekst, NU, laadSpeltakken, laadBetalen, euro, takken, opgericht, isRol, oudeNamen, takNaam, takPast, berekenJaren, jubileum, leeftijd, leeftijdTekst, knipoog, periode, esc, matcher, isVoor, naam, kaart, zelf, gezicht, gespot, speurLink, INSIGNES, insigne, insignes, insigneSvg, EIGEN, KLEUREN, isEigen, jamborees, jamboreeTekst };
})();

const $ = id => document.getElementById(id);
