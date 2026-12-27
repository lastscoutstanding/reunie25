# Beheerhandleiding reünie 25 jaar Scouting Brandevoort

Alle instellingen buiten de code: GitHub, DNS bij de scouting (Threvon) en bij Webreus, Resend (mail) en Supabase (database en inloggen).
Werk dit bestand bij als er iets verandert. Geheime sleutels staan hier **nooit** in.

Legenda: ✅ gecontroleerd (DNS of live site) · 👤 door Bas ingesteld in een dashboard, niet door Claude gezien

Laatst bijgewerkt: 26 november 2026 (verhuisd naar reunie.scoutingbrandevoort.nl)

---

## Overzicht

```
bezoeker ──▶ reunie.scoutingbrandevoort.nl (GitHub Pages, repo reunie25, statische site)
                │  fetch met publishable key
                ▼
            Supabase (Ierland) ── database + inloggen met code
                │  SMTP
                ▼
            Resend ── verstuurt de mail met de inlogcode vanaf noreply@lastscoutstanding.com

GitHub Action "Dagelijkse update comité" (elke dag, rond het middaguur)
    ──▶ Supabase dagmail() met geheime sleutel ──▶ Resend-API ──▶ comitéleden met het vinkje aan
```

Het adres `reunie.scoutingbrandevoort.nl` staat in de DNS van de scouting (Threvon). De afzender van de inlogmails gebruikt het domein `lastscoutstanding.com` van Bas (DNS bij Webreus); mail naar dat domein zelf (mailboxen) loopt via Webreus, alleen de verzendmails van de site lopen via Resend.

---

## GitHub

| Wat | Waarde |
| --- | --- |
| Repo | `github.com/lastscoutstanding/reunie25`, branch `main`, public ✅ (afgesplitst uit `lastscoutstanding.com`, 22 november 2026) |
| Hosting | GitHub Pages (Deploy from a branch, `main`, root), eigen domein `reunie.scoutingbrandevoort.nl` via bestand `CNAME` ✅. Domein geverifieerd onder het profiel → Settings → Pages 👤 |
| HTTPS | Enforce HTTPS aan; certificaat van Let's Encrypt, vernieuwt GitHub zelf ✅. `lastscoutstanding.github.io/reunie25/` stuurt door ✅ |
| Lokale kopie | `/Users/familiekrom/Websites/reunie25` |
| Pushen | HTTPS met een fine-grained token in de macOS-sleutelhanger, geldig voor deze repo en `lastscoutstanding.com`, rechten Contents + Workflows (sinds 22 november 2026). **Verloopt rond 30 december 2026**: op tijd vernieuwen. |

Let op:
- GitHub Pages (Jekyll) publiceert geen mappen die met `_` of `.` beginnen. Daarom staan `_supabase/`, `_docs/` en `.claude/` wel in de repo maar niet op de site (gecontroleerd: `/_supabase/schema.sql` geeft 404 ✅).
- Geen `.nojekyll` toevoegen: dan worden die mappen wél gepubliceerd.
- Na een push duurt het ongeveer een minuut voordat de site bijgewerkt is. Verversen met Cmd+Shift+R.

---

## DNS bij de scouting (Threvon)

Domein `scoutingbrandevoort.nl`, nameservers `ns01`–`ns03.threvon.nl` en `ns04.threvon.eu` ✅. Beheerd door de scouting, niet door Bas. Gezet op verzoek van Bas, gecontroleerd met `dig` (26 november 2026 ✅):

| Type | Naam | Waarde | Voor |
| --- | --- | --- | --- |
| CNAME | `reunie` | `lastscoutstanding.github.io.` | GitHub Pages |
| TXT | `_github-pages-challenge-lastscoutstanding.reunie` | verificatiecode van GitHub | alleen dit GitHub-account mag het adres gebruiken |

- Er staat een wildcard (`*` → `85.10.155.74`, de WordPress-site); het record `reunie` gaat daarvoor.
- Geen CAA-record. Komt er een, dan moet `0 issue "letsencrypt.org"` erbij, anders kan GitHub het certificaat niet vernieuwen.
- Na de reünie de scouting vragen beide records weg te halen (zie `_docs/verhuizing.md`, afbouw).

---

## Webreus (lastscoutstanding.com)

Nodig voor de afzender van de inlogmails (Resend). Het domein zelf stuurt door naar de reünie (repo `lastscoutstanding.com`). Het testrecord `reunie` (CNAME) is na de verhuizing weggehaald (26 november 2026).

Domein `lastscoutstanding.com`, parkeerabonnement. Nameservers `ns10.webreus.net` en `ns11.webreus.net` ✅.
DNS-records (gecontroleerd met `dig`, 18 november 2026 ✅):

| Type | Naam | Waarde | Voor |
| --- | --- | --- | --- |
| A | `lastscoutstanding.com` | `185.199.108.153`, `.109.153`, `.110.153`, `.111.153` | GitHub Pages |
| AAAA | `lastscoutstanding.com` | `2606:50c0:8000::153`, `8001::153`, `8002::153`, `8003::153` | GitHub Pages |
| CNAME | `www` | `lastscoutstanding.github.io.` | GitHub Pages |
| TXT | `resend._domainkey` | `p=MIGfMA0…` (lange sleutel van Resend) | Resend, DKIM |
| CNAME | `send` | `send.forge.rmta.net.` | Resend, afzender/bounces (MX en SPF lopen via deze doorverwijzing) |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | DMARC |
| MX | `lastscoutstanding.com` | `10 mx-in-3.webreus.nl.`, `10 mx-in-4.webreus.nl.` | mail van Webreus |
| TXT | `lastscoutstanding.com` | `v=spf1 include:spf.webreus.email -all` | SPF van Webreus |
| CNAME | `autoconfig`, `autodiscover`, `imap`, `mail`, `pop3`, `smtp` | `autoconfig.webreus.email.` / `autodiscover.webreus.email.` / `webreus.email.` | standaardrecords van Webreus |

Niet aankomen: de records voor GitHub Pages en de drie van Resend. De records van Webreus mogen blijven staan; ze zitten Resend niet in de weg.

---

## Resend (verzendmail)

| Wat | Waarde |
| --- | --- |
| Account | 👤 aangemaakt door Bas |
| Domein | `lastscoutstanding.com`, geverifieerd 👤 (DNS-records zie Webreus ✅) |
| Regio | Ireland (eu-west-1) 👤, bevestigd door Bas |
| API-sleutel | 👤 alleen "Sending access", staat alleen in Supabase (SMTP-wachtwoord). Nergens anders bewaren. |
| Gratis limiet | 3.000 mails per maand, **100 per dag** (resend.com/pricing, 18 november 2026) |

Bij veel aanmeldingen op één dag (aankondiging): na 100 mails krijgen mensen pas de volgende dag een code. Aankondiging spreiden of Resend tijdelijk upgraden. De dagelijkse update van het comité telt ook mee (hooguit één mail per comitélid per dag).

### Dagelijkse update voor het comité (december 2026)

Elke dag rond het middaguur krijgen comitéleden die het aanzetten (Beheer → Comité, "📬 Dagelijkse update per mail") een mail, alleen als er sinds hun vorige mail iets nieuws is. Wat nog openstaat (te beoordelen, om te beslissen, nog niet betaald) gaat dan mee, maar is zelf geen reden voor een mail. Kletsen en nieuwe herinneringen bij het Kampvuur staan erin als er toch een mail gaat. Werkt via `.github/workflows/dagmail.yml` en `_tools/dagmail.py`.

Eenmalig instellen 👤:
1. **Sleutel maken** in Terminal: `openssl rand -hex 32`. Bewaar hem alleen in stap 2 en 3.
2. **Supabase** → SQL Editor (nadat het schema opnieuw gedraaid is):
   `delete from public.dagmail_sleutel; insert into public.dagmail_sleutel (hash) values (encode(sha256(convert_to('<sleutel>', 'UTF8')), 'hex'));`
   Alleen de hash staat in de database.
3. **GitHub** → repo → Settings → Secrets and variables → Actions → New repository secret: `DAGMAIL_SLEUTEL` = de sleutel.
4. **Resend** → API Keys → Create: naam "dagmail", permission "Sending access", domain `lastscoutstanding.com`. In GitHub als secret `RESEND_API_KEY`. Niet dezelfde sleutel als in Supabase (dan kun je ze los intrekken).
5. **Proberen**: GitHub → Actions → "Dagelijkse update comité" → Run workflow (verstuurt meteen, alleen bij iets nieuws). Wie het vinkje net aanzette, krijgt alles van de afgelopen 24 uur.

Let op:
- De repo is openbaar, dus de log van de Action ook: het script schrijft alleen onderwerpregels (met aantallen) en foutcodes, nooit namen of adressen.
- GitHub rekent in UTC: de Action start om 4:00 en 5:00 UTC en verstuurt alleen in de run die 6:00 Nederlandse tijd is. GitHub start de runs ruim 5 tot 7,5 uur te laat (gemeten 18–25 december 2026), dus de mail komt tussen 11:30 en 13:30. Bewust zo gelaten (Bas, 25 december 2026).
- Lukt een mail niet, dan wordt de Action rood (GitHub mailt Bas) en komt alles de volgende dag nog een keer mee (max. 7 dagen terug).
- Sleutel vervangen: stap 1–3 opnieuw. Uitzetten voor iedereen: de workflow uitzetten bij Actions.
- Testen zonder netwerk: `python3 -I _tools/dagmail.py --test voorbeeld.json uitmap/` (voorbeeld.json = wat `dagmail()` teruggeeft).
- Dezelfde run mailt ook deelnemers die een antwoord van het comité (brievenbus) nog niet op Mijn inschrijving lazen: één mail per persoon, onderwerp "Antwoord van het reüniecomité", met de tekst van het antwoord. Dit hangt niet af van het vinkje van een comitélid.

---

## Supabase (database en inloggen)

| Wat | Waarde |
| --- | --- |
| Account | 👤 aangemaakt door Bas, inloggen via GitHub |
| Project | `glvrsppggmfksimpfckp`, URL `https://glvrsppggmfksimpfckp.supabase.co` ✅ |
| Regio | Ierland (eu-west-1) 👤, bevestigd door Bas |
| Abonnement | Free: 500 MB database, 1 GB opslag, 5 GB verkeer per maand, 50.000 gebruikers per maand. Geen automatische backups. |
| Publishable key | `sb_publishable_drDnd…` staat in `data.js` ✅. Is openbaar bedoeld. De **secret / service_role key** nooit in de site, de repo of een chat. |
| Schema | `_supabase/schema.sql` gedraaid in de SQL Editor 👤, rechten gecontroleerd ✅. Mag opnieuw gedraaid worden na wijzigingen. |

### Authentication

| Instelling | Waarde |
| --- | --- |
| Inloggen | e-mail met code (OTP), geen wachtwoord. Inschrijven maakt de login aan, inloggen niet. |
| Site URL | 👤 `https://reunie.scoutingbrandevoort.nl` (Authentication → URL Configuration, 26 november 2026). De site werkt vanaf elk adres; dit is alleen netjes |
| SMTP | 👤 custom SMTP aan: host `smtp.resend.com`, poort `465`, gebruiker `resend`, wachtwoord = Resend API-sleutel, afzender `noreply@lastscoutstanding.com`, naam `Reünie Scouting Brandevoort` |
| Mailtemplates | 👤 "Magic Link" en "Confirm signup" bevatten `{{ .Token }}` (de code van 6 cijfers), geen link. Getest door Bas: werkt. |
| Rate limit mails | 100 per uur (was standaard 30): Authentication → Rate Limits. Let op: Resend gratis = 100 per dag. |

### Database (zie `_supabase/schema.sql`)

| Onderdeel | Wat het doet |
| --- | --- |
| tabel `deelnemers` | één rij per persoon, gekoppeld aan de login; alleen eigen rij lezen/wijzigen/verwijderen (row level security). Comité leest alle rijen. Kolom `betaald_op`: datum waarop het comité de betaling zag, alleen te wijzigen door het comité. Kolom `erbij` (`ja`/`misschien`/`nee`) met `erbij_sinds`: de deelnemer en het comité passen hem aan |
| tabel `beheerders` | comité: `email`, `rol` (`beheerder` of `hoofdbeheerder`), `toegevoegd_door`, `toegevoegd_op`. Niet direct leesbaar via de site. Gewone beheerders voegt een hoofdbeheerder toe op Beheer → Comité. Hoofdbeheerders alleen in de SQL Editor: `insert into public.beheerders (email, rol) values ('naam@example.com', 'hoofdbeheerder') on conflict (email) do update set rol = 'hoofdbeheerder';` |
| tabel `geparkeerd` | inschrijvingen die het comité even heeft geparkeerd (`deelnemer`, `reden`, `door`, `op`). Zolang iemand erin staat: niet in `publieke_deelnemers()`, `aantal_deelnemers()` en `aantal_erbij()`, en `mag_verhalen()` geeft false (geen Kampvuur, geen profielfoto's). Eigen inschrijving lezen en aanpassen blijft mogen. Vrijgeven = rij weg |
| tabel `geblokkeerd` | adressen die het comité verwijderde en blokkeerde (`email`, `reden`, `door`, `op`). Zo'n adres krijgt geen code meer bij inschrijven en de trigger weigert een nieuwe rij. Deblokkeren op Beheer → Comité |
| tabel `verhalen` | herinneringen bij het Kampvuur (sinds december 2026 verhalen en foto's samen): titel en tekst mogen leeg, de foto's hangen eraan via `fotos.verhaal`. Alleen eigen rijen direct leesbaar, de rest via functies. Status `nieuw` → comité plaatst of wijst af; `gemeld` = verborgen na een melding. Hartjes en reacties horen bij de herinnering |
| tabel `fotos` + bucket `fotos` (Storage) | foto's van een herinnering (`verhaal`, `volgorde`, `titel` = onderschrift), elk met een eigen status, zodat één foto gemeld of afgewezen kan worden. Bucket is privé, alleen JPEG tot 1 MB; regels op `storage.objects`: uploaden in je eigen map, bekijken als `foto_zichtbaar()` (foto én herinnering geplaatst), verwijderen eigen map of comité. Max. 30 per persoon, 10 per herinnering. Triggers: `fotos_herinnering` (een foto zonder herinnering krijgt er een), `fotos_weg` (een lege herinnering gaat mee), `verhalen_fotos_mee` (speltak, jaar en naam gaan mee naar de foto's). Verbruik: Storage in het dashboard, of de tegel op Beheer → Te beoordelen |
| `publieke_deelnemers()` | lijst voor "Wie doen er mee?", verborgen velden zijn leeg; e-mail komt nooit mee (en `erbij` ook niet) |
| `aantal_deelnemers()` | totaal aantal inschrijvingen (ook gebruikt door de keep-alive) |
| `aantal_erbij()` | aantallen ja/misschien/nee voor de tellers op de home en "Wie doen er mee?"; nooit wie |
| `zet_erbij()` | comité: "Erbij?" van iemand anders aanpassen (pagina Beheer) |
| `verwijder_mij()` | uitschrijven: wist login en inschrijving (alleen ingelogd) |
| `zet_betaald()` | comité: betaling afvinken of terugzetten (pagina Beheer) |
| `is_beheerder()` | bepaalt of iemand de pagina Beheer en de link in het menu krijgt |
| `mijn_rol()`, `is_hoofdbeheerder()` | rol van wie ingelogd is; hoofdbeheerders zien op Beheer → Comité de knoppen toevoegen/weghalen |
| `comite()`, `comite_toevoegen()`, `comite_weghalen()` | comitélijst (alleen comité) en gewone beheerders toevoegen/weghalen (alleen hoofdbeheerders) |
| `parkeer()`, `geef_vrij()`, `geparkeerden()` | comité: inschrijving parkeren (met optionele reden), vrijgeven, en de lijst met reden. Niet jezelf, geen comité-adressen |
| `verwijder_deelnemer()` | comité: inschrijving + login wissen, eventueel adres blokkeren. Niet voor jezelf; comité-adressen niet blokkeren |
| `geblokkeerde()`, `deblokkeer()`, `is_geblokkeerd_adres()` | lijst en deblokkeren (comité); de laatste gebruikt het inschrijfformulier en verraadt alleen óf een adres geblokkeerd is |
| `herinneringen_lijst()`, `bewerk_fotos()`, `aantal_verhalen()`, `mag_verhalen()`, `meld_verhaal()` | Kampvuur → Herinneringen: geplaatste + eigen herinneringen met hun foto's, volgorde en onderschriften van je eigen foto's, aantal voor bezoekers, de hele herinnering melden |
| `herinneringen_te_beoordelen()`, `beoordeel_verhaal()` | comité: tabblad Te beoordelen, één kaart per herinnering (plaatsen, ook de wachtende foto's; afwijzen, aanpassen, verwijderen) |
| `aantal_fotos()`, `meld_foto()`, `beoordeel_foto()`, `foto_opslag()`, `fotos_van()` | foto's: aantal, één foto melden, één foto plaatsen of afwijzen, opslaggebruik, opruimen bij verwijderen. Oud en niet meer gebruikt (weg na de opruimstap): `verhalen_lijst()`, `te_beoordelen()`, `fotos_lijst()`, `fotos_te_beoordelen()`, `bewerk_foto()` |
| `is_comite_adres()` | inlogpagina: een comitélid zonder inschrijving krijgt toch een code (de login wordt dan aangemaakt). Verraadt alleen óf een adres in het comité zit |
| tabel `reacties` + `reacties_lijst()`, `aantal_reacties()`, `nieuwe_reacties()`, `plaats_reactie()`, `verwijder_reactie()`, `meld_reactie()`, `reacties_te_beoordelen()`, `beoordeel_reactie()` | Kampvuur → Kletsen: losse berichten, antwoorden en reacties bij herinneringen (max. 500 tekens, 30 per uur per persoon). Geen controle vooraf; `gemeld` = verborgen tot het comité beslist. Optioneel één foto per bericht (`beeld`, bestanden `reactie/<uuid>.jpg` en `-klein.jpg`, zonder user-id in het pad); telt mee voor de 30 foto's per persoon. Geen directe toegang. "Gezien" voor deelnemers staat in de browser (localStorage), niet in de database |
| tabellen `dossiers`, `cirkels`, `gezochten`, `gezocht_contact`, `voorstellen`, `speur_sleutels`, `speur_nee` | Kampvuur → Speurtocht: groepsfoto's (`dossiers`, concept of zichtbaar; bestanden `speurtocht/<id>.jpg` en `-klein.jpg` in de bucket `fotos`), genummerde cirkels met een naam (een deelnemer of iemand uit `gezochten`), contactgegevens en notities (alleen comité), een andere naam voor een gezicht (`voorstellen`), sleutels waarmee de site deelnemers aanwijst zonder hun id, en paren die "geen dubbele" zijn. Geen directe toegang |
| `speurtocht()`, `speur_aantal()`, `speur_noem()`, `speur_wis_naam()`, `speur_link()`, `speur_meld()` | deelnemers: dossiers met cirkels en de namenlijst, aantal voor de tegel en bezoekers, een naam zetten (bij een naam van een ander wordt het een voorstel), eigen naam/voorstel intrekken, "Ik stuur de link door" (telt 14 dagen), melden |
| kolommen `fotos.speur`, `fotos.groot`, `dossiers.foto`, `dossiers.album`, `dossiers.beeld` + `dossier_zichtbaar()`, `speur_stel_voor()`, `speur_van_foto()`, `speur_foto_nee()`, `speur_album()`, `speur_zet_beeld()`, `speur_origineel()` (hoofdbeheerders: terug naar het origineel) | koppeling Speurtocht–Foto's: een deler stelt een groepsfoto voor (`speur` = voorgesteld/dossier/nee, met `<pad>-groot.jpg` van 3000 px als het bij het delen is aangevinkt); "Maak er een dossier van" (zelfde bestanden, `dossiers.foto`, gaat mee weg met de foto); dossier van het comité ook bij Herinneringen (`dossiers.album`, een eigen herinnering "gedeeld door het comité" met een foto met pad `speurtocht/…`); scherpere versie (`dossiers.beeld`) |
| kolommen `gezochten.geboortejaar`, `gezochten.bron` (`speurtocht`/`mail`), tabellen `gezocht_adressen` (meer adressen per persoon, `terug_op` = mail kwam terug) en `contactmomenten` (logboek: persoon of inschrijving, soort uitnodiging/herinnering/betaal/foto/anders/link, datum, `batch`, `via` = wie de link doorstuurde) , tabel `gebeurtenissen` (automatisch logboek: ingeschreven, erbij, betaald, geparkeerd, gekoppeld, genoemd, uitgeschreven; gevuld door triggers) + `iedereen()`, `contact_markeer()`, `contact_weg()`, `adres_zet()`, `speur_link_comite()`, `iedereen_status()`, `adres_norm()`, `speur_koppel_intern()`, trigger `deelnemers_iedereen` | Beheer → Iedereen (alleen comité): één lijst van inschrijvingen en personen, met adressen en logboek. Gemaild naar een adres dat niet terugkwam = status "comité heeft contact", anders weer "gezocht". Wie zich inschrijft met adres én naam van de lijst, wordt meteen gekoppeld. Mensen uit het mailbestand (`bron` = mail) ziet een deelnemer pas als ze bij een gezicht op een zichtbare foto staan. Geen directe toegang |
| tabel `spelbeheerders` + `is_spelbeheerder()`, `spelbeheerders()`, `spel_toevoegen()`, `spel_weghalen()`, `spelbeheer()`, `spel_kies()`, `spel_weg()`, `mag_spelbeheer()`, `mag_dossiers()` | deelnemers (ook comitéleden) die de Speurtocht doen: sinds 6 december 2026 werken alleen zij en de hoofdbeheerder aan de dossiers (`mag_dossiers()`); personen aanpassen en samenvoegen kan het hele comité (`mag_speur_beheren()`). Moeten ingeschreven zijn en niet geparkeerd (comitéleden niet). Toevoegen en weghalen: de hoofdbeheerder (Beheer → Comité, op adres) en de spelbeheerders (Beheer → Speurtocht, kiezen uit wie meedoet; `spelbeheer()` geeft hun geen adressen maar een `ref` = md5 van het adres). Niet direct leesbaar |
| `speur_beheer()`, `speur_nieuw_dossier()`, `speur_bewerk_dossier()`, `speur_verwijder_dossier()`, `speur_bewaar_cirkels()`, `speur_nieuwe_persoon()`, `speur_bewerk_persoon()`, `speur_contact()`, `speur_verwijder_persoon()`, `speur_samenvoegen()`, `speur_koppel()`, `speur_niet_dubbel()`, `speur_voorstel()`, `speur_melding()` | Beheer → Speurtocht. Wie mag: `mag_speur_beheren()` (comité en spelbeheerders). Contactgegevens en koppelen aan een inschrijving alleen het comité (`is_beheerder()`). Opslagregels "speurtocht uploaden" en "speurtocht verwijderen"; bekijken via `foto_zichtbaar()` |
| kolommen `gesprekken.vraag`, `gesprekken.deelnemer_gezien`, `berichten.van_deelnemer`, `berichten.aan_deelnemer`, `berichten.gemaild` + `stuur_brief()`, `mijn_brieven()`, `brieven_gezien()`, `nieuwe_antwoorden()` | Brievenbus: een deelnemer stuurt het comité een bericht (max. 20 per dag). Het komt in Overleg als gesprek van soort `brief` (één per persoon, `ref` = id van de inschrijving). Alleen berichten van het comité met `aan_deelnemer` ziet de deelnemer (op Mijn inschrijving); de rest is intern. `publieke_deelnemers()` geeft ingelogde deelnemers een kolom `comite` (label en knop op het kaartje) |
| tabel `foto_max` + `fotos_max()`, `zet_foto_max()`, `foto_telling()` | het maximum aantal foto's per persoon: 30, of meer als het comité dat gaf (elke beheerder, 30–1000, vanuit het brievenbus-gesprek; 30 = rij weg). Geen directe toegang |
| `insigne_stand()`, `insignes_van()`, `mijn_insignes()` | insignes voor meedoen (Fotograaf 5 foto's en Hoffotograaf 15, Verhalenverteller 1 verhaal en Kampvuurlegende 5, Speurneus 5 namen en Meesterspeurder 25, Kampvuurstoker 10 berichten, Vroege vogel ingeschreven vóór 1 december 2026); de drempels staan alleen in `insigne_stand()`. `publieke_deelnemers()` geeft ingelogde deelnemers een kolom `insignes`; `mijn_insignes()` geeft je eigen voortgang |
| kolommen `deelnemers.jamborees`, `eagle` + `wis_bijzonder()` | World Jamborees (jaren; landen in `jamborees.txt`) en Eagle Scout, zelf ingevuld op het formulier. Zichtbaar samen met de speltakken. Het comité kan ze alleen weghalen |
| kolom `deelnemers.eigen_insigne` | het zelfgekozen insigne, `tekening:kleur` (bijvoorbeeld `fikkie:roze`); de lijsten staan in `reunie.js` (`EIGEN`, `KLEUREN`). Een tekening of kleur erbij vraagt geen schemawijziging |
| `dagmail_antwoorden_gemaild()` | de dagelijkse Action mailt deelnemers een antwoord van het comité dat ze na een nacht nog niet op de site lazen (`dagmail()` → `antwoorden`, afgelopen 7 dagen), en zet die berichten dan op `gemaild`. Zelfde geheime sleutel |
| tabel `gezien` + `mijn_gezien()`, `zet_gezien()`, `nieuw_voor_mij()` | comité: wat iemand in Overleg en Te beoordelen al gezien heeft, voor de gele bolletjes (op elk apparaat). Geen directe toegang. `fotos.bijgewerkt` = wanneer een foto binnenkwam of gemeld werd |
| trigger `deelnemers_stempel` | vult e-mail en datums zelf in (ook `erbij_sinds` bij een andere keuze); een deelnemer kan `betaald_op` niet zelf veranderen. Wijzigingen in de Table Editor of SQL Editor laat hij met rust |

### Let op bij het gratis abonnement

- Een project **pauzeert na een week zonder activiteit**. De site werkt dan niet tot het project in het dashboard weer wordt aangezet. Daarom vraagt een GitHub Action (`.github/workflows/supabase-keep-alive.yml`) elke 3 dagen het aantal inschrijvingen op. Controleren: GitHub → repo → Actions → "Supabase keep-alive" (groene vinkjes). Met "Run workflow" kun je hem met de hand starten. Let op: GitHub zet geplande workflows uit als er 60 dagen niets in de repo is veranderd; dan staat er een melding bij de workflow en zet je hem daar weer aan.
- Geen backups: af en toe zelf een export maken (Table Editor → `deelnemers` → Export CSV).

---

## Website (code in de repo)

| Wat | Waar |
| --- | --- |
| Reüniesite | de root van de repo; `lastscoutstanding.com/reunie25/` stuurt door (in die repo) |
| Koppeling met Supabase | alleen `data.js`. `SUPABASE_KEY` leeg maken = terug naar demomodus (alles in de browser, code `123456`) |
| Inhoud die je zelf bijhoudt | `programma.txt`, `vragen.txt`, `speltakken.txt`, `betalen.txt` (uitleg bovenin elk bestand) |
| Betalen | `betalen.txt`: bedrag, betaallink, IBAN. Leeg = geen betaalblok. Verlopen link: nieuwe erin zetten. Het comité vinkt betalingen af op `beheer.html` |
| Beheer | `beheer.html`: tabblad Inschrijvingen (zoeken, filter incl. "Nieuw deze week", details, parkeren/vrijgeven, verwijderen/blokkeren (alleen bij geparkeerd), CSV, adressen kopiëren, betaald afvinken) tabblad Iedereen (`#iedereen`: iedereen die we willen bereiken, tegels als filter, adressen kopiëren of CSV met daarna de vraag "in het logboek zetten?", adressen en bounces, logboek, "Om te beslissen" bij een inschrijving met een adres van de lijst), tabblad Speurtocht (`#speurtocht`: dossiers uploaden, cirkels zetten, zichtbaar maken; Beslissen; personen met geboortejaar en contactgegevens, samenvoegen, koppelen, CSV) en tabblad Comité (`#comite`: lijst, toevoegen/weghalen, geblokkeerde adressen, "Wie mag wat?"). Alleen voor adressen in `beheerders` |
| Privacyverklaring | `privacy.html`: contact Reüniecomité, Blokhut de Brandnetel, Brandevoort 13-A, 5706 KA Helmond, reunie@scoutingbrandevoort.nl |
| Lokaal testen | in de repo: `python3 -m http.server 8000`, dan `http://localhost:8000/` (let op: praat met de echte database) |
| Projectcontext voor Claude | `.claude/CLAUDE.md` |

---

## Terugkerende taken en deadlines

- [x] Rate limit mails in Supabase opgehoogd naar 100 per uur.
- [ ] Aankondiging eventueel spreiden vanwege max. 100 mails per dag bij Resend.
- [ ] Overige comité-adressen toevoegen via Beheer → Comité (Bas staat erin).
- [ ] Bij het wissen na de reünie ook de tabellen `beheerders`, `geblokkeerd`, `geparkeerd`, `verhalen`, `fotos`, `reacties`, `dossiers`, `cirkels`, `gezochten`, `gezocht_contact`, `gezocht_adressen`, `contactmomenten`, `gebeurtenissen`, `deelnemer_notities`, `voorstellen`, `speur_sleutels`, `speur_nee`, `spelbeheerders` en `dagmail_sleutel` leegmaken, en de bucket `fotos` legen, ook de map `speurtocht` (Storage → fotos → alles selecteren → Delete).
- [ ] Opslag van de foto's in de gaten houden (gratis: 1 GB).
- [ ] GitHub-token vernieuwen vóór ongeveer 30 december 2026.
- [x] Keep-alive tegen het pauzeren van Supabase (GitHub Action, 20 nov 2026).
- [ ] Na het wissen (augustus 2027) de keep-alive-workflow en de dagmail-workflow weghalen, en de Resend-sleutel "dagmail" intrekken.
- [ ] Af en toe een CSV-export van `deelnemers` bewaren.
- [ ] **Uiterlijk 23 augustus 2027 alle gegevens wissen** (belofte in de privacyverklaring): in Supabase de tabel `deelnemers` leegmaken en onder Authentication → Users alle gebruikers verwijderen. Daarna de site aanpassen (inschrijven dicht).

---

## Wijzigingen

| Datum | Wat |
| --- | --- |
| 16 nov 2026 | Repo hernoemd naar lastscoutstanding.com; token uitgebreid naar deze repo |
| 17 nov 2026 | Reüniesite in `reunie25/` (repo lastscoutstanding.com) live in demomodus; root stuurt door |
| 18 nov 2026 | Supabase-project (Ierland), schema, Resend + DNS bij Webreus, SMTP en templates; site live gekoppeld; privacyverklaring af |
| 19 nov 2026 | Kolommen `bijnaam` en `toon_bijnaam`; `publieke_deelnemers()` geeft ook de bijnaam. Schema opnieuw gedraaid vóór de push |
| 19 nov 2026 | Pagina Beheer, kolom `betaald_op`, functie `zet_betaald()`, aangepaste trigger; betaalblok via `betalen.txt`. Schema opnieuw gedraaid, Bas toegevoegd aan `beheerders` ✅ |
| 19 nov 2026 | Rollen beheerder/hoofdbeheerder, tabblad Comité op Beheer, comitéleden kunnen inloggen zonder inschrijving. Schema opnieuw gedraaid, Bas hoofdbeheerder ✅ |
| 19 nov 2026 | Opslagregel "fotos bekijken" aangepast: eigen map en comité mogen altijd selecteren, anders bleven bestanden van verwijderde foto's achter. Schema gedraaid, achtergebleven bestanden opgeruimd ✅ |
| 19 nov 2026 | Foto's bij Herinneringen: bucket `fotos`, tabel `fotos`, beoordelen op Beheer, privacyverklaring aangevuld. Schema opnieuw gedraaid ✅ |
| 19 nov 2026 | Herinneringen met verhalen, tabblad Te beoordelen op Beheer, tabel `verhalen`, privacyverklaring aangevuld. Schema opnieuw gedraaid ✅ |
| 19 nov 2026 | Verwijderen en blokkeren op Beheer, tabel `geblokkeerd`, label "nieuw". Geen goedkeuring vooraf (besloten na mockup). Schema opnieuw gedraaid ✅ |
| 22 nov 2026 | Vraag "Ben je erbij?" (ja/misschien/nee): kolommen `erbij` en `erbij_sinds`, functies `aantal_erbij()` en `zet_erbij()`, aangepaste trigger; privacyverklaring aangevuld. Schema opnieuw gedraaid ✅ |
| 22 nov 2026 | Bolletjes voor het comité = "nieuw sinds je laatst keek": tabel `gezien`, functies `mijn_gezien()`, `zet_gezien()`, `nieuw_voor_mij()`, kolom `fotos.bijgewerkt`; privacyverklaring aangevuld. Schema opnieuw gedraaid ✅ |
| 22 nov 2026 | Oude speltaknamen ("Heette toen"): `takken` kan per speltak een `naam` hebben, max. 30 tekens (functie `takken_namen_ok()`, constraint `takken_namen_kort`). Schema opnieuw gedraaid ✅ |
| 26 nov 2026 | Verhuisd naar de repo `reunie25` op https://reunie.scoutingbrandevoort.nl: DNS-records bij de scouting (Threvon), domein geverifieerd, Enforce HTTPS, oude links sturen door, keep-alive alleen nog hier, Supabase Site URL aangepast, testrecord bij Webreus weg |
| 26 nov 2026 | Herinneringen heet nu Kampvuur (`kampvuur.html`, oude adres stuurt door), met Kletsen: tabel `reacties` en functies, `aantal_te_beoordelen()` en `nieuw_voor_mij()` tellen gemelde berichten mee; privacyverklaring aangevuld. Schema opnieuw gedraaid ✅ (live: `aantal_reacties` geeft 0, `reacties_lijst` geweigerd voor bezoekers) |
| 29 nov 2026 | Parkeren op Beheer: tabel `geparkeerd`, functies `parkeer()`, `geef_vrij()`, `geparkeerden()`; `mag_verhalen()`, `publieke_deelnemers()`, `aantal_deelnemers()`, `aantal_erbij()` en de trigger `profielfotos_stempel` slaan geparkeerden over. Schema opnieuw gedraaid ✅, parkeren en vrijgeven live getest |
| 30 nov 2026 | Speurtocht bij het Kampvuur: tabellen `dossiers`, `cirkels`, `gezochten`, `gezocht_contact`, `voorstellen`, `speur_sleutels`, `speur_nee`, `spelbeheerders`, de `speur_…`- en `spel_…`-functies, opslagregels voor de map `speurtocht/`, `foto_zichtbaar()` aangepast; privacyverklaring aangevuld. Schema gedraaid ✅; 1 dec: fix in `speur_bewaar_cirkels` gedraaid, cirkels opslaan live getest |
| 1 dec 2026 | Koppeling Speurtocht–Foto's (zie de tabel hierboven); `fotos_stempel`, `foto_zichtbaar`, `speur_bestand`, `speurtocht()`, `speur_aantal()`, `speur_beheer()` en `speur_verwijder_dossier()` aangepast; privacyverklaring aangevuld. Schema nog draaien |
| 3 dec 2026 | Herinneringen: verhalen en foto's samen (tabel `verhalen` = herinnering, `fotos.verhaal` en `fotos.volgorde`, triggers `fotos_herinnering`, `fotos_weg`, `verhalen_fotos_mee`, nieuwe `herinneringen_lijst()`, `bewerk_fotos()`, `herinneringen_te_beoordelen()`; `beoordeel_verhaal()`, `foto_zichtbaar()`, `fotos_stempel`, de tellers, `zet_hartje()`, `plaats_reactie()` en `speur_van_foto()` aangepast; bestaande verhalen en foto's eenmalig omgezet, hartjes en reacties gaan mee). Schema gedraaid ✅, omzetting gecontroleerd |
| 6 dec 2026 | Dossiers alleen voor spelbeheerders: nieuwe functies `mag_dossiers()` (hoofdbeheerder of spelbeheerder), `mag_spelbeheer()`, `spelbeheer()`, `spel_kies()` en `spel_weg()`; de dossierfuncties (`speur_nieuw_dossier`, `speur_bewerk_dossier`, `speur_verwijder_dossier`, `speur_bewaar_cirkels`, `speur_voorstel`, `speur_melding`, `speur_van_foto`, `speur_foto_nee`, `speur_album`, `speur_zet_beeld`), `speur_bestand()` en de opslagregel "speurtocht verwijderen" vragen nu `mag_dossiers()`; `spel_toevoegen()` alleen hoofdbeheerders, `spel_weghalen()` hoofdbeheerders en spelbeheerders. Gedraaid door Bas, 6 dec 2026 |
| 6 dec 2026 | Notities bij inschrijvingen: tabel `deelnemer_notities` (alleen comité, gaat mee weg met de inschrijving), functie `deelnemer_notitie()`; `iedereen()` geeft ook `notities`; `speur_koppel_intern()` neemt de notitie van de persoon mee. Gedraaid door Bas, 6 dec 2026 |
| 6 dec 2026 | Logboek: toegevoegd aan of weggehaald uit het comité of de spelbeheerders (`rollen_gebeurtenis()`, triggers op `beheerders` en `spelbeheerders`, eenmalig gevuld voor wie het nu is; soorten `comite`, `comite_weg`, `spel`, `spel_weg`). Alleen voor wie met dat adres ingeschreven is. Gedraaid door Bas, 6 dec 2026 |
| 6 dec 2026 | Spelbeheerders: `verwijder_mij()` en `verwijder_deelnemer()` halen het adres ook uit `spelbeheerders` (het werk in de Speurtocht blijft). Gedraaid door Bas, 6 dec 2026 |
| 6 dec 2026 | Automatisch logboek en uitschrijven: tabel `gebeurtenissen` met triggers `deelnemers_gebeurtenis`, `geparkeerd_gebeurtenis`, `cirkels_gebeurtenis` en hulpfunctie `gebeurtenis_door()`, eenmalig gevuld met wat al bekend was; `gezochten.bron` krijgt `uitgeschreven`; `verwijder_mij()` (bewaart voor- en achternaam als persoon met status nee), `iedereen()` (geeft ook `gebeurtenissen`), `speurtocht()` (uitgeschrevenen niet voor deelnemers), `speur_koppel_intern()` en `speur_samenvoegen()` aangepast. Gedraaid door Bas, 6 dec 2026 |
| 6 dec 2026 | Eén persoonskaart: kolommen `gezochten.link_wie` en `contactmomenten.via`, soort `link` in `contactmomenten`; nieuwe functie `speur_link_comite()`; `speur_link()` (zet een logregel, "Lukt toch niet" haalt die weer weg), `iedereen_status()` (een link door iemand anders is geen contact, een link door het comité wel), `iedereen()`, `speur_beheer()`, `speur_samenvoegen()` en `speur_koppel_intern()` aangepast. Gedraaid door Bas, 6 dec 2026 |
| 5 dec 2026 | Iedereen: kolommen `gezochten.geboortejaar`/`bron`, tabellen `gezocht_adressen` en `contactmomenten` (e-mail uit `gezocht_contact` overgezet), nieuwe functies en trigger (zie de tabel hierboven); `speurtocht()`, `speur_beheer()`, `speur_bewerk_persoon()` (nieuwe parameter `geboortejaar`), `speur_contact()`, `speur_samenvoegen()` en `speur_koppel()` aangepast. Daarna eenmalig de import van het mailbestand (SQL buiten de repo). Privacyverklaring aangevuld. Gedraaid door Bas, 6 dec 2026 |
| 17 dec 2026 | Dagelijkse update voor het comité: kolommen `beheerders.dagmail`/`dagmail_laatst`, tabel `dagmail_sleutel`, functies `zet_dagmail`, `dagmail`, `dagmail_verstuurd`, aangepaste `comite()`; workflow `dagmail.yml`, secrets `DAGMAIL_SLEUTEL` en `RESEND_API_KEY` 👤 |
| 21 dec 2026 | Foto bij een reactie of bericht: kolom `reacties.beeld` (`reactie/<uuid>`, tekst mag dan leeg), functies `fotos_geteld()` en `fotos_max()` (30, telt foto's in herinneringen en berichten), `mijn_reactie_bestand()` en `reactie_wees()` met opslagregels "reactiefoto uploaden/wees/verwijderen"; aangepast: `fotos_stempel`, `foto_zichtbaar()`, `fotos_van()` (ook voor jezelf), `beoordeel_verhaal()`, `plaats_reactie()` (parameter `beeld`), `reacties_lijst()` en `reacties_te_beoordelen()` (kolom `beeld`), `dagmail()` (`reactiefotos`). Gedraaid 21 dec 2026 |
| 21 dec 2026 | Brievenbus en meer foto's: soort `brief` in `gesprekken` (constraint `gesprekken_soort_check`), kolommen `gesprekken.vraag`/`deelnemer_gezien` en `berichten.van_deelnemer`/`aan_deelnemer`/`gemaild`, aangepaste triggers `gesprekken_stempel` en `berichten_stempel`; nieuw: `stuur_brief()`, `mijn_brieven()`, `brieven_gezien()`, `nieuwe_antwoorden()`, tabel `foto_max` met `zet_foto_max()` en `foto_telling()`, `dagmail_antwoorden_gemaild()`; aangepast: `fotos_max()` (leest `foto_max`), `publieke_deelnemers()` (kolom `comite`), `dagmail()` (`antwoorden`). Gedraaid 21 dec 2026 |
| 21 dec 2026 | Insignes: nieuwe functies `insigne_stand()`, `insignes_van()`, `mijn_insignes()`; `publieke_deelnemers()` opnieuw aangemaakt met kolom `insignes`. Gedraaid 21 dec 2026 |
| 22 dec 2026 | Meer insignes: aangepaste `insigne_stand()` (tweede niveau `meer`, `vuur`, `vogel`) en `insignes_van()`. Gedraaid 22 december 2026 |
| 22 dec 2026 | World Jamboree en Eagle Scout: kolommen `deelnemers.jamborees` (jaren) en `eagle`, functie `wis_bijzonder()`, aangepaste trigger `deelnemers_stempel` en `publieke_deelnemers()` (kolommen `jamborees`, `eagle`). **Draaien vóór de push**: zonder de kolommen lukt opslaan van een inschrijving niet. Gedraaid 22 december 2026 |
| 27 dec 2026 | Zelfgekozen insigne: kolom `deelnemers.eigen_insigne`, `publieke_deelnemers()` opnieuw aangemaakt met die kolom. **Draaien vóór de push**: zonder de kolom lukt opslaan van een inschrijving niet. Gedraaid 27 december 2026 |
