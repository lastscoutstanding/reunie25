// Data layer for the reunion site. Every page talks to the data only through
// these functions; nothing else knows where the data lives.
//
// Two modes:
//   * Supabase (SUPABASE_KEY filled in): real registrations, login with an e-mailed code.
//     Plain fetch calls to the Supabase REST API, no library. Security is enforced in the
//     database (row level security, see _supabase/schema.sql), not here.
//   * DEMO (SUPABASE_KEY empty): registrations live in this browser (localStorage), the
//     login code is always 123456, and fictional sample participants are mixed in.
//
// Record (one per person):
//   { email, voornaam, achternaam, bijnaam, geboortejaar,
//     takken: [{ speltak, rol: 'lid' | 'leiding', van, tot }],   tot null = heden
//     toon: { voornaam, achternaam, bijnaam, leeftijd, takken }, what others may see
//     sinds,                                                      registration date
//     erbij: 'ja' | 'misschien' | 'nee', erbij_sinds,             coming? (participant and comité only)
//     jamborees: [2007, 2011], eagle: bool,                       World Jamborees attended, Eagle Scout (badges)
//     eigen_insigne: 'fikkie:roze' | null,                        badge picked on the form (Reunie.EIGEN, KLEUREN)
//     id, betaald }                 betaald: date the comité saw the payment, or null
//
// deelnemers() gives { totaal, erbij: { ja, misschien, nee }, personen }: counts only, never who.
//
// Herinnering (Kampvuur: a story, photos or both; a row in verhalen), as herinneringen() gives it:
//   { id, titel, tekst, speltak, jaar, toon_naam, eigen, status, toelichting, comite,
//     voornaam, bijnaam, achternaam, aangemaakt, fotos }   name fields null when not shown
//   status: 'nieuw' | 'geplaatst' | 'afgewezen' | 'gemeld'; toelichting only on your own;
//   comite: the Speurtocht album ("gedeeld door het comité").
//   fotos, in order: [{ id, pad, titel (caption), status, breedte, hoogte, groot, speur, aangemaakt }]
//   (files: pad + '.jpg' and pad + '-klein.jpg', see fotoUrls); others see only placed photos,
//   you also your own that wait or were reported. speur only on your own.
//
// Public participant rows also have foto_toen / foto_nu: the path of a profile photo (file
// pad + '.jpg', see fotoUrls), only for logged-in participants and the comité, else null.
// mijnProfielfotos() gives your own as { toen: { pad, status } | null, nu: … }, status
// 'zichtbaar' | 'gemeld'.
//
// insignes on a public row: badges for taking part (['foto', 'speur2', 'vuur', …]; 2 = the higher level), null for
// visitors. mijnInsignes() gives your own progress: { foto: { n, doel, meer },
// verhaal, speur, vuur, vogel }; behaald(that) = the badges you have.
//
//   Rejected photos are not in that list: afgewezenFotos() gives your own as
//   { id, pad, titel, toelichting }; only the thumbnail ('-klein.jpg') still exists.
//
// Kampvuur message (tab Kletsen, and reactions on herinneringen), oldest first:
//   { id, soort: 'los' | 'antwoord' | 'verhaal' | 'foto', ref, tekst, eigen, schrijver,
//     voornaam, bijnaam, achternaam, gezicht, aangemaakt }
//   ref: the loose message (antwoord) or the herinnering ('foto' only on old data); schrijver: by the author of that item
//   (name hidden when the item was shared without one); gezicht: profile photo path or null.
//
// Overleg (comité only), as pages get it, newest activity first:
//   { id, titel, soort: 'vrij' | 'deelnemer' | 'verhaal' | 'foto' | 'pagina', ref, ref_naam,
//     status: 'open' | 'hot' | 'done', auteur_naam, eigen (you started it), aangemaakt, bijgewerkt,
//     berichten: [{ id, auteur_naam, tekst, systeem, eigen, aangemaakt }] }   oldest message first
//
// Seen (comité badges): gezien() gives { 'gesprek:<id>': time of the last message seen,
// 'beoordelen:': when Te beoordelen was last opened }, on every device. isNieuw(g, gezien)
// says whether a conversation has something new for you; nieuwVoorMij() gives the counts
// { overleg, beoordelen_nieuw, beoordelen } for the menu and the tabs.
//
// Speurtocht (Kampvuur): group photos (dossiers) with numbered circles; participants put names to
// faces. speurtocht() gives { dossiers: [{ id, pad, titel, speltak, jaar, breedte, hoogte,
//   cirkels: [{ id, nr, x, y, r, wie, eigen, gemeld, voorstel }] }], personen, deelnemers }
// x, y: fraction of width and height, r: of the width. wie = 'p:<id>' (a person in personen:
// { id, voornaam, achternaam, bijnaam, status: 'gezocht' | 'link' | 'comite', link_naam, link_eigen });
// status nee (found, doesn't want to take part) shows as comite here.
// or 'd:<key>' (a participant in deelnemers, with what they show on "Wie doen er mee?"), or null.
// speurBeheer() gives the same for whoever manages it, plus concepts, contact details (comité),
// voorstellen (a different name for a named circle) and nee (pairs that are not the same person).
// Persons there also have geboortejaar, bron ('speurtocht' | 'mail': from the comité's mailing
// list) and, for the comité, adressen [{ adres, terug_op }] (terug_op = the mail came back).
//
// Iedereen (Beheer, comité): iedereen() gives { momenten: [{ id, wie, soort, op, batch, door, via,
// aangemaakt }], gebeurtenissen: [{ wie, wat, waarde, door, op }] }, the contact log and the
// automatic log, plus notities { <registration id>: text } (comité notes; deelnemerNotitie(id, text)
// sets or clears one) (wat: ingeschreven, erbij, betaald, niet_betaald, geparkeerd, vrijgegeven, gekoppeld,
// genoemd, uitgeschreven, comite / comite_weg (waarde = rol), spel / spel_weg; door null = the
// person themselves). Unsubscribing leaves the name as a
// person with bron 'uitgeschreven' and status nee; wie = 'p:<id>' (a person) or a registration id. soort:
// uitnodiging, herinnering, betaal, foto, anders, link (the link was passed on; via = by whom,
// null = the comité itself). speurLinkComite(persoon, via, op) logs a link; speurLink() by a
// participant logs one too. contactMarkeer(lijst, soort, op) logs one for
// everyone in lijst (same kind and day only once) and returns the batch; contactWeg({ batch } or
// { moment }) undoes; adresZet(persoon, adres, 'toevoegen' | 'weg' | 'terug' | 'niet_terug').
// Mailed to an address that did not bounce, or the comité passed the link on itself = status
// 'comite' (and back to 'gezocht' without either).
//
// Comité members (beheerders) can also list all registrations and mark payments.
// Hoofdbeheerders can also add and remove beheerders. Comité member record:
//   { email, rol: 'beheerder' | 'hoofdbeheerder', toegevoegd_door, toegevoegd_op, naam }
const Data = (() => {
  const SUPABASE_URL = 'https://glvrsppggmfksimpfckp.supabase.co';
  // Publishable ("anon") key: public by design, safe in this file. Never put the secret key here.
  const SUPABASE_KEY = 'sb_publishable_drDndhRXZy_Hql9f9G5ROA_I5FW7pML';
  const DEMO = !SUPABASE_KEY;

  const DEMO_KEY = 'reunie25.demo';
  const DEMO_SESSIE = 'reunie25.sessie';
  const DEMO_BETAALD = 'reunie25.demo.betaald';
  const DEMO_BIJZONDER_WEG = 'reunie25.demo.bijzonderweg';   // sample ids whose jamborees / eagle the comité removed
  const DEMO_ERBIJ = 'reunie25.demo.erbij';            // { id: { erbij, sinds } } set by the comité
  const DEMO_COMITE = 'reunie25.demo.comite';
  const DEMO_DAGMAIL = 'reunie25.demo.dagmail';        // [e-mail] of comité members with the daily update on
  const DEMO_WEG = 'reunie25.demo.weg';                // removed sample participants
  const DEMO_GEBLOKKEERD = 'reunie25.demo.geblokkeerd';
  const DEMO_GEPARKEERD = 'reunie25.demo.geparkeerd';  // { id: { reden, door, op } }
  const DEMO_VERHALEN = 'reunie25.demo.verhalen';
  const DEMO_FOTOS = 'reunie25.demo.fotos';
  const DEMO_OVERLEG = 'reunie25.demo.overleg';
  const DEMO_FOTOMAX = 'reunie25.demo.fotomax';       // { e-mail: maximum } (brievenbus: more photos)
  const DEMO_HARTJES = 'reunie25.demo.hartjes';
  const DEMO_GEZIEN = 'reunie25.demo.gezien';
  const DEMO_PROFIEL = 'reunie25.demo.profiel';
  const DEMO_REACTIES = 'reunie25.demo.reacties';
  const MAX_FOTOS = 30;
  const MAX_PER_HERINNERING = 10;
  const AUTH = 'reunie25.auth';
  const DEMO_CODE = '123456';

  // ---- shared helpers ------------------------------------------------------

  // localStorage can be missing or throw (private mode): the site must still render.
  const lees = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
  const schrijf = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const norm = email => String(email || '').trim().toLowerCase();
  const fout = (code, tekst) => Object.assign(new Error(tekst), { code });
  const MELD = {
    bestaat: 'Dit adres is al ingeschreven. Log in om je gegevens aan te passen.',
    onbekend: 'Dit adres kennen we nog niet. Schrijf je eerst in.',
    code: 'Deze code klopt niet of is verlopen. Kijk of je de laatste mail hebt, of vraag een nieuwe code.',
    sessie: 'Je bent niet (meer) ingelogd. Log opnieuw in.',
    wacht: 'Je hebt net al een code gevraagd. Wacht een minuut en probeer het opnieuw.',
    mail: 'De mail kon niet worden verstuurd. Probeer het later opnieuw.',
    net: 'Geen verbinding met de server. Probeer het later opnieuw.',
    adres: 'Dit is geen geldig e-mailadres.',
    recht: 'Dat mag alleen een hoofdbeheerder.',
    geblokkeerd: 'Inschrijven met dit e-mailadres lukt helaas niet. Denk je dat dit niet klopt? Mail dan het reüniecomité via reunie@scoutingbrandevoort.nl.',
    zelf: 'Jezelf verwijderen gaat via Mijn inschrijving → Uitschrijven.',
    comitelid: 'Dit adres hoort bij het comité en kan niet geblokkeerd worden. Haal het eerst weg uit het comité.',
    zelf_parkeren: 'Jezelf parkeren kan niet.',
    comite_parkeren: 'Dit adres hoort bij het comité en kan niet geparkeerd worden. Haal het eerst weg uit het comité.',
    max: 'Je hebt het maximum aantal foto\'s bereikt. Wil je een andere delen? Verwijder dan eerst een van je eigen foto\'s, of vraag het comité om meer.',
    max10: 'Een herinnering heeft maximaal 10 foto\'s.',
    upload: 'Het versturen van een foto lukte niet. Probeer het later opnieuw.',
    profielmax: 'Het opslaan van je foto lukte niet. Probeer het later opnieuw.',
    te_snel: 'Je hebt het afgelopen uur al veel berichten geplaatst. Probeer het straks nog eens.',
    weg: 'Dit bericht, verhaal of deze foto is er niet meer.',
    lengte: 'Een bericht is maximaal 500 tekens.',
    geboortejaar: 'Vul een geboortejaar tussen 1900 en 2030 in, of laat het leeg.',
  };

  // What others may see of a record: hidden fields become null.
  // In Supabase the database does this itself (publieke_deelnemers), so hidden fields never leave it.
  function publiek(r) {
    return {
      voornaam: r.toon.voornaam ? r.voornaam : null,
      achternaam: r.toon.achternaam && r.achternaam ? r.achternaam : null,
      bijnaam: r.toon.bijnaam !== false && r.bijnaam ? r.bijnaam : null,
      geboortejaar: r.toon.leeftijd ? r.geboortejaar : null,
      takken: r.toon.takken && r.takken?.length ? r.takken : null,
      // Hidden together with the speltakken: a year says something about your age.
      jamborees: r.toon.takken && r.jamborees?.length ? r.jamborees : null,
      eagle: !!(r.toon.takken && r.eagle),
      eigen_insigne: r.eigen_insigne || null,
    };
  }
  // Without a "seen" time, the last 7 days count as new (same rule as nieuw_voor_mij() in the database).
  const NIEUW_DAGEN = 7;
  const grens = (gezien, sleutel) => gezien[sleutel] ? Date.parse(gezien[sleutel]) : Date.now() - NIEUW_DAGEN * 864e5;
  // Something new by someone else: a new conversation, or a message (status lines not counted).
  function isNieuw(g, gezien = {}) {
    const t = grens(gezien, 'gesprek:' + g.id);
    return (!g.eigen && Date.parse(g.aangemaakt) > t)
      || g.berichten.some(b => !b.eigen && !b.systeem && Date.parse(b.aangemaakt) > t);
  }

  const zichtbaar = p => !!(p.voornaam || p.achternaam || p.bijnaam || p.geboortejaar || p.takken?.length);

  // ---- DEMO ----------------------------------------------------------------

  // Fictional sample participants (DEMO only):
  // [voornaam, achternaam, geboortejaar, speltakken als jeugdlid, toon v/a/l/t, leiding [[speltak, van, tot, naam toen?]]]
  const VOORBEELD = [
    ['Joris', 'Bakker', 1990, ['Explorers', 'Roverscouts'], [1, 0, 0, 1], [['Explorers', 2010, 2016]]],
    ['Mark', 'de Vries', 1975, [], [1, 1, 0, 1], [['Scouts', 2001, 2012, 'Verkenners'], ['Bestuur / vrijwilliger', 2012, null]]],
    ['Lotte', 'Smits', 2000, ['Welpen', 'Scouts'], [1, 0, 1, 1]],
    ['Femke', 'van Dijk', 1992, ['Scouts', 'Explorers'], [1, 0, 1, 1]],
    ['Tim', 'Hendriks', 1998, ['Bevers', 'Welpen', 'Scouts'], [1, 0, 1, 1]],
    ['Bram', 'Peters', 1994, ['Welpen', 'Scouts', 'Explorers'], [1, 1, 1, 1], [['Welpen', 2013, null]]],
    ['Eva', 'Mulder', 2003, ['Bevers', 'Welpen'], [1, 0, 1, 0]],
    ['Ruud', 'Willems', 1970, [], [1, 1, 1, 1], [['Welpen', 1996, 2009, "Esta's"], ['Bevers', 2010, 2014]]],
    ['Noor', 'Claassen', 2005, ['Welpen', 'Scouts', 'Explorers', 'Roverscouts'], [1, 0, 1, 1]],
    ['Daan', 'Verhoeven', 1999, ['Welpen', 'Scouts', 'Explorers', 'Roverscouts', 'Vuurvogels'], [1, 0, 0, 1]],
    ['Iris', 'Kuijpers', 1997, ['Welpen'], [1, 1, 0, 1]],
    ['Koen', 'van den Broek', 1996, ['Welpen', 'Scouts'], [1, 0, 1, 1]],
    ['Anouk', 'Gerritsen', 1995, ['Welpen', 'Scouts', 'Explorers'], [1, 0, 1, 1]],
    ['Luuk', 'Swinkels', 2001, ['Bevers', 'Welpen', 'Scouts'], [1, 1, 1, 1]],
    ['Merel', 'Coolen', 1997, ['Welpen', 'Scouts', 'Explorers', 'Roverscouts'], [1, 0, 1, 1], [['Scouts', 2016, null]]],
    ['Stijn', 'van Lieshout', 1993, ['Scouts', 'Explorers', 'Roverscouts', 'Vuurvogels', 'Plusscouts'], [1, 0, 1, 1]],
    ['Sem', 'Vos', 2008, ['Bevers', 'Welpen', 'Scouts', 'Explorers'], [1, 0, 1, 1]],
    ['Jesse', 'Habraken', 1996, ['Scouts'], [1, 0, 0, 1]],
    ['Roos', 'Bekkers', 1989, ['Explorers'], [1, 0, 1, 0], [['Scouts', 2009, 2014]]],
    ['Pim', 'Aarts', 1991, ['Explorers'], [0, 0, 0, 0]],
  ];
  // World Jamborees and Eagle Scout of the sample people, by index.
  const VOORBEELD_BIJZONDER = { 9: { jamborees: [2015, 2019] }, 15: { jamborees: [2007], eagle: true } };
  const VOORBEELD_INSIGNE = { 2: 'marsh:roze', 4: 'schrik:zwart', 7: 'snurk:blauw', 10: 'corvee:groen' };
  const weg = () => lees(DEMO_WEG, []);
  const voorbeeldAlle = () => VOORBEELD.map(([voornaam, achternaam, geboortejaar, leden, [v, a, l, t], leiding = []]) => ({
    voornaam, achternaam, geboortejaar,
    takken: [
      ...leden.map(s => [s, Reunie.berekenJaren(geboortejaar, s)]).filter(([, j]) => j)
        .map(([speltak, [van, tot]]) => ({ speltak, rol: 'lid', van, tot })),
      ...leiding.map(([speltak, van, tot, naam]) => ({ speltak, rol: 'leiding', van, tot, ...(naam ? { naam } : {}) })),
    ],
    toon: { voornaam: !!v, achternaam: !!a, leeftijd: !!l, takken: !!t },
  }));
  const alle = () => lees(DEMO_KEY, []);
  // Full sample records as the comité sees them, with made-up e-mail and dates.
  const voorbeeldVol = () => voorbeeldAlle().map((r, i) => ({
    ...r, bijnaam: '', id: 'voorbeeld-' + i, eigen_insigne: VOORBEELD_INSIGNE[i] || null, ...(lees(DEMO_BIJZONDER_WEG, []).includes('voorbeeld-' + i) ? {} : VOORBEELD_BIJZONDER[i]), sinds: `2026-12-${String(i + 1).padStart(2, '0')}`,
    email: `${r.voornaam}.${r.achternaam}`.toLowerCase().replace(/\s+/g, '') + '@voorbeeld.nl',
    toon: { bijnaam: true, ...r.toon },
  })).filter(r => !weg().includes(r.id));
  // Payments in DEMO: { id: date }. Starts with two out of three sample people paid.
  const betaaldLijst = () => lees(DEMO_BETAALD, null)
    ?? Object.fromEntries(VOORBEELD.map((_, i) => ['voorbeeld-' + i, `2027-01-${String(i + 5).padStart(2, '0')}`]).filter((_, i) => i % 3 !== 2));
  // Coming in DEMO: own records keep it themselves, the comité's changes are in DEMO_ERBIJ.
  // Sample people: mostly ja, a few misschien and nee.
  const erbijVan = r => {
    const id = r.id || r.email, i = /^voorbeeld-(\d+)$/.exec(id)?.[1];
    const basis = { erbij: r.erbij || (i == null ? 'ja' : i % 5 === 3 ? 'misschien' : i % 7 === 6 ? 'nee' : 'ja'), sinds: r.erbij_sinds || r.sinds };
    const g = lees(DEMO_ERBIJ, {})[id] || basis;
    return { erbij: g.erbij, erbij_sinds: g.sinds };
  };
  const geparkeerdLijst = () => lees(DEMO_GEPARKEERD, {});
  const metBetaald = r => r && { ...r, jamborees: r.jamborees || [], eagle: !!r.eagle, eigen_insigne: r.eigen_insigne || null, id: r.id || r.email, betaald: betaaldLijst()[r.id || r.email] || null, ...erbijVan(r),
    geparkeerd: geparkeerdLijst()[r.id || r.email] || null };
  const telErbij = recs => {
    const n = { ja: 0, misschien: 0, nee: 0 };
    for (const r of recs) n[erbijVan(r).erbij]++;
    return n;
  };
  // Comité in DEMO: whoever is logged in is hoofdbeheerder, plus a few sample members.
  const comiteLijst = () => lees(DEMO_COMITE, null) ?? [
    { email: 'mark.devries@voorbeeld.nl', rol: 'hoofdbeheerder', toegevoegd_door: null, toegevoegd_op: '2026-11-20' },
    { email: 'femke.vandijk@voorbeeld.nl', rol: 'beheerder', toegevoegd_door: 'Mark', toegevoegd_op: '2026-11-21' },
    { email: 'ruud@voorbeeld.nl', rol: 'beheerder', toegevoegd_door: 'Mark', toegevoegd_op: '2026-11-22' },
  ];
  // Stories in DEMO, by sample participants (auteur = e-mail).
  const verhalenStore = () => lees(DEMO_VERHALEN, null) ?? [
    { id: 'demo-v1', auteur: 'lotte.smits@voorbeeld.nl', titel: 'Hike in de regen', speltak: 'Scouts', jaar: 2013, toon_naam: true,
      status: 'geplaatst', aangemaakt: '2026-11-12T19:00:00Z',
      tekst: 'We liepen met z\'n zessen vanaf Asten terug naar Brandevoort. Na een uur was de kaart doorweekt en niet meer te lezen, en de route die we hadden uitgestippeld bleek dwars door een maïsveld te gaan.\n\nBram zei dat hij de weg "op gevoel" wel wist. Niemand geloofde hem, maar een beter plan had ook niemand. Drie uur later stonden we, tot op het bot nat, als eerste groep bij de blokhut. De leiding dacht dat we een lift hadden geregeld.\n\nDe chocolademelk die avond was de lekkerste ooit.' },
    { id: 'demo-v2', auteur: 'bram.peters@voorbeeld.nl', titel: 'Mijn eerste overvliegen', speltak: 'Welpen', jaar: 2004, toon_naam: false,
      status: 'geplaatst', aangemaakt: '2026-11-15T10:30:00Z',
      tekst: 'Ik weet nog precies hoe hoog die balk leek. Achteraf was het misschien een meter.' },
    { id: 'demo-v3', auteur: 'tim.hendriks@voorbeeld.nl', titel: 'De verdwenen kampvuurpan', speltak: 'Scouts', jaar: 2010, toon_naam: true,
      status: 'nieuw', aangemaakt: '2026-11-19T08:00:00Z',
      tekst: 'Op zomerkamp was op de laatste avond ineens de grote pan weg. Twee dagen later stond hij, gepoetst en wel, op de stoep van de blokhut.' },
    // A herinnering with text and five photos (demo-h5-0 … demo-h5-4 below).
    { id: 'demo-h5', auteur: 'lotte.smits@voorbeeld.nl', titel: 'Zomerkamp Neerpelt', speltak: 'Scouts', jaar: 2011, toon_naam: true,
      status: 'geplaatst', aangemaakt: '2026-11-28T18:00:00Z',
      tekst: 'Vijf dagen regen, en toch het beste kamp ooit. Op de laatste avond stond het hele veld blank, dus we hebben het kampvuur in de keukentent gehouden. De leiding deed alsof dat zo gepland was.' },
  ];
  // Photos in DEMO: rows in localStorage, image files only in memory (gone after a reload,
  // then a coloured placeholder is shown). Sample photos are placeholders too.
  const demoBestanden = new Map();     // file path -> object URL
  const fotosStore = () => lees(DEMO_FOTOS, null) ?? [
    ['lotte.smits@voorbeeld.nl', 'Kampvuur bij de Brandnetel', 'Scouts', 2012, 'geplaatst', '2026-11-10'],
    ['bram.peters@voorbeeld.nl', 'Kanoën op de Dommel', 'Explorers', 2009, 'geplaatst', '2026-11-11'],
    ['mark.devries@voorbeeld.nl', '10 jaar Scouting Brandevoort', '', 2011, 'geplaatst', '2026-11-12'],
    ['eva.mulder@voorbeeld.nl', 'Overvliegen', 'Welpen', 2010, 'geplaatst', '2026-11-13'],
    ['tim.hendriks@voorbeeld.nl', 'Pinksterkamp', 'Bevers', 2004, 'geplaatst', '2026-11-14'],
    ['femke.vandijk@voorbeeld.nl', 'Zomerkamp', 'Scouts', 2005, 'nieuw', '2026-11-19'],
    ['femke.vandijk@voorbeeld.nl', '', 'Scouts', 2005, 'nieuw', '2026-11-19'],
  ].map(([auteur, titel, speltak, jaar, status, dag], i) => ({
    id: 'demo-f' + i, pad: `demo/${i}`, groep: status === 'nieuw' ? 'demo-g1' : 'demo-g0' + i, auteur, titel, speltak: speltak || null, jaar,
    toon_naam: i !== 1, status, aangemaakt: `${dag}T12:00:00Z`,
  })).concat([
    // A group photo Tim proposed for the Speurtocht (drawn, see groepsfoto()).
    { id: 'demo-fg1', pad: 'demo/groep1', groep: 'demo-gg1', auteur: 'tim.hendriks@voorbeeld.nl', titel: 'Pinksterkamp', speltak: 'Welpen', jaar: 2006,
      toon_naam: true, status: 'geplaatst', aangemaakt: '2026-11-26T12:00:00Z', breedte: 1200, hoogte: 800, speur: 'voorgesteld', groot: true },
  ], ['Groepsfoto bij de poort', 'De keukentent', 'Noor in haar gele regenjas', 'Het veld na vijf dagen regen', 'Laatste avond'].map((titel, i) => ({
    id: 'demo-h5-' + i, pad: 'demo/h5-' + i, groep: 'demo-gh5', verhaal: 'demo-h5', volgorde: i, auteur: 'lotte.smits@voorbeeld.nl', titel,
    speltak: 'Scouts', jaar: 2011, toon_naam: true, status: 'geplaatst', aangemaakt: '2026-11-28T18:00:00Z', breedte: i === 2 ? 600 : 800, hoogte: i === 2 ? 800 : 600,
  })));
  // Hearts in DEMO: {soort, ref, auteur}; the samples come from made-up participants.
  const hartjesStore = () => lees(DEMO_HARTJES, null)
    ?? [['verhaal', 'demo-v1', 4], ['verhaal', 'demo-v2', 7], ['foto', 'demo-f0', 3], ['foto', 'demo-f1', 12], ['foto', 'demo-f3', 1]]
      .flatMap(([soort, ref, n]) => Array.from({ length: n }, (_, i) => ({ soort, ref, auteur: `voorbeeld-${i}` })));
  // Profile photos in DEMO: rows with the image as a data URL in localStorage (they are small).
  // Some made-up participants have sample faces (drawn, not real photos).
  function gezichtje(i, toen) {
    const [bg, shirt] = KLEUREN[i % KLEUREN.length], huid = ['#f1c9a5', '#e0b08a', '#d9a77c', '#f3d1b3'][i % 4];
    const haar = ['#5a3a1a', '#e8c25a', '#2b1a0e', '#8a5a2a', '#b0b0b0'][(i + (toen ? 0 : 2)) % 5];
    const das = toen ? '<path d="M70 150 L130 150 L100 185 Z" fill="#ffe400"/>' : '';
    const k = toen ? 34 : 40;
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${bg}"/><ellipse cx="100" cy="215" rx="70" ry="70" fill="${shirt}"/>${das}<circle cx="100" cy="95" r="${k}" fill="${huid}"/><path d="M${100 - k} 92 a${k} ${k} 0 0 1 ${2 * k} 0 Z" fill="${haar}"/><circle cx="${100 - k / 3}" cy="100" r="3.5" fill="#222"/><circle cx="${100 + k / 3}" cy="100" r="3.5" fill="#222"/><path d="M${100 - k / 3} 113 q${k / 3} ${k / 4} ${2 * k / 3} 0" stroke="#222" stroke-width="2.5" fill="none"/></svg>`);
  }
  const profielStore = () => lees(DEMO_PROFIEL, null) ?? [
    ['lotte.smits@voorbeeld.nl', 0, ['toen', 'nu']], ['mark.devries@voorbeeld.nl', 1, ['nu']], ['tim.hendriks@voorbeeld.nl', 2, ['toen', 'nu']],
    ['bram.peters@voorbeeld.nl', 3, ['toen']], ['noor.claassen@voorbeeld.nl', 4, ['nu']], ['ruud.willems@voorbeeld.nl', 5, ['toen', 'nu']],
  ].flatMap(([auteur, i, soorten]) => soorten.map(soort => ({
    pad: `profiel/demo-${i}-${soort}`, auteur, soort, status: 'zichtbaar', aangemaakt: '2026-11-20T12:00:00Z', bijgewerkt: '2026-11-20T12:00:00Z',
    data: gezichtje(i, soort === 'toen'),
  })));
  const profielPad = (lijst, email, soort) => lijst.filter(x => x.auteur === email && x.soort === soort && x.status === 'zichtbaar').at(-1)?.pad || null;
  const naarDataUrl = blob => new Promise((ok, mis) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mis; r.readAsDataURL(blob); });
  const KLEUREN = [['#7fb069', '#3d6b35'], ['#f4a259', '#bc4b51'], ['#5b8e7d', '#2c4696'], ['#f2b705', '#c9772b'], ['#8e7dbe', '#2c4696'], ['#6c9a8b', '#e8c547']];
  function plaatje(pad) {
    const f = fotosStore().find(x => pad.startsWith(x.pad)) || {};
    const [a, b] = KLEUREN[[...pad].reduce((n, c) => n + c.charCodeAt(0), 0) % KLEUREN.length];
    const t = String(f.titel || 'Foto').replace(/[<&>]/g, '');
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><text x="400" y="315" font-family="sans-serif" font-size="40" fill="#fff" text-anchor="middle">${t}</text></svg>`);
  }

  // Overleg in DEMO: conversations with their messages; auteur = e-mail.
  const overlegStore = () => lees(DEMO_OVERLEG, null) ?? [
    { id: 'demo-o1', titel: 'Tijden middagprogramma', soort: 'pagina', ref: 'programma.html', ref_naam: 'Programma', status: 'open',
      auteur: 'femke.vandijk@voorbeeld.nl', auteur_naam: 'Femke', aangemaakt: '2026-11-18T19:00:00Z', bijgewerkt: '2026-11-19T20:10:00Z',
      berichten: [
        { id: 'demo-b1', auteur: 'femke.vandijk@voorbeeld.nl', auteur_naam: 'Femke', tekst: 'Zullen we de fotopresentatie om 15:00 doen, na de koffie?', systeem: false, aangemaakt: '2026-11-18T19:00:00Z' },
        { id: 'demo-b2', auteur: 'mark.devries@voorbeeld.nl', auteur_naam: 'Mark', tekst: 'Prima, dan kan de borrel om 16:00 beginnen.', systeem: false, aangemaakt: '2026-11-19T20:10:00Z' },
      ] },
    { id: 'demo-o2', titel: 'Klopt dit jaartal?', soort: 'verhaal', ref: 'demo-v2', ref_naam: 'Mijn eerste overvliegen', status: 'hot',
      auteur: 'mark.devries@voorbeeld.nl', auteur_naam: 'Mark', aangemaakt: '2026-11-19T09:00:00Z', bijgewerkt: '2026-11-19T09:05:00Z',
      berichten: [
        { id: 'demo-b3', auteur: 'mark.devries@voorbeeld.nl', auteur_naam: 'Mark', tekst: 'In 2004 had de Welpen nog geen overvliegen bij de blokhut, toch? Weet iemand dit?', systeem: false, aangemaakt: '2026-11-19T09:00:00Z' },
        { id: 'demo-b4', auteur: 'mark.devries@voorbeeld.nl', auteur_naam: 'Mark', tekst: 'zette de status op hot', systeem: true, aangemaakt: '2026-11-19T09:05:00Z' },
      ] },
  ];
  // Kampvuur messages in DEMO: { id, auteur (e-mail), verhaal, foto, ouder, tekst, status, ... }.
  // The samples are dated relative to the first visit, so they look recent.
  const geleden = uren => new Date(Date.now() - uren * 36e5).toISOString();
  const reactiesStore = () => lees(DEMO_REACTIES, null) ?? (() => {
    const r = (id, auteur, tekst, uren, doel = {}) => ({ id, auteur, verhaal: null, foto: null, ouder: null, ...doel, tekst,
      status: 'zichtbaar', aangemaakt: geleden(uren), bijgewerkt: geleden(uren) });
    const lijst = [
      r('demo-r1', 'femke.vandijk@voorbeeld.nl', 'Iemand nog contact met de Explorers van rond 2008? Ik zoek Koen en Anouk, ze staan nog niet bij "Wie doen er mee?".', 70),
      r('demo-r2', 'bram.peters@voorbeeld.nl', 'Anouk zit op Facebook, ik stuur haar de link 👍', 52, { ouder: 'demo-r1' }),
      r('demo-r3', 'tim.hendriks@voorbeeld.nl', 'Haha, ik was erbij! Mijn sokken zijn nooit meer droog geworden.', 30, { verhaal: 'demo-v1' }),
      r('demo-r4', 'lotte.smits@voorbeeld.nl', 'Tim! Jij had toch die kaart in je broekzak gestopt?', 29, { verhaal: 'demo-v1' }),
      r('demo-r4b', 'tim.hendriks@voorbeeld.nl', 'Die kaart heb ik nog! Kijk maar:', 27, { verhaal: 'demo-v1', beeld: 'reactie/00000000-0000-4000-8000-00000000d001' }),
      r('demo-r5', 'noor.claassen@voorbeeld.nl', 'Wat een mooie foto. Staat die grote pan daar nog steeds?', 20, { foto: 'demo-f0' }),
      r('demo-r6', 'mark.devries@voorbeeld.nl', 'Wie heeft die grote groene patrouilletent nog? Ik denk dat hij ergens in 2009 op zolder van iemand is beland 😄 Zou mooi zijn om hem op de reünie neer te zetten.', 6),
      r('demo-r7', 'lotte.smits@voorbeeld.nl', 'Volgens mij heeft Ruud hem! Hij had alles van de materiaalcommissie.', 4, { ouder: 'demo-r6' }),
      r('demo-r8', 'ruud.willems@voorbeeld.nl', 'Klopt, ligt in mijn schuur. Wel met een gat erin van dat ene kampvuur…', 2, { ouder: 'demo-r6' }),
    ];
    schrijf(DEMO_REACTIES, lijst);
    return lijst;
  })();

  // Herinneringen (December 2026): photos without a herinnering get one (one per upload group);
  // hearts and reactions on a photo move to its herinnering. Runs once per page load in DEMO.
  function demoOmzetten() {
    const fotos = fotosStore(), verhalen = verhalenStore();
    for (const f of [...fotos].sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt))) {
      if (f.verhaal) continue;
      const al = f.groep && fotos.find(g => g.groep === f.groep && g.verhaal);
      if (al) { f.verhaal = al.verhaal; continue; }
      const groep = fotos.filter(g => (g.groep || g.id) === (f.groep || f.id));
      const status = groep.some(g => ['geplaatst', 'gemeld'].includes(g.status)) ? 'geplaatst'
        : groep.every(g => g.status === 'afgewezen') ? 'afgewezen' : 'nieuw';
      f.verhaal = 'demo-h-' + f.id;
      verhalen.push({ id: f.verhaal, auteur: f.auteur, titel: '', tekst: '', speltak: f.speltak || null, jaar: f.jaar || null,
        toon_naam: f.toon_naam !== false, status, aangemaakt: f.aangemaakt });
    }
    fotos.forEach(f => { f.volgorde ??= 0; });
    const naar = id => fotos.find(f => f.id === id)?.verhaal;
    const hartjes = [];
    for (const h of hartjesStore()) {
      const x = h.soort === 'foto' ? { soort: 'verhaal', ref: naar(h.ref), auteur: h.auteur } : h;
      if (x.ref && !hartjes.some(y => y.soort === x.soort && y.ref === x.ref && y.auteur === x.auteur)) hartjes.push(x);
    }
    const reacties = reactiesStore().map(r => r.foto ? { ...r, verhaal: naar(r.foto) || null, foto: null } : r);
    schrijf(DEMO_FOTOS, fotos); schrijf(DEMO_VERHALEN, verhalen); schrijf(DEMO_HARTJES, hartjes); schrijf(DEMO_REACTIES, reacties);
  }
  // A herinnering as pages get it (see herinneringen_lijst in the schema).
  function demoHerinnering(v, ik, fotos) {
    const p = v.toon_naam && demoPersoon(v.auteur), n = p ? publiek(p) : {}, eigen = v.auteur === ik;
    const lijst = fotos.filter(f => f.verhaal === v.id && (f.status === 'geplaatst' || (eigen && f.status !== 'afgewezen')))
      .sort((a, b) => (a.volgorde || 0) - (b.volgorde || 0) || a.aangemaakt.localeCompare(b.aangemaakt))
      .map(f => ({ id: f.id, pad: f.pad, titel: f.titel || '', status: f.status, breedte: f.breedte || null, hoogte: f.hoogte || null,
        groot: !!f.groot, speur: eigen ? f.speur || null : null, aangemaakt: f.aangemaakt }));
    return { id: v.id, titel: v.titel || '', tekst: v.tekst || '', speltak: v.speltak || null, jaar: v.jaar || null, eigen, status: v.status,
      toelichting: eigen ? v.toelichting || null : null, toon_naam: v.toon_naam,
      voornaam: n.voornaam || null, bijnaam: n.bijnaam || null, achternaam: n.achternaam || null,
      comite: fotos.some(f => f.verhaal === v.id && f.pad.startsWith('speurtocht/')), fotos: lijst, aangemaakt: v.aangemaakt };
  }
  // Photos of a person that count toward the maximum: in herinneringen (not rejected) and in messages.
  const demoFotosMax = ik => lees(DEMO_FOTOMAX, {})[ik] || MAX_FOTOS;
  const demoFotosGeteld = (ik, fotos = fotosStore()) => fotos.filter(f => f.auteur === ik && f.status !== 'afgewezen').length
    + reactiesStore().filter(r => r.auteur === ik && r.beeld).length;
  const behaald = s => Object.keys(s || {}).filter(k => s[k].n >= s[k].doel).map(k => s[k].meer && s[k].n >= s[k].meer ? k + '2' : k);
  // Badges for taking part (see insigne_stand in the schema): only placed, and shared with a name.
  function demoInsignes(wie) {
    const verhalen = verhalenStore().filter(v => v.auteur === wie && v.status === 'geplaatst' && v.toon_naam);
    const fotos = fotosStore(), album = f => f.pad.startsWith('speurtocht/'), st = speurStore();
    const zicht = new Set(st.dossiers.filter(o => o.status === 'zichtbaar').map(o => o.id));
    return {
      foto: { doel: 5, meer: 15, n: fotos.filter(f => f.auteur === wie && f.status === 'geplaatst' && !album(f) && verhalen.some(v => v.id === f.verhaal)).length },
      verhaal: { doel: 1, meer: 5, n: verhalen.filter(v => v.tekst?.trim() && !fotos.some(f => f.verhaal === v.id && album(f))).length },
      speur: { doel: 5, meer: 25, n: st.cirkels.filter(c => c.genoemd_door === wie && (c.gezocht || c.deelnemer) && !c.gemeld && zicht.has(c.dossier)).length },
      vuur: { doel: 10, n: reactiesStore().filter(r => r.auteur === wie && r.status !== 'gemeld'
        && !verhalenStore().some(v => v.id === r.verhaal && v.auteur === wie && !v.toon_naam)).length },
      vogel: { doel: 1, n: demoPersoon(wie)?.sinds < '2026-12-01' ? 1 : 0 },
    };
  }
  // A herinnering is gone: its hearts and reactions too (rij: also the row itself).
  function demoHerinneringWeg(id, { rij = true } = {}) {
    if (rij) schrijf(DEMO_VERHALEN, verhalenStore().filter(v => v.id !== id));
    schrijf(DEMO_HARTJES, hartjesStore().filter(h => !(h.soort === 'verhaal' && h.ref === id)));
    schrijf(DEMO_REACTIES, reactiesStore().filter(r => r.verhaal !== id));
  }
  // A photo is shown to others when it and its herinnering are placed.
  const demoZichtbaar = (f, verhalen = verhalenStore()) => f.status === 'geplaatst' && verhalen.some(v => v.id === f.verhaal && v.status === 'geplaatst');

  const nu = () => new Date().toISOString();
  const demoId = soort => `demo-${soort}${Date.now()}${Math.floor(Math.random() * 1000)}`;

  const demoPersoon = email => [...voorbeeldVol(), ...alle()].find(x => x.email === email);
  const demoNaam = email => {
    const r = [...voorbeeldVol(), ...alle()].find(x => x.email === email);
    return r ? `${r.voornaam} ${r.achternaam}`.trim() : null;
  };

  // ---- Speurtocht in DEMO ----
  // One object in localStorage, shaped like the tables: dossiers, cirkels, gezochten, contact
  // ({ id: {email, telefoon, notitie} }), voorstellen and nee (pairs). A deelnemer is the
  // record id ('voorbeeld-N', or the e-mail for your own). The group photos are drawn.
  const DEMO_SPEUR = 'reunie25.demo.speurtocht';
  const DEMO_SPEL = 'reunie25.demo.spel';              // spelbeheerders: [{ email, toegevoegd_door, toegevoegd_op }]
  // Trying other views in DEMO: localStorage 'reunie25.demo.rol' = '"spelbeheerder"' (only the
  // Speurtocht tab) or '"beheerder"' (comité, no dossiers unless on the spelbeheerders list).
  const demoSpel = () => !!lees(DEMO_SESSIE, null) && lees('reunie25.demo.rol', null) === 'spelbeheerder';
  const demoGewoon = () => lees('reunie25.demo.rol', null) === 'beheerder';
  const DEMO_SPEL_START = [{ email: 'merel.coolen@voorbeeld.nl', toegevoegd_door: 'Mark', toegevoegd_op: '2026-11-30' }];
  // A stand-in for md5(email) in the schema: spelbeheerders see no addresses.
  const spelRef = e => 'r' + [...e].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7).toString(36);
  const LINK_DAGEN = 14;
  // Faces of a drawn group photo, as fractions: back row and front row.
  function speurGezichten(n) {
    const achter = Math.ceil(n / 2), voor = n - achter, uit = [];
    for (let i = 0; i < achter; i++) uit.push({ x: (i + 0.5) / achter * 0.86 + 0.07, y: 0.42, r: 0.036 });
    for (let i = 0; i < voor; i++) uit.push({ x: (i + 0.5) / voor * 0.80 + 0.10, y: 0.66, r: 0.038 });
    return uit;
  }
  function groepsfoto(n, kleur) {
    const W = 1200, H = 800, huid = ['#f1c9a5', '#e0b08a', '#d9a77c', '#f3d1b3', '#c98d62'];
    const haar = ['#5a3a1a', '#e8c25a', '#2b1a0e', '#8a5a2a', '#b06a2a', '#3b2a1a'];
    const shirt = ['#2c4696', '#3d6b35', '#2c4696', '#7a5230', '#2c4696', '#5f6b80'];
    let mensen = '';
    speurGezichten(n).forEach(({ x, y, r }, i) => {
      const cx = x * W, cy = y * H, k = r * W * 0.85;
      mensen += `<rect x="${cx - k * 1.15}" y="${cy + k * 0.8}" width="${k * 2.3}" height="${k * 3.2}" rx="${k * 0.6}" fill="${shirt[i % 6]}"/>`
        + `<path d="M${cx - k * 0.5} ${cy + k * 0.85} L${cx} ${cy + k * 1.6} L${cx + k * 0.5} ${cy + k * 0.85} Z" fill="#ffe400"/>`
        + `<circle cx="${cx}" cy="${cy}" r="${k}" fill="${huid[i % 5]}"/>`
        + `<path d="M${cx - k} ${cy - k * 0.1} Q${cx} ${cy - k * (1.5 + (i % 3) * 0.2)} ${cx + k} ${cy - k * 0.1}" fill="${haar[(i * 7) % 6]}"/>`
        + `<circle cx="${cx - k * 0.35}" cy="${cy + k * 0.05}" r="${k * 0.1}" fill="#222"/><circle cx="${cx + k * 0.35}" cy="${cy + k * 0.05}" r="${k * 0.1}" fill="#222"/>`
        + `<path d="M${cx - k * 0.3} ${cy + k * 0.42} Q${cx} ${cy + k * (0.55 + (i % 2) * 0.2)} ${cx + k * 0.3} ${cy + k * 0.42}" stroke="#8a3a32" stroke-width="${k * 0.08}" fill="none"/>`
        + (i % 4 === 1 ? `<circle cx="${cx - k * 0.35}" cy="${cy + k * 0.05}" r="${k * 0.26}" fill="none" stroke="#222" stroke-width="${k * 0.05}"/><circle cx="${cx + k * 0.35}" cy="${cy + k * 0.05}" r="${k * 0.26}" fill="none" stroke="#222" stroke-width="${k * 0.05}"/>` : '')
        + (i % 5 === 2 ? `<path d="M${cx - k * 1.05} ${cy - k * 0.35} L${cx + k * 1.05} ${cy - k * 0.35} L${cx} ${cy - k * 1.5} Z" fill="#bc4b51"/>` : '');
    });
    return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
      + `<rect width="${W}" height="${H}" fill="${kleur}"/><rect y="${H * 0.58}" width="${W}" height="${H * 0.42}" fill="#6f9a5e"/>`
      + `<path d="M60 ${H * 0.58} L230 ${H * 0.18} L400 ${H * 0.58} Z" fill="#c9a46a"/><path d="M200 ${H * 0.58} L230 ${H * 0.3} L260 ${H * 0.58} Z" fill="#7a5a32"/>`
      + `<rect x="${W * 0.78}" y="${H * 0.12}" width="${W * 0.16}" height="${H * 0.46}" fill="#8a6a42"/>${mensen}</svg>`);
  }
  const SPEUR_FOTOS = { 'speurtocht/demo-1': [12, '#a9cbe0'], 'speurtocht/demo-2': [9, '#cfe0a9'], 'speurtocht/demo-3': [8, '#e0d3a9'], 'demo/groep1': [10, '#d8c8e8'] };
  // Visible at the Kampvuur: made visible and, when made from a photo, that photo is placed.
  const dz = o => o.status === 'zichtbaar' && (!o.foto || fotosStore().some(f => f.id === o.foto && f.status === 'geplaatst'));
  const speurStore = () => iedereenDemo(lees(DEMO_SPEUR, null) ?? (() => {
    const p = (id, voornaam, achternaam = '', extra = {}) => ({ id, voornaam, achternaam, bijnaam: '', status: 'gezocht',
      link_door: null, link_op: null, door: 'lotte.smits@voorbeeld.nl', aangemaakt: geleden(200), ...extra });
    const gezochten = [
      p('demo-p1', 'Kevin', 'Bakker', { link_door: 'lotte.smits@voorbeeld.nl', link_op: geleden(72) }),
      p('demo-p2', 'Joris'),
      p('demo-p3', 'Koen', 'van den Broek'),
      p('demo-p4', 'Sander', 'Janssen'),
      p('demo-p5', 'Sander', 'Jansen', { door: 'mark.devries@voorbeeld.nl' }),
      p('demo-p6', 'Ilse', 'Martens', { status: 'onbereikbaar' }),
      p('demo-p7', 'Dirk', 'van Loon', { status: 'comite' }),
      p('demo-p8', 'Anouk', 'Gerritsen'),
      p('demo-p9', 'Jorrit', 'Willemsen', { door: 'tim.hendriks@voorbeeld.nl' }),
      p('demo-p10', 'Wouter', 'Dekkers', { status: 'nee' }),
    ];
    const dossier = (n, titel, speltak, jaar, status, dag) => ({ id: 'demo-d' + n, pad: 'speurtocht/demo-' + n, titel, speltak, jaar,
      breedte: 1200, hoogte: 800, status, door: 'Mark', aangemaakt: `2026-11-${dag}T12:00:00Z` });
    const dossiers = [dossier(1, 'Zomerkamp Scouts', 'Scouts', 2008, 'zichtbaar', 24), dossier(2, 'Opening van de blokhut', null, 2004, 'zichtbaar', 25),
      dossier(3, 'Bevers op de Pinksterkamp', 'Bevers', 2013, 'concept', 29)];
    const namen = {
      1: ['d:voorbeeld-2', 'd:voorbeeld-4', 'p:demo-p1', 'p:demo-p2', null, 'd:voorbeeld-5', 'p:demo-p3', null, 'd:voorbeeld-8', null, 'p:demo-p4', 'p:demo-p6'],
      2: ['d:voorbeeld-1', 'd:voorbeeld-7', 'p:demo-p7', 'p:demo-p5', 'p:demo-p6', 'p:demo-p8', 'p:demo-p10', null, 'd:voorbeeld-0'],
      3: [null, null, null, null, null],
    };
    const cirkels = Object.entries(namen).flatMap(([d, lijst]) => {
      const vlakken = speurGezichten(SPEUR_FOTOS['speurtocht/demo-' + d][0]);
      return lijst.map((wie, i) => ({ id: `demo-c${d}-${i + 1}`, dossier: 'demo-d' + d, nr: i + 1, ...vlakken[i],
        gezocht: wie?.startsWith('p:') ? wie.slice(2) : null, deelnemer: wie?.startsWith('d:') ? wie.slice(2) : null,
        genoemd_door: wie ? 'mark.devries@voorbeeld.nl' : null, gemeld: false, melding: null, gemeld_door: null, gemeld_op: null }));
    });
    Object.assign(cirkels.find(c => c.id === 'demo-c1-12'), { gemeld: true, melding: 'Dat is Ilse niet, dat is haar zus.', gemeld_door: 'Eva', gemeld_op: geleden(5) });
    const st = { dossiers, cirkels, gezochten,
      contact: { 'demo-p7': { email: 'dirk.vanloon@voorbeeld.nl', telefoon: null, notitie: 'Mail gestuurd op 20 november' },
                 'demo-p6': { email: null, telefoon: null, notitie: 'Verhuisd naar Canada, geen adres' },
                 'demo-p10': { email: 'wouter@voorbeeld.nl', telefoon: null, notitie: 'Gesproken op 28 november: leuk dat we hem zochten, maar hij komt liever niet. Groeten aan iedereen.' } },
      voorstellen: [{ id: 'demo-v1', cirkel: 'demo-c1-4', gezocht: 'demo-p9', deelnemer: null, door: 'tim.hendriks@voorbeeld.nl', door_naam: 'Tim', aangemaakt: geleden(20) }],
      nee: [] };
    schrijf(DEMO_SPEUR, st);
    return st;
  })());
  const speurBewaar = st => schrijf(DEMO_SPEUR, st);

  // ---- Iedereen in DEMO (5 December 2026) ----
  // The same store gets addresses ({ id: [{ adres, terug_op }] }) and the contact log (momenten:
  // [{ id, gezocht | deelnemer, soort, op, batch, door, aangemaakt }]), plus a few people from the
  // comité's mailing list (bron 'mail'). Added once to a store that doesn't have them yet.
  function iedereenDemo(st) {
    if (st.adressen) return st;
    const mail = (id, voornaam, achternaam, geboortejaar, extra = {}) => ({ id, voornaam, achternaam, bijnaam: '', status: 'comite',
      link_door: null, link_op: null, door: null, aangemaakt: '2026-11-30T20:00:00Z', geboortejaar, bron: 'mail', ...extra });
    st.gezochten.push(
      mail('demo-m1', 'Noor', 'Smits', 2015), mail('demo-m2', 'Daan', 'Verhoeven', 2014), mail('demo-m3', 'Mila', 'de Groot', 2013),
      mail('demo-m4', 'Finn', 'Smits', 2013), mail('demo-m5', 'Jesse', 'Willems', 2011, { status: 'gezocht' }),
      mail('demo-m6', 'Sanne', 'de Wit', 1992));
    st.adressen = {
      'demo-p7': [{ adres: 'dirk.vanloon@voorbeeld.nl', terug_op: null }],
      'demo-p10': [{ adres: 'wouter@voorbeeld.nl', terug_op: null }],
      'demo-m1': [{ adres: 'ouder1.smits@voorbeeld.nl', terug_op: null }, { adres: 'ouder2.smits@voorbeeld.nl', terug_op: null }],
      'demo-m2': [{ adres: 'fam.verhoeven@voorbeeld.nl', terug_op: null }],
      'demo-m3': [{ adres: 'degroot@voorbeeld.nl', terug_op: null }, { adres: 'oud.adres.degroot@voorbeeld.nl', terug_op: '2026-12-01' }],
      'demo-m4': [{ adres: 'lotte.smits@voorbeeld.nl', terug_op: null }],      // a parent who signed up herself
      'demo-m5': [{ adres: 'willems.thuis@voorbeeld.nl', terug_op: '2026-12-01' }],
      'demo-m6': [{ adres: 'sanne.dewit@voorbeeld.nl', terug_op: null }],
    };
    for (const id of ['demo-p7', 'demo-p10']) if (st.contact[id]) st.contact[id].email = null;
    const m = (wie, soort, op, batch) => ({ id: demoId('k'), ...(wie.startsWith('voorbeeld-') ? { deelnemer: wie, gezocht: null } : { gezocht: wie, deelnemer: null }),
      soort, op, batch, door: batch === 'demo-import' ? 'mailbestand' : 'Mark', aangemaakt: op + 'T20:00:00Z' });
    st.momenten = [
      ...['demo-m1', 'demo-m2', 'demo-m3', 'demo-m4', 'demo-m5', 'demo-m6', 'demo-p10', 'voorbeeld-0', 'voorbeeld-2', 'voorbeeld-5']
        .map(w => m(w, 'uitnodiging', '2026-11-30', 'demo-import')),
      m('demo-p7', 'anders', '2026-11-20', 'demo-a1'),
      m('demo-m1', 'herinnering', '2026-12-03', 'demo-h1'), m('demo-m2', 'herinnering', '2026-12-03', 'demo-h1'),
      m('voorbeeld-2', 'betaal', '2026-12-04', 'demo-b1'),
    ];
    // Noor is on the concept photo (spelbeheerders see her there, participants don't).
    const c = st.cirkels.find(x => x.id === 'demo-c3-1');
    if (c && !c.gezocht && !c.deelnemer) Object.assign(c, { gezocht: 'demo-m1', genoemd_door: 'mark.devries@voorbeeld.nl' });
    schrijf(DEMO_SPEUR, st);
    return st;
  }
  // Like iedereen_status() in the schema: mailed to an address that did not bounce = comité has contact.
  function demoStatus(st, id) {
    const p = st.gezochten.find(x => x.id === id);
    if (!p || !['gezocht', 'comite'].includes(p.status)) return;
    const bereik = ((st.adressen[id] || []).some(a => !a.terug_op) && st.momenten.some(x => x.gezocht === id && x.soort !== 'link'))
      || st.momenten.some(x => x.gezocht === id && x.soort === 'link' && !x.via);
    p.status = bereik ? 'comite' : 'gezocht';
  }
  // Participants see people from the mailing list only once they are named on a visible photo.
  const lijstZichtbaar = (st, p) => !['mail', 'uitgeschreven'].includes(p.bron) || st.cirkels.some(c => c.gezocht === p.id && !c.gemeld && st.dossiers.some(o => o.id === c.dossier && dz(o)));
  const speurRecords = () => {
    const p = geparkeerdLijst();
    return new Map([...voorbeeldVol(), ...alle()].map(r => [r.id || r.email, { ...r, geparkeerd: !!p[r.id || r.email] }]));
  };
  const sleutelVan = (g, d) => g ? 'p:' + g : d ? 'd:' + d : null;
  // Comité has contact, or found but doesn't want to take part: no link to pass on.
  const klaar = p => p.status === 'comite' || p.status === 'nee';
  const linkActief = p => p.link_op && Date.parse(p.link_op) > Date.now() - LINK_DAGEN * 864e5;
  // DEMO keeps who did what as an e-mail; a record is found by id or by e-mail.
  const recVan = (recs, wie) => recs.get(wie) || [...recs.values()].find(x => x.email === wie);
  const voornaamVan = (recs, wie) => recVan(recs, wie)?.voornaam || 'iemand';
  // A participant (or the comité itself) forgets a registration: circles become unnamed.
  function speurVergeet(id) {
    const st = speurStore();
    st.cirkels.forEach(c => { if (c.deelnemer === id) Object.assign(c, { deelnemer: null, genoemd_door: null }); });
    st.voorstellen = st.voorstellen.filter(v => v.deelnemer !== id);
    st.momenten = (st.momenten || []).filter(m => m.deelnemer !== id);
    if (st.notities) delete st.notities[id];
    speurBewaar(st);
  }
  // Added to or removed from the comité or the spelbeheerders: a line in the automatic log of whoever
  // is registered with that address (like rollen_gebeurtenis in the schema).
  function rolGebeurtenis(email, wat, waarde = null) {
    const r = [...speurRecords().entries()].find(([, x]) => norm(x.email) === norm(email));
    if (!r) return;
    const st = speurStore();
    (st.gebeurtenissen ||= []).push({ gezocht: null, deelnemer: r[0], wat, waarde, door: voornaamVan(speurRecords(), lees(DEMO_SESSIE, null)), op: new Date().toISOString() });
    speurBewaar(st);
  }
  // Unsubscribed or removed: the address leaves the spelbeheerders too (like the schema).
  const spelVergeet = email => schrijf(DEMO_SPEL, lees(DEMO_SPEL, DEMO_SPEL_START).filter(s => s.email !== norm(email)));
  const demoSpeur = {
    // The spelbeheerder view, or a comité member who is on the list too.
    async spelbeheerder() {
      const ik = lees(DEMO_SESSIE, null);
      return demoSpel() || (!!ik && demoGewoon() && lees(DEMO_SPEL, DEMO_SPEL_START).some(s => s.email === norm(ik)));
    },
    async magDossiers() { return !!lees(DEMO_SESSIE, null) && (!demoGewoon() || await this.spelbeheerder()); },
    async spelbeheerders() {
      return lees(DEMO_SPEL, DEMO_SPEL_START).map(s => ({ ...s, naam: demoNaam(s.email) }));
    },
    // Like spelbeheer() in the schema: spelers with a ref (addresses for the comité only), and
    // participants to choose from (name as shown, full for the comité).
    async spelbeheer() {
      if (!await this.magDossiers() && !demoSpel()) throw fout('recht', MELD.recht);
      const comite = !demoSpel(), recs = speurRecords(), ik = norm(lees(DEMO_SESSIE, null) || '');
      const naamVan = r => (comite ? `${r.voornaam} ${r.achternaam}` : [r.toon?.voornaam !== false && r.voornaam, r.toon?.achternaam !== false && r.achternaam].filter(Boolean).join(' ')).trim() || null;
      const lijst = lees(DEMO_SPEL, DEMO_SPEL_START);
      return {
        spelers: lijst.map(s => {
          const r = [...recs.values()].find(x => norm(x.email) === s.email);
          return { ref: spelRef(s.email), email: comite ? s.email : null, naam: r ? naamVan(r) : null, ingeschreven: !!r && !r.geparkeerd,
            ik: s.email === ik, toegevoegd_door: s.toegevoegd_door, toegevoegd_op: s.toegevoegd_op };
        }),
        kandidaten: [...recs.entries()].filter(([, r]) => !r.geparkeerd && !lijst.some(s => s.email === norm(r.email)))
          .map(([id, r]) => ({ wie: 'd:' + id, naam: naamVan(r) })).filter(k => k.naam).sort((a, b) => a.naam.localeCompare(b.naam, 'nl')),
      };
    },
    async spelKies(wie) {
      const r = speurRecords().get(String(wie).replace(/^d:/, ''));
      if (!r || r.geparkeerd) throw fout('onbekend', 'Die deelnemer is niet gevonden.');
      const lijst = lees(DEMO_SPEL, DEMO_SPEL_START), a = norm(r.email);
      if (lijst.some(s => s.email === a)) return;
      lijst.push({ email: a, toegevoegd_door: (await demo.ik())?.voornaam || lees(DEMO_SESSIE, null), toegevoegd_op: new Date().toLocaleDateString('sv') });
      schrijf(DEMO_SPEL, lijst);
      rolGebeurtenis(a, 'spel');
    },
    async spelWeg(ref) {
      const s = lees(DEMO_SPEL, DEMO_SPEL_START).find(x => spelRef(x.email) === ref);
      if (s) await this.spelWeghalen(s.email);
    },
    async spelToevoegen(email) {
      const a = norm(email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw fout('adres', MELD.adres);
      const lijst = (await this.spelbeheerders()).map(({ naam, ...s }) => s);
      if (lijst.some(s => s.email === a)) return;
      lijst.push({ email: a, toegevoegd_door: (await demo.ik())?.voornaam || lees(DEMO_SESSIE, null), toegevoegd_op: new Date().toLocaleDateString('sv') });
      schrijf(DEMO_SPEL, lijst);
      rolGebeurtenis(a, 'spel');
    },
    async spelWeghalen(email) {
      const lijst = (await this.spelbeheerders()).map(({ naam, ...s }) => s);
      if (!lijst.some(s => s.email === norm(email))) return;
      schrijf(DEMO_SPEL, lijst.filter(s => s.email !== norm(email)));
      rolGebeurtenis(email, 'spel_weg');
    },
    async speurAantal() {
      const st = speurStore(), zicht = new Set(st.dossiers.filter(dz).map(o => o.id));
      const namen = new Set(st.cirkels.filter(c => zicht.has(c.dossier) && !c.gemeld && (c.gezocht || c.deelnemer)).map(c => c.gezocht || c.deelnemer));
      const open = st.cirkels.filter(c => zicht.has(c.dossier) && (c.gemeld || (!c.gezocht && !c.deelnemer)));
      return { dossiers: zicht.size, gevonden: namen.size, open: open.length, open_dossiers: new Set(open.map(c => c.dossier)).size };
    },
    async speurtocht() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik || geparkeerdLijst()[ik]) throw fout('sessie', MELD.sessie);
      const st = speurStore(), recs = speurRecords();
      return {
        dossiers: st.dossiers.filter(dz).sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt))
          .map(({ status, door, aangemaakt, album, ...o }) => ({ ...o, beeld: o.beeld || o.pad, foto: o.foto || album || null,
            cirkels: st.cirkels.filter(c => c.dossier === o.id).sort((a, b) => a.nr - b.nr).map(c => ({
              id: c.id, nr: c.nr, x: c.x, y: c.y, r: c.r,
              wie: c.gemeld || (c.deelnemer && recs.get(c.deelnemer)?.geparkeerd) ? null : sleutelVan(c.gezocht, c.deelnemer),
              eigen: c.genoemd_door === ik, gemeld: c.gemeld, voorstel: st.voorstellen.some(v => v.cirkel === c.id && v.door === ik) })) })),
        personen: st.gezochten.filter(p => lijstZichtbaar(st, p)).map(p => ({ id: 'p:' + p.id, voornaam: p.voornaam, achternaam: p.achternaam || null, bijnaam: p.bijnaam || null,
          status: klaar(p) ? 'comite' : linkActief(p) ? 'link' : 'gezocht',
          link_naam: !klaar(p) && linkActief(p) && p.link_door !== ik ? (recVan(recs, p.link_door) ? publiek(recVan(recs, p.link_door)).voornaam || 'iemand' : 'iemand') : null,
          link_eigen: !klaar(p) && !!linkActief(p) && p.link_door === ik }))
          .sort((a, b) => (a.voornaam + (a.achternaam || '')).localeCompare(b.voornaam + (b.achternaam || ''))),
        deelnemers: [...recs.entries()].filter(([, r]) => !r.geparkeerd).map(([id, r]) => {
          const n = publiek(r);
          return { id: 'd:' + id, voornaam: n.voornaam, achternaam: n.achternaam, bijnaam: n.bijnaam, takken: n.takken, ik: r.email === ik };
        }),
      };
    },
    async speurNoem(cirkel, { wie = null, nieuw = null } = {}) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const st = speurStore(), c = st.cirkels.find(x => x.id === cirkel && !x.gemeld);
      if (!c) throw fout('weg', MELD.weg);
      let g = null, d = null;
      if (nieuw) {
        const vn = String(nieuw.voornaam || '').trim().slice(0, 60), an = String(nieuw.achternaam || '').trim().slice(0, 80);
        const bn = String(nieuw.bijnaam || '').trim().slice(0, 40);
        if (!vn) throw fout('voornaam', 'Vul in elk geval een voornaam in.');
        const bestaand = st.gezochten.find(p => p.voornaam.toLowerCase() === vn.toLowerCase() && p.achternaam.toLowerCase() === an.toLowerCase());
        if (bestaand) { g = bestaand.id; if (bn && !bestaand.bijnaam) bestaand.bijnaam = bn; }
        else { g = demoId('p'); st.gezochten.push({ id: g, voornaam: vn, achternaam: an, bijnaam: bn, status: 'gezocht', link_door: null, link_op: null, door: ik, aangemaakt: nu() }); }
      } else if (wie?.startsWith('p:') && st.gezochten.some(p => p.id === wie.slice(2))) g = wie.slice(2);
      else if (wie?.startsWith('d:') && speurRecords().has(wie.slice(2))) d = wie.slice(2);
      else throw fout('weg', MELD.weg);
      if (c.gezocht === g && c.deelnemer === d) { speurBewaar(st); return 'al'; }
      if ((!c.gezocht && !c.deelnemer) || c.genoemd_door === ik) {
        if (c.gezocht !== g || c.deelnemer !== d) (st.gebeurtenissen ||= []).push({ gezocht: g, deelnemer: d, wat: 'genoemd',
          waarde: st.dossiers.find(o => o.id === c.dossier)?.titel || 'Groepsfoto', door: voornaamVan(speurRecords(), ik), op: new Date().toISOString() });
        Object.assign(c, { gezocht: g, deelnemer: d, genoemd_door: ik });
        st.voorstellen = st.voorstellen.filter(v => !(v.cirkel === cirkel && v.gezocht === g && v.deelnemer === d));
        speurBewaar(st);
        return 'genoemd';
      }
      st.voorstellen = st.voorstellen.filter(v => !(v.cirkel === cirkel && v.door === ik));
      st.voorstellen.push({ id: demoId('v'), cirkel, gezocht: g, deelnemer: d, door: ik, door_naam: (await demo.ik())?.voornaam || ik, aangemaakt: nu() });
      speurBewaar(st);
      return 'voorstel';
    },
    async speurWisNaam(cirkel) {
      const ik = lees(DEMO_SESSIE, null), st = speurStore();
      if (!ik) return;
      let g = null;
      const v = st.voorstellen.find(x => x.cirkel === cirkel && x.door === ik);
      if (v) { g = v.gezocht; st.voorstellen = st.voorstellen.filter(x => x !== v); }
      else {
        const c = st.cirkels.find(x => x.id === cirkel);     // DEMO: logged in = comité, so any circle
        if (c) { g = c.gezocht; Object.assign(c, { gezocht: null, deelnemer: null, genoemd_door: null }); }
      }
      const p = st.gezochten.find(x => x.id === g);
      if (p && p.door === ik && Date.parse(p.aangemaakt) > Date.now() - 864e5
        && !st.cirkels.some(c => c.gezocht === g) && !st.voorstellen.some(x => x.gezocht === g)) st.gezochten = st.gezochten.filter(x => x !== p);
      speurBewaar(st);
    },
    async speurLink(persoon, aan) {
      const ik = lees(DEMO_SESSIE, null), st = speurStore(), p = st.gezochten.find(x => 'p:' + x.id === persoon || x.id === persoon);
      if (!ik || !p) return;
      const naam = voornaamVan(speurRecords(), lees(DEMO_SESSIE, null)), vandaag = new Date().toLocaleDateString('sv');
      if (aan && !klaar(p) && (!linkActief(p) || p.link_door === ik)) {
        Object.assign(p, { link_door: ik, link_wie: null, link_op: nu() });
        st.momenten ||= [];
        if (!st.momenten.some(m => m.gezocht === p.id && m.soort === 'link' && m.op === vandaag))
          st.momenten.push({ id: demoId('k'), gezocht: p.id, deelnemer: null, soort: 'link', op: vandaag, batch: null, door: naam, via: naam, aangemaakt: nu() });
      }
      if (!aan) {
        if (p.link_door === ik && p.link_op) st.momenten = (st.momenten || []).filter(m => !(m.gezocht === p.id && m.soort === 'link' && m.op === p.link_op.slice(0, 10) && m.via === naam));
        Object.assign(p, { link_door: null, link_wie: null, link_op: null });
      }
      speurBewaar(st);
    },
    async speurMeld(cirkel, reden = '') {
      const st = speurStore(), c = st.cirkels.find(x => x.id === cirkel && !x.gemeld && (x.gezocht || x.deelnemer));
      if (!c) return;
      Object.assign(c, { gemeld: true, melding: reden.trim().slice(0, 500) || null, gemeld_door: (await demo.ik())?.voornaam || lees(DEMO_SESSIE, null), gemeld_op: nu() });
      speurBewaar(st);
    },
    async speurBeheer() {
      if (!lees(DEMO_SESSIE, null)) throw fout('sessie', MELD.sessie);
      const st = speurStore(), recs = speurRecords();
      const genoemd = new Set([...st.cirkels.map(c => c.deelnemer), ...st.voorstellen.map(v => v.deelnemer)].filter(Boolean));
      return {
        dossiers: st.dossiers.slice().sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt)).map(o => ({ ...o,
          beeld: o.beeld || o.pad, foto: o.foto || null, album: o.album || null,
          ...(o.foto ? (f => ({ foto_status: f?.status || null,
            deler: f ? (f.toon_naam ? voornaamVan(recs, f.auteur) : 'iemand van de club') : null }))(fotosStore().find(f => f.id === o.foto)) : {}),
          cirkels: st.cirkels.filter(c => c.dossier === o.id).sort((a, b) => a.nr - b.nr).map(c => ({
            id: c.id, nr: c.nr, x: c.x, y: c.y, r: c.r, wie: sleutelVan(c.gezocht, c.deelnemer),
            genoemd_door: c.genoemd_door ? voornaamVan(recs, c.genoemd_door) : null,
            gemeld: c.gemeld, melding: c.melding, gemeld_door: c.gemeld_door, gemeld_op: c.gemeld_op })) })),
        personen: st.gezochten.map(p => ({ id: 'p:' + p.id, voornaam: p.voornaam, achternaam: p.achternaam || null, bijnaam: p.bijnaam || null,
          status: p.status, link_naam: linkActief(p) ? (p.link_door ? voornaamVan(recs, p.link_door) : p.link_wie || null) : null, link_op: linkActief(p) ? p.link_op : null,
          door: p.door ? voornaamVan(recs, p.door) : null, aangemaakt: p.aangemaakt, geboortejaar: p.geboortejaar || null, bron: p.bron || 'speurtocht',
          ...(demoSpel() ? {} : { adressen: (st.adressen[p.id] || []).slice().sort((a, b) => a.adres.localeCompare(b.adres)),
            telefoon: st.contact[p.id]?.telefoon || null, notitie: st.contact[p.id]?.notitie || null }) }))
          .sort((a, b) => (a.voornaam + (a.achternaam || '')).localeCompare(b.voornaam + (b.achternaam || ''))),
        deelnemers: [...genoemd].filter(id => recs.has(id)).map(id => {
          const r = recs.get(id);
          return { id: 'd:' + id, voornaam: r.voornaam, achternaam: r.achternaam || null, bijnaam: r.bijnaam || null, deelnemer: id };
        }),
        voorstellen: st.voorstellen.map(v => ({ id: v.id, cirkel: v.cirkel, wie: sleutelVan(v.gezocht, v.deelnemer), door: v.door_naam, aangemaakt: v.aangemaakt })),
        nee: st.nee,
        fotovoorstellen: fotosStore().filter(f => f.speur === 'voorgesteld' && f.status === 'geplaatst' && !st.dossiers.some(o => o.foto === f.id))
          .map(f => ({ id: f.id, pad: f.pad, titel: f.titel, speltak: f.speltak, jaar: f.jaar, groot: !!f.groot, breedte: f.breedte || 1600,
            hoogte: f.hoogte || 1067, aangemaakt: f.aangemaakt, deler: voornaamVan(recs, f.auteur) })),
      };
    },
    // { titel, speltak, jaar, groot, klein (JPEG blobs), breedte, hoogte }; starts as concept.
    async speurNieuwDossier({ titel = '', speltak = null, jaar = null, groot, klein, breedte, hoogte }) {
      const st = speurStore(), id = demoId('d'), pad = 'speurtocht/' + id;
      if (groot) demoBestanden.set(pad + '.jpg', URL.createObjectURL(groot));
      if (klein) demoBestanden.set(pad + '-klein.jpg', URL.createObjectURL(klein));
      st.dossiers.push({ id, pad, titel: titel.trim().slice(0, 80), speltak: speltak || null, jaar: jaar || null, breedte, hoogte,
        status: 'concept', door: (await demo.ik())?.voornaam || lees(DEMO_SESSIE, null), aangemaakt: nu() });
      speurBewaar(st);
      return id;
    },
    async speurBewerkDossier(id, { titel = '', speltak = null, jaar = null, status = null }) {
      const st = speurStore(), o = st.dossiers.find(x => x.id === id);
      if (!o) return;
      Object.assign(o, { titel: titel.trim().slice(0, 80), speltak: speltak || null, jaar: jaar || null, status: status || o.status });
      speurBewaar(st);
    },
    async speurVerwijderDossier(id) {
      const st = speurStore(), o = st.dossiers.find(x => x.id === id);
      if (!o) return;
      // Made from a photo: that photo stays and may be proposed again. An album copy goes.
      schrijf(DEMO_FOTOS, fotosStore().filter(f => f.id !== o.album).map(f => f.id === o.foto ? { ...f, speur: null } : f));
      const weg = new Set(st.cirkels.filter(c => c.dossier === id).map(c => c.id));
      st.dossiers = st.dossiers.filter(x => x !== o);
      st.cirkels = st.cirkels.filter(c => !weg.has(c.id));
      st.voorstellen = st.voorstellen.filter(v => !weg.has(v.cirkel));
      speurBewaar(st);
    },
    // lijst: [{ id?, x, y, r }] in order; circles not in the list go, names stay with their circle.
    async speurBewaarCirkels(dossier, lijst) {
      const st = speurStore(), oud = new Map(st.cirkels.filter(c => c.dossier === dossier).map(c => [c.id, c]));
      const klem = (v, a, b) => Math.min(b, Math.max(a, +v));
      const nieuw = lijst.map((e, i) => ({ ...(oud.get(e.id) || { id: demoId('c'), dossier, gezocht: null, deelnemer: null, genoemd_door: null,
        gemeld: false, melding: null, gemeld_door: null, gemeld_op: null }), nr: i + 1, x: klem(e.x, 0, 1), y: klem(e.y, 0, 1), r: klem(e.r, 0.003, 0.5) }));
      const blijft = new Set(nieuw.map(c => c.id));
      st.cirkels = [...st.cirkels.filter(c => c.dossier !== dossier), ...nieuw];
      st.voorstellen = st.voorstellen.filter(v => !oud.has(v.cirkel) || blijft.has(v.cirkel));
      speurBewaar(st);
    },
    async speurNieuwePersoon({ voornaam, achternaam = '', bijnaam = '' }) {
      if (!String(voornaam || '').trim()) throw fout('voornaam', 'Vul in elk geval een voornaam in.');
      const st = speurStore(), id = demoId('p');
      st.gezochten.push({ id, voornaam: voornaam.trim().slice(0, 60), achternaam: achternaam.trim().slice(0, 80), bijnaam: bijnaam.trim().slice(0, 40),
        status: 'gezocht', link_door: null, link_op: null, door: lees(DEMO_SESSIE, null), aangemaakt: nu() });
      speurBewaar(st);
      return 'p:' + id;
    },
    async speurBewerkPersoon(persoon, { voornaam, achternaam = '', bijnaam = '', status = null, geboortejaar = null }) {
      const st = speurStore(), p = st.gezochten.find(x => 'p:' + x.id === persoon);
      if (!p) return;
      if (!String(voornaam || '').trim()) throw fout('voornaam', 'Vul in elk geval een voornaam in.');
      // geboortejaar: null leaves it as it is, 0 clears it (like the schema).
      if (geboortejaar && !(geboortejaar >= 1900 && geboortejaar <= 2030)) throw fout('geboortejaar', MELD.geboortejaar);
      Object.assign(p, { voornaam: voornaam.trim().slice(0, 60), achternaam: achternaam.trim().slice(0, 80), bijnaam: bijnaam.trim().slice(0, 40),
        status: status || p.status, geboortejaar: geboortejaar == null ? p.geboortejaar ?? null : geboortejaar || null });
      speurBewaar(st);
    },
    // An e-mail address is added to the person's addresses (since 5 December 2026); empty leaves them alone.
    async speurContact(persoon, { email = '', telefoon = '', notitie = '' }) {
      if (email?.trim()) await this.adresZet(persoon, email, 'toevoegen');
      const st = speurStore(), id = persoon.replace(/^p:/, '');
      const k = { email: null, telefoon: telefoon?.trim().slice(0, 40) || null, notitie: notitie?.trim().slice(0, 2000) || null };
      if (k.telefoon || k.notitie) st.contact[id] = k; else delete st.contact[id];
      speurBewaar(st);
    },
    async speurVerwijderPersoon(persoon) {
      const st = speurStore(), id = persoon.replace(/^p:/, '');
      st.gezochten = st.gezochten.filter(p => p.id !== id);
      st.cirkels.forEach(c => { if (c.gezocht === id) Object.assign(c, { gezocht: null, genoemd_door: null }); });
      st.voorstellen = st.voorstellen.filter(v => v.gezocht !== id);
      st.nee = st.nee.filter(([a, b]) => a !== id && b !== id);
      delete st.contact[id];
      delete st.adressen[id];
      st.momenten = st.momenten.filter(m => m.gezocht !== id);
      speurBewaar(st);
    },
    async speurSamenvoegen(van, naar) {
      const st = speurStore(), v = van.replace(/^p:/, ''), n = naar.replace(/^p:/, '');
      const pv = st.gezochten.find(p => p.id === v), pn = st.gezochten.find(p => p.id === n);
      if (!pv || !pn || v === n) return;
      st.cirkels.forEach(c => { if (c.gezocht === v) c.gezocht = n; });
      st.voorstellen.forEach(x => { if (x.gezocht === v) x.gezocht = n; });
      st.voorstellen = st.voorstellen.filter(x => !st.cirkels.some(c => c.id === x.cirkel && x.gezocht && c.gezocht === x.gezocht));
      const kv = st.contact[v], kn = st.contact[n];
      if (kv) st.contact[n] = { email: kn?.email || kv.email, telefoon: kn?.telefoon || kv.telefoon,
        notitie: [kn?.notitie, kv.notitie].filter(Boolean).join(' · ').slice(0, 500) || null };
      delete st.contact[v];
      const al = new Set((st.adressen[n] ||= []).map(a => a.adres));
      st.adressen[n].push(...(st.adressen[v] || []).filter(a => !al.has(a.adres)));
      delete st.adressen[v];
      st.momenten = st.momenten.filter(m => m.gezocht !== v || !st.momenten.some(x => x.gezocht === n && x.soort === m.soort && x.op === m.op))
        .map(m => m.gezocht === v ? { ...m, gezocht: n } : m);
      (st.gebeurtenissen ||= []).forEach(e => { if (e.gezocht === v) e.gezocht = n; });
      if (pv.bron === 'uitgeschreven') pn.bron = 'uitgeschreven';
      pn.geboortejaar ??= pv.geboortejaar ?? null;
      if (pn.status === 'gezocht') pn.status = pv.status;
      if ((pv.bron || 'speurtocht') === 'speurtocht' && pn.bron !== 'uitgeschreven') pn.bron = 'speurtocht';
      if (!pn.bijnaam) pn.bijnaam = pv.bijnaam;
      if (!pn.link_op) Object.assign(pn, { link_door: pv.link_door, link_wie: pv.link_wie || null, link_op: pv.link_op });
      st.gezochten = st.gezochten.filter(p => p !== pv);
      st.nee = st.nee.filter(([a, b]) => a !== v && b !== v);
      speurBewaar(st);
    },
    // A person turned out to be registered: deelnemer = the id from inschrijvingen().
    async speurKoppel(persoon, deelnemer) {
      const st = speurStore(), id = persoon.replace(/^p:/, '');
      if (!speurRecords().has(deelnemer)) throw fout('weg', MELD.weg);
      st.cirkels.forEach(c => { if (c.gezocht === id) Object.assign(c, { gezocht: null, deelnemer }); });
      st.voorstellen.forEach(x => { if (x.gezocht === id) Object.assign(x, { gezocht: null, deelnemer }); });
      st.voorstellen = st.voorstellen.filter(x => !st.cirkels.some(c => c.id === x.cirkel && x.deelnemer && c.deelnemer === x.deelnemer));
      st.momenten = st.momenten.filter(m => m.gezocht !== id || !st.momenten.some(x => x.deelnemer === deelnemer && x.soort === m.soort && x.op === m.op))
        .map(m => m.gezocht === id ? { ...m, gezocht: null, deelnemer } : m);
      (st.gebeurtenissen ||= []).forEach(e => { if (e.gezocht === id) Object.assign(e, { gezocht: null, deelnemer }); });
      const bron = st.gezochten.find(p => p.id === id)?.bron || 'speurtocht';
      const noot = st.contact[id]?.notitie?.trim();
      if (noot) (st.notities ||= {})[deelnemer] = [st.notities[deelnemer], noot].filter(Boolean).join(' · ').slice(0, 2000);
      st.gebeurtenissen.push({ gezocht: null, deelnemer, wat: 'gekoppeld', door: voornaamVan(speurRecords(), lees(DEMO_SESSIE, null)), op: new Date().toISOString(),
        waarde: { mail: 'uit het mailbestand', uitgeschreven: 'had zich eerder uitgeschreven' }[bron] || 'uit de Speurtocht' });
      st.gezochten = st.gezochten.filter(p => p.id !== id);
      st.nee = st.nee.filter(([a, b]) => a !== id && b !== id);
      delete st.contact[id];
      delete st.adressen[id];
      speurBewaar(st);
    },
    // ---- Iedereen ----
    async iedereen() {
      if (!lees(DEMO_SESSIE, null)) throw fout('sessie', MELD.sessie);
      const st = speurStore(), park = geparkeerdLijst(), middag = d => d + 'T12:00:00';
      const afgeleid = (await demo.inschrijvingen()).flatMap(r => [
        { deelnemer: r.id, wat: 'ingeschreven', waarde: r.erbij_sinds === r.sinds ? r.erbij : null, op: middag(r.sinds) },
        r.erbij_sinds > r.sinds && { deelnemer: r.id, wat: 'erbij', waarde: r.erbij, op: middag(r.erbij_sinds) },
        r.betaald && { deelnemer: r.id, wat: 'betaald', op: middag(r.betaald) },
        park[r.id] && { deelnemer: r.id, wat: 'geparkeerd', waarde: park[r.id].reden, door: park[r.id].door, op: middag(park[r.id].op) },
      ].filter(Boolean));
      return { notities: { ...(st.notities || {}) }, momenten: st.momenten.map(({ gezocht, deelnemer, ...m }) => ({ ...m, wie: gezocht ? 'p:' + gezocht : deelnemer }))
        .sort((a, b) => a.op.localeCompare(b.op) || a.aangemaakt.localeCompare(b.aangemaakt)),
        gebeurtenissen: [...afgeleid, ...(st.gebeurtenissen || [])].map(({ gezocht, deelnemer, ...e }) => ({ door: null, waarde: null, ...e, wie: gezocht ? 'p:' + gezocht : deelnemer }))
          .sort((a, b) => a.op.localeCompare(b.op)) };
    },
    async contactMarkeer(lijst, soort, op) {
      const st = speurStore(), batch = demoId('b'), door = voornaamVan(speurRecords(), lees(DEMO_SESSIE, null));
      for (const w of lijst) {
        const g = w.startsWith('p:') ? w.slice(2) : null, d = g ? null : w;
        if (g ? !st.gezochten.some(p => p.id === g) : !speurRecords().has(d)) continue;
        if (st.momenten.some(m => (g ? m.gezocht === g : m.deelnemer === d) && m.soort === soort && m.op === op)) continue;
        st.momenten.push({ id: demoId('k'), gezocht: g, deelnemer: d, soort, op, batch, door, aangemaakt: nu() });
        if (g) demoStatus(st, g);
      }
      speurBewaar(st);
      return batch;
    },
    async speurLinkComite(persoon, via, op) {
      const st = speurStore(), id = persoon.replace(/^p:/, ''), p = st.gezochten.find(x => x.id === id), v = String(via || '').trim() || null;
      if (!p) throw fout('weg', 'Die persoon staat niet meer op de lijst.');
      if ((v && v.length > 60) || !op) throw fout('invoer', 'Vul een naam (max. 60 tekens) en een datum in.');
      st.momenten = st.momenten.filter(m => !(m.gezocht === id && m.soort === 'link' && m.op === op));
      st.momenten.push({ id: demoId('k'), gezocht: id, deelnemer: null, soort: 'link', op, batch: null,
        door: voornaamVan(speurRecords(), lees(DEMO_SESSIE, null)), via: v, aangemaakt: nu() });
      if (v) Object.assign(p, { link_door: null, link_wie: v, link_op: [new Date(op + 'T12:00').toISOString(), p.link_op].filter(Boolean).sort().pop() });
      demoStatus(st, id);
      speurBewaar(st);
    },
    async deelnemerNotitie(id, notitie) {
      const st = speurStore(), t = String(notitie || '').trim().slice(0, 2000);
      st.notities ||= {};
      if (t) st.notities[id] = t; else delete st.notities[id];
      speurBewaar(st);
    },
    async contactWeg({ batch = null, moment = null } = {}) {
      const st = speurStore(), weg = st.momenten.filter(m => (batch && m.batch === batch) || (moment && m.id === moment));
      st.momenten = st.momenten.filter(m => !weg.includes(m));
      weg.forEach(m => m.gezocht && demoStatus(st, m.gezocht));
      speurBewaar(st);
    },
    async adresZet(persoon, adres, actie) {
      const st = speurStore(), id = persoon.replace(/^p:/, ''), a = String(adres || '').trim().toLowerCase();
      const lijst = st.adressen[id] ||= [];
      if (actie === 'toevoegen') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a) || a.length > 200) throw fout('adres', MELD.adres);
        if (!lijst.some(x => x.adres === a)) lijst.push({ adres: a, terug_op: null });
      } else if (actie === 'weg') st.adressen[id] = lijst.filter(x => x.adres !== a);
      else lijst.filter(x => x.adres === a).forEach(x => { x.terug_op = actie === 'terug' ? new Date().toLocaleDateString('sv') : null; });
      demoStatus(st, id);
      speurBewaar(st);
    },
    async speurNietDubbel(een, ander) {
      const st = speurStore(), [a, b] = [een.replace(/^p:/, ''), ander.replace(/^p:/, '')].sort();
      if (!st.nee.some(([x, y]) => x === a && y === b)) st.nee.push([a, b]);
      speurBewaar(st);
    },
    async speurVoorstel(id, aannemen) {
      const st = speurStore(), v = st.voorstellen.find(x => x.id === id);
      if (!v) return;
      if (aannemen) {
        Object.assign(st.cirkels.find(c => c.id === v.cirkel) || {}, { gezocht: v.gezocht, deelnemer: v.deelnemer, genoemd_door: v.door });
        st.voorstellen = st.voorstellen.filter(x => x.cirkel !== v.cirkel);
      } else st.voorstellen = st.voorstellen.filter(x => x !== v);
      speurBewaar(st);
    },
    async speurMelding(cirkel, actie) {
      const st = speurStore(), c = st.cirkels.find(x => x.id === cirkel);
      if (!c) return;
      Object.assign(c, { gemeld: false, melding: null, gemeld_door: null, gemeld_op: null });
      if (actie === 'wissen') { Object.assign(c, { gezocht: null, deelnemer: null, genoemd_door: null }); st.voorstellen = st.voorstellen.filter(v => v.cirkel !== cirkel); }
      speurBewaar(st);
    },
    // ---- link with Foto's ----
    async speurStelVoor(foto, aan) {
      const ik = lees(DEMO_SESSIE, null), st = speurStore();
      schrijf(DEMO_FOTOS, fotosStore().map(f => f.id === foto && f.auteur === ik && f.status !== 'afgewezen' && !['nee', 'dossier'].includes(f.speur)
        && !st.dossiers.some(o => o.foto === f.id) ? { ...f, speur: aan ? 'voorgesteld' : null } : f));
    },
    async speurVanFoto(foto) {
      const f = fotosStore().find(x => x.id === foto && x.status === 'geplaatst');
      if (!f) throw fout('weg', MELD.weg);
      const st = speurStore(), al = st.dossiers.find(o => o.foto === foto);
      if (al) return al.id;
      const id = demoId('d');
      // No caption: the title of its herinnering.
      const titel = f.titel || verhalenStore().find(v => v.id === f.verhaal)?.titel || '';
      st.dossiers.push({ id, pad: f.pad, beeld: f.groot ? f.pad + '-groot' : null, titel, speltak: f.speltak || null, jaar: f.jaar || null,
        breedte: f.breedte || 1600, hoogte: f.hoogte || 1067, status: 'concept', door: (await demo.ik())?.voornaam || lees(DEMO_SESSIE, null), aangemaakt: nu(), foto });
      speurBewaar(st);
      schrijf(DEMO_FOTOS, fotosStore().map(x => x.id === foto ? { ...x, speur: 'dossier' } : x));
      return id;
    },
    async speurFotoNee(foto) { schrijf(DEMO_FOTOS, fotosStore().map(f => f.id === foto && f.speur === 'voorgesteld' ? { ...f, speur: 'nee' } : f)); },
    async speurAlbum(dossier, aan) {
      const st = speurStore(), o = st.dossiers.find(x => x.id === dossier);
      if (!o || o.foto) return;
      if (aan && !o.album) {
        const id = demoId('f');
        const pad = o.beeld?.startsWith(`speurtocht/${o.id}-`) ? o.beeld : o.pad;   // the latest version, like live
        // Its own placed herinnering, "gedeeld door het comité" (live: the fotos_herinnering trigger).
        const ik = lees(DEMO_SESSIE, null), verhaal = demoId('h'), jaar = o.jaar >= 1990 ? o.jaar : null;
        schrijf(DEMO_VERHALEN, [...verhalenStore(), { id: verhaal, auteur: ik, titel: '', tekst: '', speltak: o.speltak || null, jaar,
          toon_naam: false, status: 'geplaatst', aangemaakt: nu(), bijgewerkt: nu() }]);
        schrijf(DEMO_FOTOS, [...fotosStore(), { id, pad, groep: verhaal, verhaal, volgorde: 1, auteur: ik, titel: o.titel, speltak: o.speltak,
          jaar, toon_naam: false, status: 'geplaatst', aangemaakt: nu(), breedte: o.breedte, hoogte: o.hoogte }]);
        o.album = id;
      } else if (!aan && o.album) {
        const verhaal = fotosStore().find(f => f.id === o.album)?.verhaal;
        schrijf(DEMO_FOTOS, fotosStore().filter(f => f.id !== o.album));
        if (verhaal && !fotosStore().some(f => f.verhaal === verhaal)) demoHerinneringWeg(verhaal);
        o.album = null;
      }
      speurBewaar(st);
    },
    async speurMiniatuur(beeld, klein) { demoBestanden.set(beeld + '-klein.jpg', URL.createObjectURL(klein)); },
    async speurOrigineel(dossier) {
      const st = speurStore(), o = st.dossiers.find(x => x.id === dossier);
      if (!o?.beeld?.startsWith(`speurtocht/${dossier}-`)) return;
      o.beeld = null;
      if (o.album) schrijf(DEMO_FOTOS, fotosStore().map(f => f.id === o.album ? { ...f, pad: o.pad } : f));
      speurBewaar(st);
    },
    async speurNieuwBeeld(dossier, blob, oud, klein) {
      const st = speurStore(), o = st.dossiers.find(x => x.id === dossier), nieuw = `speurtocht/${dossier}-${Date.now()}`;
      if (!o) return;
      demoBestanden.set(nieuw + '.jpg', URL.createObjectURL(blob));
      if (klein) demoBestanden.set(nieuw + '-klein.jpg', URL.createObjectURL(klein));
      o.beeld = nieuw;
      if (o.album) schrijf(DEMO_FOTOS, fotosStore().map(f => f.id === o.album ? { ...f, pad: nieuw } : f));
      speurBewaar(st);
    },
  };

  const demo = {
    async deelnemers() {
      const p = geparkeerdLijst();
      const recs = [...voorbeeldVol(), ...alle()].filter(r => !p[r.id || r.email]);
      const pf = lees(DEMO_SESSIE, null) ? profielStore() : [];     // faces only for logged-in users
      const ik = lees(DEMO_SESSIE, null), comite = new Set([ik, ...comiteLijst().map(c => c.email)]);
      const personen = recs.map(r => ({ ...publiek(r), foto_toen: profielPad(pf, r.email, 'toen'), foto_nu: profielPad(pf, r.email, 'nu'),
        comite: ik ? comite.has(r.email) : null }))
        .map((p, i) => ({ ...p, insignes: ik && (p.voornaam || p.achternaam || p.bijnaam)
          ? behaald(demoInsignes(recs[i].email)) : null }));
      return { totaal: recs.length, erbij: telErbij(recs), personen: personen.filter(zichtbaar) };
    },
    async vraagCode(email, { nieuw = false } = {}) {
      const bekend = alle().some(r => r.email === norm(email));
      if (nieuw && lees(DEMO_GEBLOKKEERD, []).some(g => g.email === norm(email))) throw fout('geblokkeerd', MELD.geblokkeerd);
      if (nieuw && bekend) throw fout('bestaat', MELD.bestaat);
      if (!nieuw && !bekend && !comiteLijst().some(c => c.email === norm(email))) throw fout('onbekend', MELD.onbekend);
    },
    async bevestig(email, code) {
      if (String(code).trim() !== DEMO_CODE) throw fout('code', MELD.code);
      schrijf(DEMO_SESSIE, norm(email));
    },
    ingelogd: () => !!lees(DEMO_SESSIE, null),
    email: () => lees(DEMO_SESSIE, null),
    async ik() {
      const email = lees(DEMO_SESSIE, null);
      return email ? metBetaald(alle().find(r => r.email === email)) || null : null;
    },
    async bewaar(rec) {
      const email = lees(DEMO_SESSIE, null);
      if (!email) throw fout('sessie', MELD.sessie);
      const list = alle();
      const i = list.findIndex(r => r.email === email);
      const vandaag = new Date().toLocaleDateString('sv');  // local YYYY-MM-DD
      const oud = i >= 0 ? metBetaald(list[i]) : null;
      const erbij = rec.erbij || oud?.erbij || 'ja';
      const nieuw = { ...rec, email, sinds: oud ? oud.sinds : vandaag, erbij,
        erbij_sinds: oud && oud.erbij === erbij ? oud.erbij_sinds : vandaag };
      delete nieuw.id; delete nieuw.betaald;
      const g = lees(DEMO_ERBIJ, {}); delete g[email]; schrijf(DEMO_ERBIJ, g);
      if (i >= 0) list[i] = nieuw; else list.push(nieuw);
      schrijf(DEMO_KEY, list);
      return metBetaald(nieuw);
    },
    async uitschrijven() {
      const email = lees(DEMO_SESSIE, null);
      const ik = alle().find(r => r.email === email);
      if (ik?.voornaam?.trim()) {   // only the name stays on Iedereen (status nee), like verwijder_mij()
        const st = speurStore(), id = demoId('p');
        st.gezochten.push({ id, voornaam: ik.voornaam.trim(), achternaam: (ik.achternaam || '').trim(), bijnaam: '', status: 'nee',
          link_door: null, link_op: null, door: null, aangemaakt: new Date().toISOString(), bron: 'uitgeschreven' });
        (st.gebeurtenissen ||= []).push({ gezocht: id, deelnemer: null, wat: 'uitgeschreven', op: new Date().toISOString() });
        speurBewaar(st);
      }
      schrijf(DEMO_KEY, alle().filter(r => r.email !== email));
      schrijf(DEMO_PROFIEL, profielStore().filter(x => x.auteur !== email));
      schrijf(DEMO_REACTIES, reactiesStore().filter(x => x.auteur !== email));
      speurVergeet(email);
      spelVergeet(email);
      schrijf(DEMO_SESSIE, null);
    },
    async uitloggen() { schrijf(DEMO_SESSIE, null); },
    // In DEMO everyone who is logged in is a comité member, so the page can be tried out.
    async beheerder() { return !!lees(DEMO_SESSIE, null) && !demoSpel(); },
    async rol() { return lees(DEMO_SESSIE, null) && !demoSpel() ? (demoGewoon() ? 'beheerder' : 'hoofdbeheerder') : null; },
    async comite() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const lijst = comiteLijst().filter(c => c.email !== ik);
      const aan = lees(DEMO_DAGMAIL, ['ruud@voorbeeld.nl']);
      return [{ email: ik, rol: 'hoofdbeheerder', toegevoegd_door: null, toegevoegd_op: '2026-11-19' }, ...lijst]
        .map(c => ({ ...c, naam: demoNaam(c.email), dagmail: aan.includes(c.email) }));
    },
    // Daily update by mail for yourself (Beheer > Comité); in DEMO nothing is sent.
    async zetDagmail(aan) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const lijst = lees(DEMO_DAGMAIL, ['ruud@voorbeeld.nl']).filter(e => e !== ik);
      schrijf(DEMO_DAGMAIL, aan ? [...lijst, ik] : lijst);
    },
    async comiteToevoegen(email) {
      const a = norm(email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw fout('adres', MELD.adres);
      const lijst = comiteLijst();
      if (a === lees(DEMO_SESSIE, null) || lijst.some(c => c.email === a)) return;
      const ik = await this.ik();
      lijst.push({ email: a, rol: 'beheerder', toegevoegd_door: ik?.voornaam || lees(DEMO_SESSIE, null), toegevoegd_op: new Date().toLocaleDateString('sv') });
      schrijf(DEMO_COMITE, lijst);
      rolGebeurtenis(a, 'comite', 'beheerder');
    },
    async verwijder(id, { blokkeer = false, reden = '' } = {}) {
      const ik = lees(DEMO_SESSIE, null);
      const r = (await this.inschrijvingen()).find(x => x.id === id);
      if (!r) return;
      if (r.email === ik) throw fout('zelf', MELD.zelf);
      if (blokkeer) {
        if (comiteLijst().some(c => c.email === r.email)) throw fout('comitelid', MELD.comitelid);
        const lijst = lees(DEMO_GEBLOKKEERD, []).filter(g => g.email !== r.email);
        const mij = await this.ik();
        lijst.unshift({ email: r.email, reden: reden.trim() || null, door: mij?.voornaam || ik, op: new Date().toLocaleDateString('sv') });
        schrijf(DEMO_GEBLOKKEERD, lijst);
      }
      if (id.startsWith('voorbeeld-')) schrijf(DEMO_WEG, [...weg(), id]);
      else schrijf(DEMO_KEY, alle().filter(x => x.email !== r.email));
      schrijf(DEMO_PROFIEL, profielStore().filter(x => x.auteur !== r.email));
      schrijf(DEMO_REACTIES, reactiesStore().filter(x => x.auteur !== r.email));
      speurVergeet(id);
      spelVergeet(r.email);
    },
    async geblokkeerde() { return lees(DEMO_GEBLOKKEERD, []); },
    async deblokkeer(email) { schrijf(DEMO_GEBLOKKEERD, lees(DEMO_GEBLOKKEERD, []).filter(g => g.email !== norm(email))); },
    async parkeer(id, reden = '') {
      const ik = lees(DEMO_SESSIE, null);
      const r = (await this.inschrijvingen()).find(x => x.id === id);
      if (!r) return null;
      if (r.email === ik) throw fout('zelf_parkeren', MELD.zelf_parkeren);
      if (comiteLijst().some(c => c.email === r.email)) throw fout('comite_parkeren', MELD.comite_parkeren);
      const lijst = geparkeerdLijst(), mij = await this.ik();
      lijst[id] = { reden: reden.trim() || null, door: lijst[id]?.door || mij?.voornaam || ik, op: lijst[id]?.op || new Date().toLocaleDateString('sv') };
      schrijf(DEMO_GEPARKEERD, lijst);
      return lijst[id];
    },
    async geefVrij(id) { const lijst = geparkeerdLijst(); delete lijst[id]; schrijf(DEMO_GEPARKEERD, lijst); },
    async aantalVerhalen() {
      const fotos = fotosStore();
      return verhalenStore().filter(v => v.status === 'geplaatst' && ((v.tekst || '').trim() || fotos.some(f => f.verhaal === v.id && f.status === 'geplaatst'))).length;
    },
    // ---- herinneringen (verhalen and photos together) ----
    async herinneringen() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const fotos = fotosStore();
      return verhalenStore().filter(v => v.status === 'geplaatst' || v.auteur === ik)
        .map(v => demoHerinnering(v, ik, fotos))
        .filter(h => h.eigen || h.tekst.trim() || h.fotos.length)
        .sort((a, b) => b.aangemaakt.localeCompare(a.aangemaakt));
    },
    // New herinnering (no id) or a change to your own. A new title or text waits for the comité
    // again; speltak, year and showing your name do not. Returns the id.
    async bewaarHerinnering(h) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const lijst = verhalenStore();
      const velden = { titel: (h.titel || '').trim().slice(0, 80), tekst: (h.tekst || '').trim().slice(0, 3000), speltak: h.speltak || null,
        jaar: h.jaar || null, toon_naam: !!h.toon_naam };
      const opnieuw = { status: 'nieuw', toelichting: null, melding: null, gemeld_door: null, gemeld_op: null, bijgewerkt: nu() };
      let v = lijst.find(x => x.id === h.id && x.auteur === ik);
      if (v) {
        const anders = v.titel !== velden.titel || v.tekst !== velden.tekst;
        Object.assign(v, velden, anders ? opnieuw : {});
      } else lijst.push(v = { id: demoId('h'), auteur: ik, aangemaakt: nu(), ...velden, ...opnieuw });
      schrijf(DEMO_VERHALEN, lijst);
      schrijf(DEMO_FOTOS, fotosStore().map(f => f.verhaal === v.id ? { ...f, speltak: v.speltak, jaar: v.jaar, toon_naam: v.toon_naam } : f));
      return v.id;
    },
    // Photos for a herinnering of your own: items [{ groot, klein, extra?, speur?, titel, breedte, hoogte }].
    // Returns the new ids. Each waits for the comité (placed with the herinnering, or on its own when added later).
    async voegFotosToe(verhaal, items, voortgang = () => {}) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const v = verhalenStore().find(x => x.id === verhaal && x.auteur === ik);
      if (!v) throw fout('weg', MELD.weg);
      const ids = [];
      for (const [i, it] of items.entries()) {
        const lijst = fotosStore();
        if (demoFotosGeteld(ik, lijst) >= demoFotosMax(ik)) throw fout('max', MELD.max);
        const erin = lijst.filter(f => f.verhaal === verhaal && f.status !== 'afgewezen');
        if (erin.length >= MAX_PER_HERINNERING) throw fout('max10', MELD.max10);
        voortgang(i);
        const id = demoId('f'), pad = `demo/${id}`;
        demoBestanden.set(pad + '.jpg', URL.createObjectURL(it.groot));
        demoBestanden.set(pad + '-klein.jpg', URL.createObjectURL(it.klein));
        if (it.speur && it.extra) demoBestanden.set(pad + '-groot.jpg', URL.createObjectURL(it.extra));
        lijst.push({ id, pad, groep: verhaal, verhaal, volgorde: Math.max(-1, ...erin.map(f => f.volgorde || 0)) + 1, auteur: ik,
          titel: (it.titel || '').trim().slice(0, 80), speltak: v.speltak, jaar: v.jaar, toon_naam: v.toon_naam, status: 'nieuw',
          aangemaakt: nu(), bijgewerkt: nu(), breedte: it.breedte, hoogte: it.hoogte, speur: it.speur ? 'voorgesteld' : null, groot: !!(it.speur && it.extra) });
        schrijf(DEMO_FOTOS, lijst);
        ids.push(id);
      }
      voortgang(items.length);
      return ids;
    },
    // Order and captions: lijst [{ id, titel }] in the new order. No new review.
    async bewerkFotos(verhaal, lijst) {
      const fotos = fotosStore();
      lijst.forEach((x, i) => { const f = fotos.find(y => y.id === x.id && y.verhaal === verhaal); if (f) Object.assign(f, { volgorde: i + 1, titel: (x.titel || '').trim().slice(0, 80) }); });
      schrijf(DEMO_FOTOS, fotos);
    },
    // Your own herinnering, with its photos (and a dossier made from one of them).
    async verwijderHerinnering(id) {
      const ik = lees(DEMO_SESSIE, null);
      if (!verhalenStore().some(v => v.id === id && v.auteur === ik)) return;
      for (const f of fotosStore().filter(f => f.verhaal === id)) await this.verwijderFoto(f.id);
      demoHerinneringWeg(id);
    },
    async herinneringenTeBeoordelen() {
      if (!lees(DEMO_SESSIE, null)) return [];
      const fotos = fotosStore();
      return verhalenStore().filter(v => ['nieuw', 'gemeld'].includes(v.status)
          || fotos.some(f => f.verhaal === v.id && (f.status === 'gemeld' || (f.status === 'nieuw' && v.status === 'geplaatst'))))
        .sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt))
        .map(v => {
          const lijst = fotos.filter(f => f.verhaal === v.id && f.status !== 'afgewezen')
            .sort((a, b) => (a.volgorde || 0) - (b.volgorde || 0) || a.aangemaakt.localeCompare(b.aangemaakt));
          return { id: v.id, titel: v.titel || '', tekst: v.tekst || '', speltak: v.speltak || null, jaar: v.jaar || null, toon_naam: v.toon_naam,
            status: v.status, melding: v.melding || null, gemeld_door: v.gemeld_door || null, gemeld_op: v.gemeld_op || null,
            auteur_naam: demoNaam(v.auteur) || v.auteur, comite: lijst.some(f => f.pad.startsWith('speurtocht/')),
            fotos: lijst.map(f => ({ id: f.id, pad: f.pad, titel: f.titel || '', status: f.status, melding: f.melding || null,
              gemeld_door: f.gemeld_door || null, gemeld_op: f.gemeld_op || null, breedte: f.breedte || null, hoogte: f.hoogte || null,
              bijgewerkt: f.bijgewerkt || f.aangemaakt })),
            aangemaakt: v.aangemaakt,
            bijgewerkt: [v.bijgewerkt || v.aangemaakt, ...lijst.filter(f => ['nieuw', 'gemeld'].includes(f.status)).map(f => f.bijgewerkt || f.aangemaakt)].sort().at(-1) };
        });
    },
    async magVerhalen() { const ik = lees(DEMO_SESSIE, null); return !!ik && !geparkeerdLijst()[ik]; },
    async meldVerhaal(id, reden = '') {
      const lijst = verhalenStore(), v = lijst.find(x => x.id === id && x.status === 'geplaatst');
      if (!v) return;
      const mij = await this.ik();
      Object.assign(v, { status: 'gemeld', melding: reden.trim() || null, gemeld_door: mij?.voornaam || lees(DEMO_SESSIE, null),
        gemeld_op: new Date().toLocaleDateString('sv'), bijgewerkt: nu() });
      schrijf(DEMO_VERHALEN, lijst);
    },
    async beoordeel(id, actie, { notitie = '', titel, tekst } = {}) {
      let lijst = verhalenStore();
      const v = lijst.find(x => x.id === id);
      if (!v) return;
      if (actie === 'plaatsen') {
        Object.assign(v, { status: 'geplaatst', toelichting: null, melding: null, gemeld_door: null, gemeld_op: null });
        schrijf(DEMO_FOTOS, fotosStore().map(f => f.verhaal === id && f.status === 'nieuw' ? { ...f, status: 'geplaatst', bijgewerkt: nu() } : f));
      } else if (actie === 'afwijzen') Object.assign(v, { status: 'afgewezen', toelichting: notitie.trim() || null });
      else if (actie === 'aanpassen') Object.assign(v, { titel, tekst });
      else if (actie === 'verwijderen') {
        lijst = lijst.filter(x => x !== v);
        schrijf(DEMO_FOTOS, fotosStore().filter(f => f.verhaal !== id));
        demoHerinneringWeg(id, { rij: false });
      }
      schrijf(DEMO_VERHALEN, lijst);
    },
    async aantalFotos() { const v = verhalenStore(); return fotosStore().filter(f => demoZichtbaar(f, v)).length; },
    async fotoUrls(paden) {
      const pf = profielStore();
      const groep = p => { const f = SPEUR_FOTOS[p.replace(/(-klein|-groot)?\.jpg$/, '')]; return f && groepsfoto(...f); };
      return Object.fromEntries(paden.map(p => [p, pf.find(x => x.pad + '.jpg' === p)?.data || demoBestanden.get(p) || groep(p) || plaatje(p)]));
    },
    // ---- profile photos (toen en nu) ----
    async mijnProfielfotos() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const uit = { toen: null, nu: null };
      for (const x of profielStore().filter(x => x.auteur === ik)) uit[x.soort] = { pad: x.pad, status: x.status };
      return uit;
    },
    async zetProfielfoto(soort, blob) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const data = await naarDataUrl(blob);
      schrijf(DEMO_PROFIEL, [...profielStore().filter(x => !(x.auteur === ik && x.soort === soort)),
        { pad: `profiel/demo-${Date.now()}`, auteur: ik, soort, status: 'zichtbaar', aangemaakt: nu(), bijgewerkt: nu(), data }]);
    },
    async wisProfielfoto(soort) {
      const ik = lees(DEMO_SESSIE, null);
      schrijf(DEMO_PROFIEL, profielStore().filter(x => !(x.auteur === ik && x.soort === soort)));
    },
    async meldProfielfoto(pad, reden = '') {
      const lijst = profielStore(), x = lijst.find(x => x.pad === pad && x.status === 'zichtbaar');
      if (!x) return;
      const mij = await this.ik();
      Object.assign(x, { status: 'gemeld', melding: reden.trim().slice(0, 500) || null, gemeld_door: mij?.voornaam || lees(DEMO_SESSIE, null),
        gemeld_op: new Date().toLocaleDateString('sv'), bijgewerkt: nu() });
      schrijf(DEMO_PROFIEL, lijst);
    },
    async profielfotosTeBeoordelen() {
      return profielStore().filter(x => x.status === 'gemeld').sort((a, b) => a.bijgewerkt.localeCompare(b.bijgewerkt))
        .map(({ data, auteur, ...x }) => ({ ...x, auteur_naam: demoNaam(auteur) || auteur }));
    },
    async beoordeelProfielfoto(pad, actie) {
      let lijst = profielStore();
      if (actie === 'tonen') lijst.filter(x => x.pad === pad).forEach(x => Object.assign(x, { status: 'zichtbaar', melding: null, gemeld_door: null, gemeld_op: null }));
      else if (actie === 'weghalen') lijst = lijst.filter(x => x.pad !== pad);
      schrijf(DEMO_PROFIEL, lijst);
    },
    async afgewezenFotos() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      return fotosStore().filter(f => f.auteur === ik && f.status === 'afgewezen')
        .map(f => ({ id: f.id, pad: f.pad, titel: f.titel, toelichting: f.toelichting || null }));
    },
    async verwijderFoto(id) {
      const ik = lees(DEMO_SESSIE, null);
      if (!fotosStore().some(f => f.id === id && f.auteur === ik)) return;
      const verhaal = fotosStore().find(f => f.id === id)?.verhaal;
      schrijf(DEMO_FOTOS, fotosStore().filter(f => f.id !== id));
      const v = verhalenStore().find(x => x.id === verhaal);
      if (v && !(v.tekst || '').trim() && !fotosStore().some(f => f.verhaal === verhaal)) demoHerinneringWeg(verhaal);
      // A dossier made from this photo goes with it; an album copy just leaves the album.
      const st = speurStore(), o = st.dossiers.find(x => x.foto === id);
      st.dossiers.forEach(x => { if (x.album === id) x.album = null; });
      speurBewaar(st);
      if (o) await demoSpeur.speurVerwijderDossier(o.id, null, { stil: true });
    },
    async meldFoto(id, reden = '') {
      const lijst = fotosStore(), f = lijst.find(x => x.id === id && x.status === 'geplaatst');
      if (!f) return;
      const mij = await this.ik();
      Object.assign(f, { status: 'gemeld', melding: reden.trim() || null, gemeld_door: mij?.voornaam || lees(DEMO_SESSIE, null),
        gemeld_op: new Date().toLocaleDateString('sv'), bijgewerkt: nu() });
      schrijf(DEMO_FOTOS, lijst);
    },
    async beoordeelFoto(id, actie, notitie = '') {
      let lijst = fotosStore();
      if (actie === 'plaatsen') lijst.filter(f => f.id === id).forEach(f => Object.assign(f, { status: 'geplaatst', melding: null, gemeld_door: null, gemeld_op: null }));
      else if (actie === 'afwijzen') lijst.filter(f => f.id === id && ['nieuw', 'gemeld'].includes(f.status)).forEach(f => {
        Object.assign(f, { status: 'afgewezen', toelichting: notitie.trim().slice(0, 500) || null, melding: null, gemeld_door: null, gemeld_op: null, bijgewerkt: nu() });
        demoBestanden.delete(f.pad + '.jpg');
        schrijf(DEMO_HARTJES, hartjesStore().filter(h => !(h.soort === 'foto' && h.ref === id)));
      });
      else if (actie === 'verwijderen') lijst = lijst.filter(f => f.id !== id);
      schrijf(DEMO_FOTOS, lijst);
    },
    async fotoOpslag() { return { geplaatst: await this.aantalFotos(), bytes: fotosStore().length * 400e3 }; },
    async comiteWeghalen(email) {
      if (!comiteLijst().some(c => c.email === norm(email) && c.rol === 'beheerder')) return;
      schrijf(DEMO_COMITE, comiteLijst().filter(c => !(c.email === norm(email) && c.rol === 'beheerder')));
      rolGebeurtenis(email, 'comite_weg', 'beheerder');
    },
    // ---- hartjes ----
    async hartjes() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const items = { verhaal: verhalenStore(), foto: fotosStore() }, per = new Map();
      for (const h of hartjesStore()) {
        const item = items[h.soort]?.find(x => x.id === h.ref && x.status === 'geplaatst');
        if (!item) continue;
        const k = h.soort + ':' + h.ref;
        const r = per.get(k) || { soort: h.soort, ref: h.ref, aantal: 0, van_mij: false, eigen: item.auteur === ik };
        r.aantal++; r.van_mij ||= h.auteur === ik;
        per.set(k, r);
      }
      return [...per.values()];
    },
    async zetHartje(soort, ref, aan) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      if (soort === 'foto') { ref = fotosStore().find(f => f.id === ref)?.verhaal; soort = 'verhaal'; }
      const item = (soort === 'verhaal' ? verhalenStore() : fotosStore()).find(x => x.id === ref && x.status === 'geplaatst');
      if (!item || item.auteur === ik) throw new Error('Dat kan hier niet.');
      const lijst = hartjesStore().filter(h => !(h.soort === soort && h.ref === ref && h.auteur === ik));
      if (aan) lijst.push({ soort, ref, auteur: ik });
      schrijf(DEMO_HARTJES, lijst);
      return lijst.filter(h => h.soort === soort && h.ref === ref).length;
    },
    async aantalTeBeoordelen() {
      if (!lees(DEMO_SESSIE, null)) return 0;
      const v = verhalenStore();
      return v.filter(x => ['nieuw', 'gemeld'].includes(x.status)).length
        + fotosStore().filter(f => f.status === 'gemeld' || (f.status === 'nieuw' && v.some(x => x.id === f.verhaal && x.status === 'geplaatst'))).length
        + profielStore().filter(x => x.status === 'gemeld').length
        + reactiesStore().filter(x => x.status === 'gemeld').length;
    },
    async gezien() { return lees(DEMO_SESSIE, null) ? lees(DEMO_GEZIEN, {}) : {}; },
    async zetGezien(items) {
      if (!lees(DEMO_SESSIE, null) || !items.length) return;
      const z = lees(DEMO_GEZIEN, {});
      for (const { soort, ref = '', tijd } of items) {
        const k = `${soort}:${ref}`, t = new Date(Math.min(Date.parse(tijd || nu()), Date.now())).toISOString();
        if (!z[k] || Date.parse(z[k]) < Date.parse(t)) z[k] = t;
      }
      schrijf(DEMO_GEZIEN, z);
    },
    async nieuwVoorMij() {
      if (!lees(DEMO_SESSIE, null)) return { overleg: 0, beoordelen_nieuw: 0, beoordelen: 0 };
      const z = lees(DEMO_GEZIEN, {}), b = grens(z, 'beoordelen:');
      const v = verhalenStore();
      const fotoWacht = f => f.status === 'gemeld' || (f.status === 'nieuw' && v.some(x => x.id === f.verhaal && x.status === 'geplaatst'));
      const wacht = [...v.filter(x => ['nieuw', 'gemeld'].includes(x.status)), ...fotosStore().filter(fotoWacht),
        ...[...profielStore(), ...reactiesStore()].filter(x => x.status === 'gemeld')];
      return {
        overleg: (await this.overleg()).filter(g => isNieuw(g, z)).length,
        beoordelen_nieuw: wacht.filter(x => Date.parse(x.bijgewerkt || x.aangemaakt) > b).length,
        beoordelen: wacht.length,
      };
    },
    // ---- overleg ----
    async overleg() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      return overlegStore().map(({ auteur, berichten, ...g }) => ({
        ...g, eigen: auteur === ik, berichten: berichten.map(({ auteur: a, ...b }) => ({ ...b, eigen: a === ik })),
      })).sort((a, b) => b.bijgewerkt.localeCompare(a.bijgewerkt));
    },
    async startOverleg({ titel, soort = 'vrij', ref = null, ref_naam = null, status = 'open', tekst = '' }) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const naam = (await this.ik())?.voornaam || ik, lijst = overlegStore(), id = demoId('o');
      lijst.push({ id, titel: titel.trim().slice(0, 80), soort, ref: ref == null ? null : String(ref), ref_naam, status, auteur: ik, auteur_naam: naam,
        aangemaakt: nu(), bijgewerkt: nu(),
        berichten: tekst.trim() ? [{ id: demoId('b'), auteur: ik, auteur_naam: naam, tekst: tekst.trim().slice(0, 1000), systeem: false, aangemaakt: nu() }] : [] });
      schrijf(DEMO_OVERLEG, lijst);
      return id;
    },
    // aan: an answer the participant sees (only in a letter conversation, soort 'brief').
    async stuurBericht(gesprek, tekst, { aan = false } = {}) {
      const ik = lees(DEMO_SESSIE, null), lijst = overlegStore(), g = lijst.find(x => x.id === gesprek);
      if (!ik || !g) return;
      g.berichten.push({ id: demoId('b'), auteur: ik, auteur_naam: (await this.ik())?.voornaam || ik, tekst: tekst.trim().slice(0, 1000), systeem: false,
        aan_deelnemer: !!aan && g.soort === 'brief', aangemaakt: nu() });
      g.bijgewerkt = nu();
      schrijf(DEMO_OVERLEG, lijst);
    },
    async zetOverlegStatus(gesprek, status) {
      const ik = lees(DEMO_SESSIE, null), lijst = overlegStore(), g = lijst.find(x => x.id === gesprek);
      if (!ik || !g || g.status === status) return;
      g.status = status; g.bijgewerkt = nu();
      g.berichten.push({ id: demoId('b'), auteur: ik, auteur_naam: (await this.ik())?.voornaam || ik, tekst: 'zette de status op ' + status, systeem: true, aangemaakt: nu() });
      schrijf(DEMO_OVERLEG, lijst);
    },
    // ---- brievenbus: a participant writes to the comité (one letter conversation per person) ----
    async stuurBrief(tekst, vraag = null) {
      const ik = lees(DEMO_SESSIE, null), mij = await this.ik();
      if (!ik || !mij) throw fout('sessie', 'Alleen wie meedoet kan het comité hier een bericht sturen. Mail anders naar reunie@scoutingbrandevoort.nl.');
      const t = String(tekst || '').trim().slice(0, 1000);
      if (!t) throw fout('lengte', MELD.lengte);
      const lijst = overlegStore(), naam = [mij.voornaam, mij.bijnaam && `“${mij.bijnaam}”`, mij.achternaam].filter(Boolean).join(' ');
      let g = lijst.find(x => x.soort === 'brief' && x.ref === mij.id);
      if (!g) lijst.push(g = { id: demoId('o'), titel: ('Brievenbus: ' + naam).slice(0, 80), soort: 'brief', ref: mij.id, ref_naam: naam, status: 'open',
        auteur: ik, auteur_naam: mij.voornaam, aangemaakt: nu(), bijgewerkt: nu(), berichten: [] });
      g.status = 'open'; g.bijgewerkt = nu(); g.deelnemer_gezien = nu();
      if (vraag === 'fotos') g.vraag = 'fotos';
      // In DEMO the logged-in user is on the comité too: van_deelnemer keeps the letter apart from "Jij" in Overleg.
      g.berichten.push({ id: demoId('b'), auteur: 'deelnemer:' + ik, auteur_naam: mij.voornaam, tekst: t, systeem: false, van_deelnemer: true, aangemaakt: nu() });
      schrijf(DEMO_OVERLEG, lijst);
      return g.id;
    },
    async mijnBrieven() {
      const mij = await this.ik();
      const g = mij && overlegStore().find(x => x.soort === 'brief' && x.ref === mij.id);
      if (!g) return [];
      const gezien = Date.parse(g.deelnemer_gezien || 0);
      return g.berichten.filter(b => b.van_deelnemer || b.aan_deelnemer).map(b => ({ id: b.id, tekst: b.tekst, van_mij: !!b.van_deelnemer,
        wie: b.van_deelnemer ? null : b.auteur_naam, aangemaakt: b.aangemaakt, nieuw: !b.van_deelnemer && Date.parse(b.aangemaakt) > gezien }));
    },
    async briefGezien() {
      const mij = await this.ik(), lijst = overlegStore(), g = mij && lijst.find(x => x.soort === 'brief' && x.ref === mij.id);
      if (g) { g.deelnemer_gezien = nu(); schrijf(DEMO_OVERLEG, lijst); }
    },
    async nieuweAntwoorden() { return (await this.mijnBrieven()).filter(b => b.nieuw).length; },
    async mijnInsignes() { return demoInsignes(lees(DEMO_SESSIE, null)); },
    // Photos that count and the maximum: your own, or (comité) of a registration.
    async fotoTelling(deelnemer = null) {
      const ik = lees(DEMO_SESSIE, null);
      const email = deelnemer ? [...voorbeeldVol(), ...alle()].find(r => (r.id || r.email) === deelnemer)?.email : ik;
      return { geteld: email ? demoFotosGeteld(email) : 0, max: demoFotosMax(email) };
    },
    async zetFotoMax(deelnemer, maximum, gesprek = null) {
      const email = [...voorbeeldVol(), ...alle()].find(r => (r.id || r.email) === deelnemer)?.email;
      if (!email) throw fout('weg', MELD.weg);
      const m = lees(DEMO_FOTOMAX, {});
      if (maximum <= MAX_FOTOS) delete m[email]; else m[email] = maximum;
      schrijf(DEMO_FOTOMAX, m);
      const lijst = overlegStore(), g = gesprek && lijst.find(x => x.id === gesprek);
      if (g) {
        g.berichten.push({ id: demoId('b'), auteur: lees(DEMO_SESSIE, null), auteur_naam: (await this.ik())?.voornaam || lees(DEMO_SESSIE, null),
          tekst: `zette het maximum aantal foto's op ${maximum}`, systeem: true, aangemaakt: nu() });
        g.vraag = null;
        schrijf(DEMO_OVERLEG, lijst);
      }
      return maximum;
    },
    async verwijderOverleg(id) {     // DEMO: logged in = hoofdbeheerder, so any conversation
      if (!lees(DEMO_SESSIE, null)) return;
      schrijf(DEMO_OVERLEG, overlegStore().filter(g => g.id !== id));
    },
    async verwijderBericht(id) {
      const ik = lees(DEMO_SESSIE, null), lijst = overlegStore();
      for (const g of lijst) g.berichten = g.berichten.filter(b => !(b.id === id && b.auteur === ik && !b.systeem));
      schrijf(DEMO_OVERLEG, lijst);
    },
    // ---- Kampvuur: kletsen and reactions ----
    async aantalReacties() { return reactiesStore().filter(r => r.status === 'zichtbaar').length; },
    async reacties() {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const lijst = reactiesStore(), v = verhalenStore(), f = fotosStore(), pf = profielStore();
      return lijst.filter(r => r.status === 'zichtbaar'
          && (!r.verhaal || v.some(x => x.id === r.verhaal && x.status === 'geplaatst'))
          && (!r.foto || f.some(x => x.id === r.foto && x.status === 'geplaatst'))
          && (!r.ouder || lijst.some(x => x.id === r.ouder && x.status === 'zichtbaar')))
        .sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt))
        .map(r => {
          const item = r.verhaal ? v.find(x => x.id === r.verhaal) : r.foto ? f.find(x => x.id === r.foto) : null;
          const schrijver = !!item && item.auteur === r.auteur, anoniem = schrijver && !item.toon_naam;
          const p = !anoniem && demoPersoon(r.auteur), n = p ? publiek(p) : {};
          const toont = !!(n.voornaam || n.bijnaam || n.achternaam);
          return { id: r.id, soort: r.verhaal ? 'verhaal' : r.foto ? 'foto' : r.ouder ? 'antwoord' : 'los',
            ref: r.verhaal || r.foto || r.ouder || null, tekst: r.tekst, beeld: r.beeld || null, eigen: r.auteur === ik, schrijver,
            voornaam: n.voornaam || null, bijnaam: n.bijnaam || null, achternaam: n.achternaam || null,
            gezicht: toont ? profielPad(pf, r.auteur, 'nu') || profielPad(pf, r.auteur, 'toen') : null, aangemaakt: r.aangemaakt };
        });
    },
    async nieuweReacties(sinds) {
      if (!lees(DEMO_SESSIE, null)) return 0;
      return (await this.reacties()).filter(r => !r.eigen && Date.parse(r.aangemaakt) > Date.parse(sinds)).length;
    },
    // beeld: { groot, klein } (JPEG blobs) for a photo in the message. DEMO keeps the files in memory.
    async plaatsReactie(tekst, { verhaal = null, foto = null, ouder = null, beeld = null } = {}) {
      const ik = lees(DEMO_SESSIE, null);
      if (!ik) throw fout('sessie', MELD.sessie);
      const t = String(tekst || '').trim();
      if ((!t && !beeld) || t.length > 500) throw fout('lengte', MELD.lengte);
      if (beeld && demoFotosGeteld(ik) >= demoFotosMax(ik)) throw fout('max', MELD.max);
      if (foto) { verhaal = fotosStore().find(f => f.id === foto)?.verhaal || null; foto = null; }
      const lijst = reactiesStore();
      const bestaat = verhaal ? verhalenStore().some(x => x.id === verhaal && x.status === 'geplaatst')
        : foto ? fotosStore().some(x => x.id === foto && x.status === 'geplaatst')
        : ouder ? lijst.some(x => x.id === ouder && x.status === 'zichtbaar' && !x.verhaal && !x.foto && !x.ouder) : true;
      if (!bestaat) throw fout('weg', MELD.weg);
      if (lijst.filter(r => r.auteur === ik && Date.parse(r.aangemaakt) > Date.now() - 36e5).length >= 30) throw fout('te_snel', MELD.te_snel);
      const id = demoId('r'), pad = beeld ? 'reactie/' + crypto.randomUUID() : null;
      if (pad) {
        demoBestanden.set(pad + '.jpg', URL.createObjectURL(beeld.groot));
        demoBestanden.set(pad + '-klein.jpg', URL.createObjectURL(beeld.klein));
      }
      lijst.push({ id, auteur: ik, verhaal, foto, ouder, tekst: t, beeld: pad, status: 'zichtbaar', aangemaakt: nu(), bijgewerkt: nu() });
      schrijf(DEMO_REACTIES, lijst);
      return id;
    },
    // Your own, or any: in DEMO the logged-in user is on the comité. Answers go with a loose message.
    async verwijderReactie(id) {
      if (!lees(DEMO_SESSIE, null)) return;
      schrijf(DEMO_REACTIES, reactiesStore().filter(r => r.id !== id && r.ouder !== id));
    },
    async meldReactie(id, reden = '') {
      const lijst = reactiesStore(), r = lijst.find(x => x.id === id && x.status === 'zichtbaar');
      if (!r) return;
      const mij = await this.ik();
      Object.assign(r, { status: 'gemeld', melding: reden.trim().slice(0, 500) || null, gemeld_door: mij?.voornaam || lees(DEMO_SESSIE, null),
        gemeld_op: new Date().toLocaleDateString('sv'), bijgewerkt: nu() });
      schrijf(DEMO_REACTIES, lijst);
    },
    async reactiesTeBeoordelen() {
      const lijst = reactiesStore(), v = verhalenStore(), f = fotosStore();
      return lijst.filter(r => r.status === 'gemeld').sort((a, b) => a.bijgewerkt.localeCompare(b.bijgewerkt))
        .map(r => ({ id: r.id, soort: r.verhaal ? 'verhaal' : r.foto ? 'foto' : r.ouder ? 'antwoord' : 'los', ref: r.verhaal || r.foto || r.ouder || null,
          ref_naam: r.verhaal ? v.find(x => x.id === r.verhaal)?.titel : r.foto ? f.find(x => x.id === r.foto)?.titel || null
            : r.ouder ? lijst.find(x => x.id === r.ouder)?.tekst.slice(0, 60) : null,
          tekst: r.tekst, beeld: r.beeld || null, melding: r.melding || null, gemeld_door: r.gemeld_door, gemeld_op: r.gemeld_op,
          auteur_naam: demoNaam(r.auteur) || r.auteur, aangemaakt: r.aangemaakt, bijgewerkt: r.bijgewerkt }));
    },
    async beoordeelReactie(id, actie) {
      let lijst = reactiesStore();
      if (actie === 'tonen') lijst.filter(r => r.id === id).forEach(r => Object.assign(r, { status: 'zichtbaar', melding: null, gemeld_door: null, gemeld_op: null, bijgewerkt: nu() }));
      else if (actie === 'weghalen') lijst = lijst.filter(r => r.id !== id && r.ouder !== id);
      schrijf(DEMO_REACTIES, lijst);
    },
    async inschrijvingen() {
      if (!lees(DEMO_SESSIE, null)) throw fout('sessie', MELD.sessie);
      return [...voorbeeldVol(), ...alle()].map(metBetaald);
    },
    async zetErbij(id, keuze) {
      const r = (await this.inschrijvingen()).find(x => x.id === id);
      const g = lees(DEMO_ERBIJ, {});
      const sinds = r && r.erbij === keuze ? r.erbij_sinds : new Date().toLocaleDateString('sv');
      g[id] = { erbij: keuze, sinds };
      schrijf(DEMO_ERBIJ, g);
      return sinds;
    },
    async wisBijzonder(id) {
      const list = alle(), eigen = list.find(r => (r.id || r.email) === id);
      if (eigen) { Object.assign(eigen, { jamborees: [], eagle: false }); schrijf(DEMO_KEY, list); }
      else schrijf(DEMO_BIJZONDER_WEG, [...lees(DEMO_BIJZONDER_WEG, []), id]);
    },
    async zetBetaald(id, aan) {
      const lijst = betaaldLijst();
      if (aan) lijst[id] ||= new Date().toLocaleDateString('sv'); else delete lijst[id];
      schrijf(DEMO_BETAALD, lijst);
      return lijst[id] || null;
    },
  };

  // ---- Supabase ------------------------------------------------------------

  // Session in localStorage: { access_token, refresh_token, expires_at (s), user: { id, email } }
  const sessie = () => lees(AUTH, null);
  const bewaarSessie = s => schrijf(AUTH, s && {
    access_token: s.access_token, refresh_token: s.refresh_token,
    expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600),
    user: { id: s.user.id, email: s.user.email },
  });

  async function verzoek(pad, { method = 'GET', body, token, headers = {} } = {}) {
    const h = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...headers };
    if (token) h.Authorization = 'Bearer ' + token;
    let r;
    try { r = await fetch(SUPABASE_URL + pad, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); }
    catch { throw fout('net', MELD.net); }
    const tekst = await r.text();
    let data = null;
    try { data = tekst ? JSON.parse(tekst) : null; } catch { data = tekst; }
    if (!r.ok) {
      const msg = data?.msg || data?.message || data?.error_description || data?.error || r.statusText;
      throw Object.assign(new Error(msg), { status: r.status, code: data?.error_code || data?.code, data });
    }
    return data;
  }

  // Valid access token, refreshed when it (nearly) expired; null when logged out.
  let verversen = null;
  async function token() {
    const s = sessie();
    if (!s) return null;
    if (s.expires_at - 60 > Date.now() / 1000) return s.access_token;
    verversen ||= verzoek('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } })
      .then(n => { bewaarSessie(n); return n.access_token; })
      .catch(e => { if (e.status && e.status < 500) bewaarSessie(null); return null; })
      .finally(() => { verversen = null; });
    return verversen;
  }
  async function moetToken() {
    const t = await token();
    if (!t) throw fout('sessie', MELD.sessie);
    return t;
  }

  const naarRecord = r => r && ({
    email: r.email, voornaam: r.voornaam, achternaam: r.achternaam, bijnaam: r.bijnaam || '', geboortejaar: r.geboortejaar,
    takken: r.takken || [], sinds: r.sinds, id: r.id, betaald: r.betaald_op || null,
    erbij: r.erbij || 'ja', erbij_sinds: r.erbij_sinds || r.sinds, jamborees: r.jamborees || [], eagle: !!r.eagle, eigen_insigne: r.eigen_insigne || null,
    toon: { voornaam: r.toon_voornaam, achternaam: r.toon_achternaam, bijnaam: r.toon_bijnaam ?? true, leeftijd: r.toon_leeftijd, takken: r.toon_takken },
  });
  const naarRij = (rec, id) => ({
    id, voornaam: rec.voornaam, achternaam: rec.achternaam || '', bijnaam: rec.bijnaam || '', geboortejaar: rec.geboortejaar,
    takken: rec.takken || [], erbij: rec.erbij || 'ja', jamborees: rec.jamborees || [], eagle: !!rec.eagle, eigen_insigne: rec.eigen_insigne || null,
    toon_voornaam: !!rec.toon.voornaam, toon_achternaam: !!rec.toon.achternaam, toon_bijnaam: rec.toon.bijnaam !== false,
    toon_leeftijd: !!rec.toon.leeftijd, toon_takken: !!rec.toon.takken,
  });

  // ---- Supabase Storage (bucket "fotos") ----
  const BUCKET = SUPABASE_URL + '/storage/v1/object';
  async function opslag(pad, { method = 'GET', body, token: t, type } = {}) {
    const h = { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t };
    if (type) h['Content-Type'] = type;
    let r;
    try { r = await fetch(BUCKET + pad, { method, headers: h, body }); }
    catch { throw fout('net', MELD.net); }
    const tekst = await r.text();
    let data = null;
    try { data = tekst ? JSON.parse(tekst) : null; } catch { data = tekst; }
    if (!r.ok) throw Object.assign(new Error(data?.message || data?.error || r.statusText), { status: r.status, data });
    return data;
  }
  const bestanden = paden => paden.flatMap(p => [p + '.jpg', p + '-klein.jpg', p + '-groot.jpg']);
  // Files under speurtocht/ belong to a dossier: photo flows (an album copy of a dossier) leave them
  // alone; only removing the dossier itself deletes them (speur: true).
  async function wisBestanden(paden, t, { speur = false } = {}) {
    paden = paden.filter(p => speur || !String(p).startsWith('speurtocht/'));
    if (!paden.length) return;
    await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: bestanden(paden) }) }).catch(() => {});
  }
  // Own profile photos: the file first (the storage rule needs the row), then the row.
  async function wisProfiel(paden, t) {
    if (!paden.length) return;
    await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: paden.map(p => p + '.jpg') }) }).catch(() => {});
    for (const p of paden) await verzoek(`/rest/v1/profielfotos?pad=eq.${encodeURIComponent(p)}`, { method: 'DELETE', token: t }).catch(() => {});
  }
  const urlCache = new Map();          // file path -> { url, tot }
  let beheerderVraag = null;

  const live = {
    async deelnemers() {
      const [totaal, erbij, personen] = await Promise.all([
        verzoek('/rest/v1/rpc/aantal_deelnemers', { method: 'POST', body: {} }),
        verzoek('/rest/v1/rpc/aantal_erbij', { method: 'POST', body: {} }).catch(() => null),
        // With your token (when logged in) the rows include the paths of the profile photos.
        token().then(t => verzoek('/rest/v1/rpc/publieke_deelnemers', { method: 'POST', token: t, body: {} })),
      ]);
      return { totaal, erbij: { ja: 0, misschien: 0, nee: 0, ...(erbij || { ja: totaal }) }, personen };
    },
    // Registering creates the login (create_user); logging in must not.
    async vraagCode(email, { nieuw = false } = {}) {
      if (nieuw && await verzoek('/rest/v1/rpc/is_geblokkeerd_adres', { method: 'POST', body: { adres: norm(email) } }).catch(() => false)) {
        throw fout('geblokkeerd', MELD.geblokkeerd);
      }
      try {
        await verzoek('/auth/v1/otp', { method: 'POST', body: { email: norm(email), create_user: nieuw } });
      } catch (e) {
        if (e.status === 429) throw fout('wacht', MELD.wacht);
        if (!nieuw && (e.status === 422 || e.status === 400)) {
          // Comité members may log in without a registration: create their login on first use.
          const comite = await verzoek('/rest/v1/rpc/is_comite_adres', { method: 'POST', body: { adres: norm(email) } }).catch(() => false);
          if (comite) return this.vraagCode(email, { nieuw: true });
          throw fout('onbekend', MELD.onbekend);
        }
        if (e.status >= 500) throw fout('mail', MELD.mail);
        throw e;
      }
    },
    async bevestig(email, code) {
      try {
        const s = await verzoek('/auth/v1/verify', { method: 'POST', body: { type: 'email', email: norm(email), token: String(code).trim() } });
        bewaarSessie(s);
      } catch (e) {
        if (e.code === 'net') throw e;
        throw fout('code', MELD.code);
      }
    },
    ingelogd: () => !!sessie()?.refresh_token,
    email: () => sessie()?.user?.email || null,
    async ik() {
      const t = await token();
      if (!t) return null;
      const [rows, mag] = await Promise.all([
        verzoek(`/rest/v1/deelnemers?select=*&id=eq.${sessie().user.id}`, { token: t }),
        verzoek('/rest/v1/rpc/mag_verhalen', { method: 'POST', token: t, body: {} }).catch(() => true),
      ]);
      // Registered but no access: the comité parked the registration for now.
      if (rows[0]) return { ...naarRecord(rows[0]), geparkeerd: !mag };
      // No registration: check the login still exists. The comité may have removed it while
      // this browser still holds a valid token; then forget the session (logged out).
      await verzoek('/auth/v1/user', { token: t }).catch(e => { if (e.status >= 400 && e.status < 500) bewaarSessie(null); });
      return null;
    },
    async bewaar(rec) {
      const t = await moetToken();
      const rows = await verzoek('/rest/v1/deelnemers?on_conflict=id', {
        method: 'POST', token: t, body: naarRij(rec, sessie().user.id),
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      }).catch(e => {
        if (e.message === 'geblokkeerd') throw fout('geblokkeerd', MELD.geblokkeerd);
        // Login removed by the comité while this browser was still logged in.
        if (e.code === '23503') { bewaarSessie(null); throw fout('sessie', MELD.sessie); }
        throw e;
      });
      return naarRecord(rows[0]);
    },
    // Removes the login itself; the registration goes with it (on delete cascade).
    async uitschrijven() {
      const t = await moetToken();
      const eigen = await verzoek('/rest/v1/fotos?select=pad', { token: t }).catch(() => []);
      await wisBestanden(eigen.map(r => r.pad), t);
      const profiel = await verzoek('/rest/v1/profielfotos?select=pad', { token: t }).catch(() => []);
      await wisProfiel(profiel.map(r => r.pad), t);
      // Photos in your messages (reactie/…): fotos_van also answers for yourself.
      const alle = await verzoek('/rest/v1/rpc/fotos_van', { method: 'POST', token: t, body: { deelnemer: sessie().user.id } }).catch(() => []);
      await wisBestanden((alle || []).filter(p => String(p).startsWith('reactie/')), t);
      await verzoek('/rest/v1/rpc/verwijder_mij', { method: 'POST', token: t, body: {} });
      bewaarSessie(null);
    },
    async uitloggen() {
      const t = await token();
      bewaarSessie(null);
      if (t) await verzoek('/auth/v1/logout', { method: 'POST', token: t }).catch(() => {});
    },
    // Comité member? The database decides (table beheerders); this only picks what to show.
    // Asked once per page: the menu, the page itself and overleg.js all want to know.
    beheerder() {
      return beheerderVraag ||= (async () => {
        const t = await token();
        if (!t) return false;
        return !!(await verzoek('/rest/v1/rpc/is_beheerder', { method: 'POST', token: t, body: {} }).catch(() => false));
      })();
    },
    // 'beheerder', 'hoofdbeheerder' or null; again only decides what to show.
    async rol() {
      const t = await token();
      if (!t) return null;
      return await verzoek('/rest/v1/rpc/mijn_rol', { method: 'POST', token: t, body: {} }).catch(() => null);
    },
    async comite() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/comite', { method: 'POST', token: t, body: {} });
    },
    async zetDagmail(aan) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/zet_dagmail', { method: 'POST', token: t, body: { aan: !!aan } })
        .catch(e => { throw e.code === '42501' ? fout('recht', MELD.recht) : e; });
    },
    async comiteToevoegen(email) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/comite_toevoegen', { method: 'POST', token: t, body: { adres: norm(email) } })
        .catch(e => { throw e.code === '22023' ? fout('adres', MELD.adres) : e.code === '42501' ? fout('recht', MELD.recht) : e; });
    },
    // ---- stories ----
    async aantalVerhalen() {
      return await verzoek('/rest/v1/rpc/aantal_verhalen', { method: 'POST', body: {} });
    },
    async magVerhalen() {
      const t = await token();
      if (!t) return false;
      return !!(await verzoek('/rest/v1/rpc/mag_verhalen', { method: 'POST', token: t, body: {} }).catch(() => false));
    },
    // ---- herinneringen (verhalen and photos together) ----
    async herinneringen() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/herinneringen_lijst', { method: 'POST', token: t, body: {} });
    },
    // New herinnering (no id) or a change to your own; the database sets status and author
    // (a new title or text waits for the comité again). Returns the id.
    async bewaarHerinnering(h) {
      const t = await moetToken();
      const body = { titel: (h.titel || '').trim(), tekst: (h.tekst || '').trim(), speltak: h.speltak || null, jaar: h.jaar || null, toon_naam: !!h.toon_naam };
      if (h.id) {
        await verzoek(`/rest/v1/verhalen?id=eq.${encodeURIComponent(h.id)}`, { method: 'PATCH', token: t, body, headers: { Prefer: 'return=minimal' } });
        return h.id;
      }
      const id = crypto.randomUUID();
      await verzoek('/rest/v1/verhalen', { method: 'POST', token: t, body: { ...body, id, auteur: sessie().user.id }, headers: { Prefer: 'return=minimal' } });
      return id;
    },
    // Photos for a herinnering of your own: items [{ groot, klein, extra?, speur?, titel, breedte, hoogte }].
    // Row first (the database checks the limits), then the files; a failed upload removes the row again.
    async voegFotosToe(verhaal, items, voortgang = () => {}) {
      const t = await moetToken(), uid = sessie().user.id;
      const bestaand = await verzoek(`/rest/v1/fotos?verhaal=eq.${encodeURIComponent(verhaal)}&select=volgorde`, { token: t });
      let volgorde = Math.max(0, ...bestaand.map(f => f.volgorde || 0));
      const ids = [];
      for (const [i, it] of items.entries()) {
        voortgang(i);
        const id = crypto.randomUUID(), pad = `${uid}/${id}`;
        await verzoek('/rest/v1/fotos', { method: 'POST', token: t, headers: { Prefer: 'return=minimal' },
          body: { id, auteur: uid, pad, groep: verhaal, verhaal, volgorde: ++volgorde, titel: (it.titel || '').trim(), breedte: it.breedte, hoogte: it.hoogte,
                  ...(it.speur ? { speur: 'voorgesteld', groot: !!it.extra } : {}) } })
          .catch(e => { throw e.message === 'max' ? fout('max', MELD.max) : e.message === 'max10' ? fout('max10', MELD.max10) : e; });
        try {
          await opslag(`/fotos/${pad}.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: it.groot });
          await opslag(`/fotos/${pad}-klein.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: it.klein });
          if (it.speur && it.extra) await opslag(`/fotos/${pad}-groot.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: it.extra });
        } catch (e) {
          await verzoek(`/rest/v1/fotos?id=eq.${id}`, { method: 'DELETE', token: t }).catch(() => {});
          await wisBestanden([pad], t);
          throw fout('upload', MELD.upload);
        }
        ids.push(id);
      }
      voortgang(items.length);
      return ids;
    },
    // Order and captions: lijst [{ id, titel }] in the new order. No new review.
    async bewerkFotos(verhaal, lijst) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/bewerk_fotos', { method: 'POST', token: t,
        body: { herinnering: verhaal, lijst: lijst.map(x => ({ id: x.id, titel: (x.titel || '').trim() })) } });
    },
    // Your own herinnering: the row (its photos go with it), then the files in your own folder.
    // Photos in its reactions go along (orphans once the rows are gone, which anyone may delete).
    async verwijderHerinnering(id) {
      const t = await moetToken();
      const fotos = await verzoek(`/rest/v1/fotos?verhaal=eq.${encodeURIComponent(id)}&select=pad`, { token: t });
      const beelden = (await this.reacties().catch(() => [])).filter(r => r.soort === 'verhaal' && r.ref === id && r.beeld).map(r => r.beeld);
      await verzoek(`/rest/v1/verhalen?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', token: t });
      await wisBestanden([...fotos.map(f => f.pad), ...beelden], t);
    },
    async herinneringenTeBeoordelen() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/herinneringen_te_beoordelen', { method: 'POST', token: t, body: {} });
    },
    async meldVerhaal(id, reden = '') {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/meld_verhaal', { method: 'POST', token: t, body: { verhaal: id, reden: reden || null } });
    },
    async beoordeel(id, actie, { notitie = '', titel = null, tekst = null } = {}) {
      const t = await moetToken();
      const paden = await verzoek('/rest/v1/rpc/beoordeel_verhaal', { method: 'POST', token: t,
        body: { verhaal: id, actie, notitie: notitie || null, nieuwe_titel: titel, nieuwe_tekst: tekst } });
      // verwijderen: the files of its photos (not those of the Speurtocht album)
      if (actie === 'verwijderen' && Array.isArray(paden)) await wisBestanden(paden.filter(p => p && !p.startsWith('speurtocht/')), t);
    },

    // ---- photos ----
    // ---- profile photos (toen en nu) ----
    async mijnProfielfotos() {
      const t = await moetToken(), uit = { toen: null, nu: null };
      const rows = await verzoek('/rest/v1/profielfotos?select=pad,soort,status&order=aangemaakt.asc', { token: t });
      for (const r of rows) uit[r.soort] = { pad: r.pad, status: r.status };     // newest wins
      return uit;
    },
    // Row first (the storage rule checks it), then the file; afterwards the older photo of
    // this soort goes. A failed upload removes the new row again.
    async zetProfielfoto(soort, blob) {
      const t = await moetToken(), pad = 'profiel/' + crypto.randomUUID();
      await verzoek('/rest/v1/profielfotos', { method: 'POST', token: t, headers: { Prefer: 'return=minimal' },
        body: { pad, auteur: sessie().user.id, soort } }).catch(e => { throw e.message === 'max' ? fout('profielmax', MELD.profielmax) : e; });
      try { await opslag(`/fotos/${pad}.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: blob }); }
      catch {
        await verzoek(`/rest/v1/profielfotos?pad=eq.${encodeURIComponent(pad)}`, { method: 'DELETE', token: t }).catch(() => {});
        throw fout('upload', MELD.upload);
      }
      const oud = await verzoek(`/rest/v1/profielfotos?select=pad&soort=eq.${soort}&pad=neq.${encodeURIComponent(pad)}`, { token: t }).catch(() => []);
      await wisProfiel(oud.map(r => r.pad), t);
    },
    async wisProfielfoto(soort) {
      const t = await moetToken();
      const rows = await verzoek(`/rest/v1/profielfotos?select=pad&soort=eq.${soort}`, { token: t });
      await wisProfiel(rows.map(r => r.pad), t);
    },
    async meldProfielfoto(pad, reden = '') {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/meld_profielfoto', { method: 'POST', token: t, body: { foto: pad, reden: reden || null } });
    },
    async profielfotosTeBeoordelen() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/profielfotos_te_beoordelen', { method: 'POST', token: t, body: {} });
    },
    async beoordeelProfielfoto(pad, actie) {
      const t = await moetToken();
      const weg = await verzoek('/rest/v1/rpc/beoordeel_profielfoto', { method: 'POST', token: t, body: { foto: pad, actie } });
      if (weg) await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: [weg + '.jpg'] }) }).catch(() => {});
    },
    async aantalFotos() {
      return await verzoek('/rest/v1/rpc/aantal_fotos', { method: 'POST', body: {} });
    },
    // Signed links (valid 1 hour) for file paths like '<pad>-klein.jpg'; cached for 50 minutes.
    // vers: skip the cache (a link that failed to load).
    async fotoUrls(paden, { vers = false } = {}) {
      const t = await moetToken(), nu = Date.now(), uit = {};
      const nodig = paden.filter(p => { const c = urlCache.get(p); if (!vers && c && c.tot > nu) { uit[p] = c.url; return false; } return true; });
      for (let i = 0; i < nodig.length; i += 200) {
        const rows = await opslag('/sign/fotos', { method: 'POST', token: t, type: 'application/json',
          body: JSON.stringify({ expiresIn: 3600, paths: nodig.slice(i, i + 200) }) });
        for (const r of rows || []) if (r.signedURL) {
          const url = SUPABASE_URL + '/storage/v1' + r.signedURL;
          urlCache.set(r.path, { url, tot: nu + 50 * 60e3 });
          uit[r.path] = url;
        }
      }
      return uit;
    },
    async afgewezenFotos() {
      const t = await moetToken();
      return await verzoek('/rest/v1/fotos?status=eq.afgewezen&select=id,pad,titel,toelichting&order=bijgewerkt.desc', { token: t });
    },
    async verwijderFoto(id) {
      const t = await moetToken();
      const rows = await verzoek(`/rest/v1/fotos?id=eq.${encodeURIComponent(id)}&select=pad`, { method: 'DELETE', token: t, headers: { Prefer: 'return=representation' } });
      await wisBestanden(rows.map(r => r.pad), t);
    },
    async meldFoto(id, reden = '') {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/meld_foto', { method: 'POST', token: t, body: { foto: id, reden: reden || null } });
    },
    // ---- hartjes ----
    async hartjes() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/hartjes', { method: 'POST', token: t, body: {} });
    },
    async zetHartje(soort, ref, aan) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/zet_hartje', { method: 'POST', token: t, body: { soort, ref, aan } });
    },
    // afwijzen deletes only the big file; the thumbnail stays for the uploader.
    async beoordeelFoto(id, actie, notitie = '') {
      const t = await moetToken();
      const pad = await verzoek('/rest/v1/rpc/beoordeel_foto', { method: 'POST', token: t, body: { foto: id, actie, notitie: notitie || null } });
      if (pad && actie === 'afwijzen' && !pad.startsWith('speurtocht/')) {
        await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: [pad + '.jpg', pad + '-groot.jpg'] }) }).catch(() => {});
        urlCache.delete(pad + '.jpg');
      } else if (pad && actie !== 'afwijzen') await wisBestanden([pad], t);
    },
    async fotoOpslag() {
      const t = await moetToken();
      const rows = await verzoek('/rest/v1/rpc/foto_opslag', { method: 'POST', token: t, body: {} });
      return rows[0] || { geplaatst: 0, bytes: 0 };
    },

    async aantalTeBeoordelen() {
      const t = await token();
      if (!t) return 0;
      return await verzoek('/rest/v1/rpc/aantal_te_beoordelen', { method: 'POST', token: t, body: {} }).catch(() => 0);
    },
    async gezien() {
      const t = await token();
      if (!t) return {};
      const rows = await verzoek('/rest/v1/rpc/mijn_gezien', { method: 'POST', token: t, body: {} });
      return Object.fromEntries(rows.map(r => [`${r.soort}:${r.ref}`, r.tijd]));
    },
    async zetGezien(items) {
      if (!items.length) return;
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/zet_gezien', { method: 'POST', token: t, body: { items } });
    },
    async nieuwVoorMij() {
      const t = await token();
      const leeg = { overleg: 0, beoordelen_nieuw: 0, beoordelen: 0 };
      if (!t) return leeg;
      return { ...leeg, ...await verzoek('/rest/v1/rpc/nieuw_voor_mij', { method: 'POST', token: t, body: {} }).catch(() => ({})) };
    },
    // ---- overleg ----
    async overleg() {
      const t = await moetToken(), ik = sessie()?.user?.id;
      const rijen = await verzoek('/rest/v1/gesprekken?select=id,titel,soort,ref,ref_naam,status,vraag,deelnemer_gezien,auteur,auteur_naam,aangemaakt,bijgewerkt,'
        + 'berichten(id,auteur,auteur_naam,tekst,systeem,van_deelnemer,aan_deelnemer,gemaild,aangemaakt)&order=bijgewerkt.desc', { token: t });
      return rijen.map(({ auteur, ...g }) => ({
        ...g, eigen: auteur === ik, berichten: g.berichten.sort((a, b) => a.aangemaakt.localeCompare(b.aangemaakt))
          .map(({ auteur, ...b }) => ({ ...b, eigen: auteur === ik })),
      }));
    },
    async startOverleg({ titel, soort = 'vrij', ref = null, ref_naam = null, status = 'open', tekst = '' }) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/start_gesprek', { method: 'POST', token: t,
        body: { titel, soort, ref: ref == null ? null : String(ref), ref_naam, status, tekst: tekst || null } });
    },
    // aan: an answer the participant sees (the database only allows it in a letter conversation).
    async stuurBericht(gesprek, tekst, { aan = false } = {}) {
      const t = await moetToken();
      await verzoek('/rest/v1/berichten', { method: 'POST', token: t, headers: { Prefer: 'return=minimal' },
        body: { gesprek, tekst: tekst.trim(), ...(aan ? { aan_deelnemer: true } : {}) } });
    },
    // ---- brievenbus ----
    async stuurBrief(tekst, vraag = null) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/stuur_brief', { method: 'POST', token: t, body: { tekst, vraag } })
        .catch(e => {
          if (e.status === 403 || e.message === 'alleen voor deelnemers') throw fout('sessie', 'Alleen wie meedoet kan het comité hier een bericht sturen. Mail anders naar reunie@scoutingbrandevoort.nl.');
          throw MELD[e.message] ? fout(e.message, MELD[e.message]) : e;
        });
    },
    async mijnBrieven() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/mijn_brieven', { method: 'POST', token: t, body: {} });
    },
    async briefGezien() {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/brieven_gezien', { method: 'POST', token: t, body: {} });
    },
    async nieuweAntwoorden() {
      const t = await token();
      if (!t) return 0;
      return await verzoek('/rest/v1/rpc/nieuwe_antwoorden', { method: 'POST', token: t, body: {} }).catch(() => 0);
    },
    async mijnInsignes() {
      return await verzoek('/rest/v1/rpc/mijn_insignes', { method: 'POST', token: await moetToken(), body: {} });
    },
    async fotoTelling(deelnemer = null) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/foto_telling', { method: 'POST', token: t, body: { deelnemer } });
    },
    async zetFotoMax(deelnemer, maximum, gesprek = null) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/zet_foto_max', { method: 'POST', token: t, body: { deelnemer, maximum, gesprek } });
    },
    async zetOverlegStatus(gesprek, status) {
      const t = await moetToken();
      await verzoek(`/rest/v1/gesprekken?id=eq.${encodeURIComponent(gesprek)}`, { method: 'PATCH', token: t, headers: { Prefer: 'return=minimal' }, body: { status } });
    },
    // Your own conversation, or any as hoofdbeheerder; the database checks that.
    async verwijderOverleg(id) {
      const t = await moetToken();
      const weg = await verzoek(`/rest/v1/gesprekken?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', token: t, headers: { Prefer: 'return=representation' } });
      if (!weg?.length) throw fout('recht', 'Dit gesprek kan alleen worden verwijderd door wie het startte, of door een hoofdbeheerder.');
    },
    async verwijderBericht(id) {
      const t = await moetToken();
      await verzoek(`/rest/v1/berichten?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE', token: t });
    },

    // Removes the registration and its login; optionally blocks the address. Photo files go
    // through the Storage API, after the database agreed (the rows go with the login).
    async verwijder(id, { blokkeer = false, reden = '' } = {}) {
      const t = await moetToken();
      const paden = await verzoek('/rest/v1/rpc/fotos_van', { method: 'POST', token: t, body: { deelnemer: id } }).catch(() => []);
      await verzoek('/rest/v1/rpc/verwijder_deelnemer', { method: 'POST', token: t, body: { deelnemer: id, blokkeer: !!blokkeer, waarom: reden || null } })
        .catch(e => { throw MELD[e.message] ? fout(e.message, MELD[e.message]) : e; });  // server codes: zelf, comitelid
      await wisBestanden(paden || [], t);
    },
    async geblokkeerde() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/geblokkeerde', { method: 'POST', token: t, body: {} });
    },
    async deblokkeer(email) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/deblokkeer', { method: 'POST', token: t, body: { adres: norm(email) } });
    },
    // Park a registration for now (comité), or release it. Returns { reden, door, op }.
    async parkeer(id, reden = '') {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/parkeer', { method: 'POST', token: t, body: { deelnemer: id, waarom: reden || null } })
        .catch(e => { throw MELD[e.message] ? fout(e.message, MELD[e.message]) : e; });  // server codes: zelf_parkeren, comite_parkeren
      const lijst = await verzoek('/rest/v1/rpc/geparkeerden', { method: 'POST', token: t, body: {} });
      return lijst.find(g => g.deelnemer === id) || null;
    },
    async geefVrij(id) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/geef_vrij', { method: 'POST', token: t, body: { deelnemer: id } });
    },
    async comiteWeghalen(email) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/comite_weghalen', { method: 'POST', token: t, body: { adres: norm(email) } })
        .catch(e => { throw e.code === '42501' ? fout('recht', MELD.recht) : e; });
    },
    // All registrations, oldest first. Row level security returns only your own row to non-members.
    async inschrijvingen() {
      const t = await moetToken();
      const [rows, geparkeerd] = await Promise.all([
        verzoek('/rest/v1/deelnemers?select=*&order=aangemaakt', { token: t }),
        verzoek('/rest/v1/rpc/geparkeerden', { method: 'POST', token: t, body: {} }).catch(() => []),
      ]);
      const p = Object.fromEntries(geparkeerd.map(g => [g.deelnemer, { reden: g.reden, door: g.door, op: g.op }]));
      return rows.map(r => ({ ...naarRecord(r), geparkeerd: p[r.id] || null }));
    },
    async zetErbij(id, keuze) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/zet_erbij', { method: 'POST', token: t, body: { deelnemer: id, keuze } });
    },
    // ---- Kampvuur: kletsen and reactions ----
    async aantalReacties() {
      return await verzoek('/rest/v1/rpc/aantal_reacties', { method: 'POST', body: {} });
    },
    async reacties() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/reacties_lijst', { method: 'POST', token: t, body: {} });
    },
    async nieuweReacties(sinds) {
      const t = await token();
      if (!t) return 0;
      return await verzoek('/rest/v1/rpc/nieuwe_reacties', { method: 'POST', token: t, body: { sinds } }).catch(() => 0);
    },
    // beeld: { groot, klein } (JPEG blobs). The row first (the storage rule checks it), then the
    // files; a failed upload removes the message again.
    async plaatsReactie(tekst, { verhaal = null, foto = null, ouder = null, beeld = null } = {}) {
      const t = await moetToken(), pad = beeld ? 'reactie/' + crypto.randomUUID() : null;
      const id = await verzoek('/rest/v1/rpc/plaats_reactie', { method: 'POST', token: t, body: { tekst, verhaal, foto, ouder, ...(pad ? { beeld: pad } : {}) } })
        .catch(e => { throw MELD[e.message] ? fout(e.message, MELD[e.message]) : e; });     // te_snel, weg, lengte, max
      if (!pad) return id;
      try {
        await opslag(`/fotos/${pad}.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: beeld.groot });
        await opslag(`/fotos/${pad}-klein.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: beeld.klein });
      } catch {
        await verzoek('/rest/v1/rpc/verwijder_reactie', { method: 'POST', token: t, body: { reactie: id } }).catch(() => {});
        await wisBestanden([pad], t);
        throw fout('upload', MELD.upload);
      }
      return id;
    },
    // Photos in the message and in answers to it go along (orphans once the rows are gone).
    async verwijderReactie(id) {
      const t = await moetToken();
      const beelden = (await this.reacties().catch(() => [])).filter(r => (r.id === id || (r.soort === 'antwoord' && r.ref === id)) && r.beeld).map(r => r.beeld);
      await verzoek('/rest/v1/rpc/verwijder_reactie', { method: 'POST', token: t, body: { reactie: id } });
      await wisBestanden(beelden, t);
    },
    async meldReactie(id, reden = '') {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/meld_reactie', { method: 'POST', token: t, body: { reactie: id, reden: reden || null } });
    },
    async reactiesTeBeoordelen() {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/reacties_te_beoordelen', { method: 'POST', token: t, body: {} });
    },
    // beeld: the photo in the message, removed with it.
    async beoordeelReactie(id, actie, beeld = null) {
      const t = await moetToken();
      await verzoek('/rest/v1/rpc/beoordeel_reactie', { method: 'POST', token: t, body: { reactie: id, actie } });
      if (actie === 'weghalen' && beeld) await wisBestanden([beeld], t);
    },
    // Comité: remove the World Jamborees and Eagle Scout someone filled in (a joke).
    async wisBijzonder(id) {
      await verzoek('/rest/v1/rpc/wis_bijzonder', { method: 'POST', token: await moetToken(), body: { deelnemer: id } });
    },
    async zetBetaald(id, aan) {
      const t = await moetToken();
      return await verzoek('/rest/v1/rpc/zet_betaald', { method: 'POST', token: t, body: { deelnemer: id, betaald: !!aan } });
    },
  };

  // ---- Speurtocht (Supabase) ----
  // Persons are 'p:<id>', participants 'd:<key>' (never their id); see speurtocht() in the schema.
  const rpc = async (naam, body = {}, { anoniem = false } = {}) =>
    verzoek('/rest/v1/rpc/' + naam, { method: 'POST', token: anoniem ? undefined : await moetToken(), body });
  const pid = p => String(p).replace(/^p:/, '');
  const speurFout = e => { throw MELD[e.message] ? fout(e.message, MELD[e.message]) : e.message === 'voornaam' ? fout('voornaam', 'Vul in elk geval een voornaam in.') : e; };
  const liveSpeur = {
    async spelbeheerder() {
      if (!await token()) return false;
      return !!(await rpc('is_spelbeheerder').catch(() => false));
    },
    async spelbeheerders() { return await rpc('spelbeheerders'); },
    async spelToevoegen(email) {
      await rpc('spel_toevoegen', { adres: norm(email) }).catch(e => { throw e.message === 'adres' ? fout('adres', MELD.adres) : e; });
    },
    async spelWeghalen(email) { await rpc('spel_weghalen', { adres: norm(email) }); },
    // Dossiers: head administrators and spelbeheerders (also when on the comité).
    async magDossiers() {
      if (!await token()) return false;
      return !!(await rpc('mag_dossiers').catch(() => false));
    },
    async spelbeheer() { return await rpc('spelbeheer'); },
    async spelKies(wie) {
      await rpc('spel_kies', { wie }).catch(e => { throw e.message === 'onbekend' ? fout('onbekend', 'Die deelnemer is niet gevonden.') : e; });
    },
    async spelWeg(ref) { await rpc('spel_weg', { ref }); },
    async speurAantal() { return await rpc('speur_aantal', {}, { anoniem: true }); },
    async speurtocht() { return await rpc('speurtocht'); },
    async speurNoem(cirkel, { wie = null, nieuw = null } = {}) {
      return await rpc('speur_noem', { cirkel, wie, nieuw }).catch(speurFout);
    },
    async speurWisNaam(cirkel) { await rpc('speur_wis_naam', { cirkel }); },
    async speurLink(persoon, aan) { await rpc('speur_link', { persoon: pid(persoon), aan: !!aan }); },
    async speurMeld(cirkel, reden = '') { await rpc('speur_meld', { cirkel, reden: reden || null }); },
    async speurBeheer() { return await rpc('speur_beheer'); },
    // Row first (the storage rule checks it), then both files; a failed upload removes the row again.
    async speurNieuwDossier({ titel = '', speltak = null, jaar = null, groot, klein, breedte, hoogte }) {
      const t = await moetToken();
      const pad = await rpc('speur_nieuw_dossier', { titel, speltak, jaar, breedte, hoogte });
      const id = pad.replace(/^speurtocht\//, '');
      try {
        await opslag(`/fotos/${pad}.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: groot });
        await opslag(`/fotos/${pad}-klein.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: klein });
      } catch {
        await rpc('speur_verwijder_dossier', { dossier: id }).catch(() => {});
        await wisBestanden([pad], t);
        throw fout('upload', MELD.upload);
      }
      return id;
    },
    async speurBewerkDossier(id, { titel = '', speltak = null, jaar = null, status = null }) {
      await rpc('speur_bewerk_dossier', { dossier: id, titel, speltak, jaar, status });
    },
    // beeld: the dossier's big image; a sharper version under speurtocht/ goes too.
    async speurVerwijderDossier(id, beeld = null) {
      const t = await moetToken();
      const pad = await rpc('speur_verwijder_dossier', { dossier: id });
      if (pad) { await wisBestanden([pad], t, { speur: true }); urlCache.delete(pad + '.jpg'); urlCache.delete(pad + '-klein.jpg'); }
      if (beeld?.startsWith('speurtocht/') && beeld !== pad) await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: [beeld + '.jpg', beeld + '-klein.jpg'] }) }).catch(() => {});
    },
    // ---- link with Foto's ----
    async speurStelVoor(foto, aan) { await rpc('speur_stel_voor', { foto, aan: !!aan }); },
    async speurVanFoto(foto) { return await rpc('speur_van_foto', { foto }).catch(speurFout); },
    async speurFotoNee(foto) { await rpc('speur_foto_nee', { foto }); },
    async speurAlbum(dossier, aan) { await rpc('speur_album', { dossier, aan: !!aan }); },
    // A sharper (or edited) big image with its own thumbnail: row first (the storage rule checks
    // it), then the files; the old version (under speurtocht/) goes, the photo's own files stay.
    // Head administrators: back to the original; the replaced version's files go.
    async speurOrigineel(dossier) {
      const t = await moetToken(), oud = await rpc('speur_origineel', { dossier });
      if (oud) await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: [oud + '.jpg', oud + '-klein.jpg'] }) }).catch(() => {});
    },
    // A missing thumbnail for a replaced image (replaced before 3 December 2026).
    async speurMiniatuur(beeld, klein) {
      const t = await moetToken();
      await opslag(`/fotos/${beeld}-klein.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: klein });
      urlCache.delete(beeld + '-klein.jpg');
    },
    async speurNieuwBeeld(dossier, blob, oud, klein) {
      const t = await moetToken(), nieuw = `speurtocht/${dossier}-${crypto.randomUUID()}`;
      await rpc('speur_zet_beeld', { dossier, beeld: nieuw });
      try { await opslag(`/fotos/${nieuw}.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: blob }); }
      catch {
        await rpc('speur_zet_beeld', { dossier, beeld: oud || null }).catch(() => {});
        throw fout('upload', MELD.upload);
      }
      // Without its thumbnail the overview shows the big image itself (Speur.miniatuur), so no reason to fail.
      if (klein) await opslag(`/fotos/${nieuw}-klein.jpg`, { method: 'POST', token: t, type: 'image/jpeg', body: klein }).catch(() => {});
      if (oud?.startsWith(`speurtocht/${dossier}-`)) await opslag('/fotos', { method: 'DELETE', token: t, type: 'application/json', body: JSON.stringify({ prefixes: [oud + '.jpg', oud + '-klein.jpg'] }) }).catch(() => {});
    },
    async speurBewaarCirkels(dossier, lijst) {
      await rpc('speur_bewaar_cirkels', { dossier, lijst: lijst.map(({ id, x, y, r }) => (id ? { id, x, y, r } : { x, y, r })) });
    },
    async speurNieuwePersoon({ voornaam, achternaam = '', bijnaam = '' }) {
      return 'p:' + await rpc('speur_nieuwe_persoon', { voornaam, achternaam, bijnaam }).catch(speurFout);
    },
    async speurBewerkPersoon(persoon, { voornaam, achternaam = '', bijnaam = '', status = null, geboortejaar = null }) {
      await rpc('speur_bewerk_persoon', { persoon: pid(persoon), voornaam, achternaam, bijnaam, status, geboortejaar }).catch(speurFout);
    },
    async speurContact(persoon, { email = '', telefoon = '', notitie = '' }) {
      await rpc('speur_contact', { persoon: pid(persoon), email, telefoon, notitie });
    },
    async speurVerwijderPersoon(persoon) { await rpc('speur_verwijder_persoon', { persoon: pid(persoon) }); },
    async speurSamenvoegen(van, naar) { await rpc('speur_samenvoegen', { van: pid(van), naar: pid(naar) }); },
    async speurKoppel(persoon, deelnemer) { await rpc('speur_koppel', { persoon: pid(persoon), deelnemer }).catch(speurFout); },
    async speurNietDubbel(een, ander) { await rpc('speur_niet_dubbel', { een: pid(een), ander: pid(ander) }); },
    // ---- Iedereen (Beheer, comité) ----
    async iedereen() { return await rpc('iedereen'); },
    // lijst: ['p:<id>' for persons, the registration id for participants]; returns the batch.
    async contactMarkeer(lijst, soort, op) { return await rpc('contact_markeer', { lijst, soort, op }); },
    async contactWeg({ batch = null, moment = null } = {}) { await rpc('contact_weg', { batch, moment }); },
    async deelnemerNotitie(id, notitie) { await rpc('deelnemer_notitie', { deelnemer: id, notitie }); },
    // The link was passed on outside the site; via = by whom (empty = the comité itself).
    async speurLinkComite(persoon, via, op) { await rpc('speur_link_comite', { persoon: pid(persoon), via: via || null, op }); },
    // actie: toevoegen, weg, terug (the mail came back), niet_terug.
    async adresZet(persoon, adres, actie) {
      await rpc('adres_zet', { persoon: pid(persoon), adres, actie }).catch(e => { throw e.message === 'adres' ? fout('adres', MELD.adres) : e; });
    },
    async speurVoorstel(id, aannemen) { await rpc('speur_voorstel', { voorstel: id, aannemen: !!aannemen }); },
    async speurMelding(cirkel, actie) { await rpc('speur_melding', { cirkel, actie }); },
  };

  if (DEMO) demoOmzetten();
  return { DEMO, DEMO_CODE, publiek, isNieuw, behaald, ...(DEMO ? { ...demo, ...demoSpeur } : { ...live, ...liveSpeur }) };
})();
