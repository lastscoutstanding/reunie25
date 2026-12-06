# Iedereen: één lijst van wie we willen bereiken

Plan, besproken op 4 december 2026. Gebouwd op 5 december 2026 na de mockup; zie "Iedereen" in `.claude/CLAUDE.md` voor hoe het werkt.

## Aanleiding

Er zijn drie losse lijsten: inschrijvingen (`deelnemers`), gevonden personen uit de Speurtocht (`gezochten`) en een maillijst van 248 mensen die buiten de site om zijn uitgenodigd. Het comité wil per persoon zien hoe ver we zijn, en op die basis groepen aanschrijven (betaalherinnering, herinnering om in te schrijven, "je staat op een foto").

## Besloten

- **Geen samenvoeging van tabellen**, maar één laag erbovenop. Inschrijvingen blijven van de deelnemer zelf (eigen regels, publieke velden, `speur_sleutels`).
- **De maillijst gaat in `gezochten`** (namen), adressen in `gezocht_contact` (alleen comité). Bij inschrijven met een adres van de lijst: automatisch koppelen; anders via de bestaande "lijkt op"-check in Beslissen.
- **Contactmomenten als logboek** (persoon, datum, soort: uitnodiging gemaild, herinnering, link doorgestuurd, bounce), niet als één status.
- **Bounces bijhouden.** Een bounce zet de persoon voor deelnemers weer op "gezocht", zodat ze kunnen helpen.
- **Statussen zoveel mogelijk afgeleid**: aangemeld, erbij, betaald, geparkeerd, aantal foto's. Alleen contactmomenten worden met de hand gezet.
- **Beheer → "Iedereen"**: één regel per persoon, tegels als filter, "Kopieer e-mailadressen" (BCC) en "Markeer als gemaild" voor de selectie. De site verstuurt zelf geen mails (Resend-limiet is nodig voor inlogcodes).
- **Spelbeheerders**: zien alle namen van de lijst (ook aangeschreven mensen), zonder adressen en notities; kunnen een cirkel aan iemand van de lijst koppelen en nieuwe personen toevoegen (zoals nu). Ze zien wel dát het comité contact heeft.
- **Deelnemers**: zien iemand van de lijst pas als die op een foto gekoppeld is. Een getypte naam die op de lijst staat, wordt achter de schermen aan die persoon gekoppeld (de "Bedoel je misschien…?"-check moet daarvoor ook tegen onzichtbare namen vergelijken, zonder ze te tonen). Gemaild = voor deelnemers "het comité heeft contact", dus geen "Ik stuur de link door".
- **Privacy**: de maillijst op de site is een nieuwe verwerking. Opnemen in de privacyverklaring en in het wissen uiterlijk 23 augustus 2027.

## Het mailbestand (5 december 2026)

- Excel, 261 regels (niet 248). Kolommen: E-mailadres, Voornaam, Achternaam (met tussenvoegsel), Geboortedatum, Aanmelddatum, Speltak, Functie.
- Besluit Bas: alleen voornaam, achternaam, e-mail en geboortejaar (uit de geboortedatum) overnemen. Speltak en functie vult iemand zelf in bij inschrijven.
- Let op bij importeren en koppelen:
  - Bij jonge leden is het adres vaak van een ouder. Eén adres kan bij meer kinderen horen, en één kind kan op meer regels staan met verschillende adressen.
  - Soms staan twee mensen op één regel ("X en Y"): splitsen in twee personen met hetzelfde adres.
  - Daarom alleen automatisch koppelen als adres én naam kloppen; alleen het adres = voorstel in Beslissen.
  - Het is een export uit een mailprogramma: de aanmelddatum is wanneer een adres erin kwam (23-12-2025 de leden, 23-06-2026 een paar, 30-11-2026 vooral tweede adressen van ouders). Geen maildatum.
  - Tabblad "Uitgeschreven" is leeg; tabblad "Opgeschoond" (9 adressen) zijn bounces (bevestigd door Bas, 5 december 2026): importeren als "mail kwam terug".
  - Leeg of geen persoon: 2 adressen zonder naam, één organisatie. Niet importeren.
- Het bestand komt niet in de repo; de import-SQL ook niet.

## Vergelijking (5 december 2026, met de CSV's van Beheer)

- Ongeveer 224 personen in het mailbestand. 38 inschrijvingen, 60 gevonden personen in de Speurtocht.
- 26 personen uit het bestand zijn al ingeschreven: 24 met hetzelfde adres en dezelfde naam, 2 met dezelfde naam en een ander adres of een andere schrijfwijze.
- 1 keer heeft een ouder zich ingeschreven met het adres van zijn kind: bevestigt de regel "adres én naam".
- 23 gevonden personen uit de Speurtocht staan in het bestand. Daarvan hebben we dus al een adres, en ze zijn al gemaild.
- 11 inschrijvingen staan niet in het bestand: 9 scouts van toen, en 2 die nu nog actief zijn (staan er onder een andere naam en ander adres in, of ontbreken).
- Een ingeschreven naam met `œ` in plaats van `ö` werd door de vergelijking niet herkend; `Speur.lijktOp()` daarop nakijken.

## Na de mockup (5 december 2026)

Mockup `_mockup-iedereen.html` (niet gecommit). Besloten door Bas:
- Tabblad Iedereen komt naast Inschrijvingen; Inschrijvingen blijft zoals het is.
- Spelbeheerders zien het geboortejaar (helpt bij herkennen).
- De import zet bij iedereen uit het mailbestand "Uitnodiging gemaild" op 30-11-2026.
- Contactmomenten later: na "Kopieer e-mailadressen" en na de CSV-download vraagt de site "Ga je deze mensen mailen?" met soort (uitnodiging, herinnering, betaalherinnering, je staat op een foto, anders) en datum (standaard vandaag); "Nee, alleen kopiëren" zet niets. "Markeer als gemaild…" blijft los beschikbaar voor achteraf. Geen tweede regel bij wie die dag al dezelfde soort heeft. "Laatste markering ongedaan maken" haalt een hele batch in één keer weg.

- Spelbeheerders zien alleen "comité heeft contact", geen datums (besloten door Bas, voor nu).

## Import (5 december 2026)

- 225 personen, 278 adressen, 10 teruggekomen (tabblad "Opgeschoond", 9 regels; één regel had twee kinderen), 164 met geboortejaar. Overgeslagen: Stichting Leergeld.
- De twee adressen zonder naam horen bij een kind op "Opgeschoond" (via de kolommen Voogd 1/2) en zijn daar bij gezet.
- 11 personen hebben alleen een voornaam (ouders of vrijwilligers).

## Stappen (voorlopig)

1. ~~Mockup~~ (5 december 2026).
2. ~~Schema, Beheer → Iedereen, Speurtocht-aanpassingen, privacyverklaring~~ (5 december 2026).
3. ~~Schema draaien, import draaien, pushen~~ (6 december 2026).
4. Live testen.
5. Eén persoonskaart (6 december 2026, na mockup `_mockup-personen.html`): Iedereen en Speurtocht → Personen leken op elkaar maar werkten anders. Nu één kaart (`persoonkaart.js`), status overal als knoppen, "link doorgestuurd" als logregel (ook door het comité aan te merken, met door wie), en voor het comité alleen nog Iedereen. Zie `.claude/CLAUDE.md`.
6. Tegels en logboek (6 december 2026, na mockup `_mockup-iedereen-tegels.html`): tegel "Met notitie", groepje "Bij wie meedoet" (Erbij: ja, Misschien, Helaas niet, Ja nog niet betaald met "al langer dan een week ja", Betaald); "doet mee: ja, nog niet betaald" uit het Ook-menu. Kopiëren en CSV alleen nog bij Iedereen (Inschrijvingen verwijst ernaar met dezelfde tegel), zodat mailen altijd in het logboek kan; de CSV van Iedereen kreeg Bijnaam, Speltakken, Ingeschreven en Erbij sinds. Automatisch logboek (tabel `gebeurtenissen`) naast de contactmomenten. Wie zich zelf uitschrijft, blijft met alleen voor- en achternaam op de lijst (status "wil niet meedoen", bron `uitgeschreven`), zodat het comité niet opnieuw uitnodigt; staat in de melding bij uitschrijven en in de privacyverklaring.
